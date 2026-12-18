#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.10"
# dependencies = ["bambulabs-api>=2.6.6", "paho-mqtt>=2.1", "pycryptodome>=3.20"]
# ///
import argparse
import json
import socket
import ssl
import struct
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
import ipaddress
from pathlib import Path

import bambulabs_api as bl
import paho.mqtt.client as mqtt
from Crypto.Cipher import AES

CONF_DIR = Path.home() / ".var/app/com.bambulab.BambuStudio/config/BambuStudio"
CONF = CONF_DIR / "BambuStudio.conf"
NET_CONF = CONF_DIR / "BambuNetworkEngine.conf"
NET_CONF_KEY = b"i4crL3LESLnWapLS"
CN_API = "https://api.bambulab.cn"
CN_MQTT = "cn.mqtt.bambulab.com"


def lan_targets(args):
    if not args.ip:
        sys.exit("missing --ip")
    codes = json.loads(CONF.read_text(encoding="utf-8", errors="replace")).get("access_code", {})
    serials = [args.serial] if args.serial else list(codes)
    if args.code and serials:
        return [(s, args.code) for s in serials]
    targets = [(s, codes.get(s)) for s in serials if codes.get(s)]
    if not targets:
        sys.exit("no serial/access_code: pass --serial + --code or log a printer in Bambu Studio")
    return targets


def connect_lan(args):
    for serial, code in lan_targets(args):
        printer = bl.Printer(args.ip, code, serial)
        printer.connect()
        printer.mqtt_start()
        for _ in range(35):
            st = printer.get_state()
            if printer.mqtt_client_connected() and st not in (None, "UNKNOWN"):
                time.sleep(0.5)
                return printer
            time.sleep(0.1)
        printer.disconnect()
    sys.exit("mqtt did not connect with any known serial")


def _read_exact(sock, n):
    buf = bytearray()
    while len(buf) < n:
        chunk = sock.recv(n - len(buf))
        if not chunk:
            raise EOFError(f"EOF after {len(buf)}/{n} bytes")
        buf.extend(chunk)
    return bytes(buf)


def _is_ip(value) -> bool:
    try:
        ipaddress.ip_address(str(value))
        return True
    except ValueError:
        return False


def cloud_devices(target_serial=None):
    if not NET_CONF.exists():
        return []
    try:
        dec = AES.new(NET_CONF_KEY, AES.MODE_ECB).decrypt(NET_CONF.read_bytes()).decode("utf-8", errors="replace")
        user = json.JSONDecoder().raw_decode(dec)[0].get("user", {})
        uid, token = str(user.get("user_id", "")), user.get("token", "")
        if not uid or not token:
            return []
        req = urllib.request.Request(
            f"{CN_API}/v1/iot-service/api/user/bind",
            headers={"Authorization": f"Bearer {token}", "User-Agent": "BambuStudio/02.09.02.62"},
        )
        with urllib.request.urlopen(req, timeout=10) as resp:
            devs = json.loads(resp.read()).get("devices", [])
        return [d for d in devs if d.get("dev_id") == target_serial] if target_serial else devs
    except Exception as e:
        print(f"[cloud query failed: {e}]", file=sys.stderr)
        return []


def list_devices(args):
    conf = json.loads(CONF.read_text(encoding="utf-8", errors="replace")) if CONF.exists() else {}
    codes = conf.get("access_code") or {}
    ips = conf.get("user_access_dev_ip") or {}
    for d in cloud_devices(args.serial):
        serial = d.get("dev_id")
        ip = ips.get(serial)
        ip_txt = ip if _is_ip(ip) else "--ip required (LAN IP not in BambuStudio.conf)"
        print(f"{serial} [cloud] name={d.get('name') or '-'} online={d.get('online')} "
              f"status={d.get('print_status')} ip={ip_txt}")
    for serial, code in codes.items():
        if args.serial and serial != args.serial:
            continue
        ip = ips.get(serial)
        ip_txt = ip if _is_ip(ip) else "--ip required (LAN IP not in BambuStudio.conf)"
        print(f"{serial} [LAN saved] access_code={'yes' if code else 'NO'} ip={ip_txt}")


def capture_camera(ip, code, out_path):
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    auth = struct.pack("<IIQ", 0x40, 0x3000, 0) + b"bblp".ljust(32, b"\x00") + code.encode().ljust(32, b"\x00")
    with socket.create_connection((ip, 6000), timeout=8) as raw, ctx.wrap_socket(raw, server_hostname=ip) as s:
        s.sendall(auth)
        hdr = _read_exact(s, 16)
        size, _, _, _ = struct.unpack("<IIII", hdr)
        if size == 0 or size > 10_000_000:
            raise RuntimeError(f"camera rejected or bad header: {hdr.hex()}")
        jpg = _read_exact(s, size)
    Path(out_path).write_bytes(jpg)
    return len(jpg)


def cloud_status(target_serial=None):
    if not NET_CONF.exists():
        sys.exit(f"missing {NET_CONF}")
    dec = AES.new(NET_CONF_KEY, AES.MODE_ECB).decrypt(NET_CONF.read_bytes()).decode("utf-8", errors="replace")
    user = json.JSONDecoder().raw_decode(dec)[0].get("user", {})
    uid, token = str(user.get("user_id", "")), user.get("token", "")
    if not uid or not token:
        sys.exit("no logged-in cloud token found in BambuNetworkEngine.conf")

    req = urllib.request.Request(
        f"{CN_API}/v1/iot-service/api/user/bind",
        headers={"Authorization": f"Bearer {token}", "User-Agent": "BambuStudio/02.09.02.62"},
    )
    with urllib.request.urlopen(req, timeout=10) as resp:
        devs = json.loads(resp.read()).get("devices", [])
    if target_serial:
        devs = [d for d in devs if d.get("dev_id") == target_serial]
    if not devs:
        print("no bound devices matched")
        return

    for d in devs:
        print(d.get("dev_id"), d.get("dev_product_name"), d.get("name"),
              f"online={d.get('online')}", f"status={d.get('print_status')}")
    cloud_ids = {d.get("dev_id") for d in devs}
    if not target_serial and CONF.exists():
        for s in json.loads(CONF.read_text(encoding="utf-8", errors="replace")).get("access_code", {}):
            if s not in cloud_ids:
                print(s, "(LAN saved in BambuStudio.conf; pass --ip to query)")

    online = [d["dev_id"] for d in devs if d.get("online")]
    if not online:
        return

    reports = {}
    client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
    client.username_pw_set(f"u_{uid}", token)
    client.tls_set(cert_reqs=ssl.CERT_REQUIRED)
    client.on_connect = lambda c, *_: [
        (c.subscribe(f"device/{s}/report"),
         c.publish(f"device/{s}/request", json.dumps({"pushing": {"sequence_id": "0", "command": "pushall"}})))
        for s in online
    ]
    client.on_message = lambda c, _, m: reports.setdefault(
        m.topic.split("/")[1], {}
    ).update(json.loads(m.payload).get("print", {}))
    client.connect(CN_MQTT, 8883, 30)
    client.loop_start()
    t0 = time.time()
    while time.time() - t0 < 5 and len(reports) < len(online):
        time.sleep(0.1)
    client.loop_stop()
    client.disconnect()

    for s in online:
        p = reports.get(s, {})
        print(f"[{s}] state={p.get('gcode_state')} file={p.get('gcode_file')} "
              f"progress={p.get('mc_percent')}% rem={p.get('mc_remaining_time')}min "
              f"nozzle={p.get('nozzle_temper')}C bed={p.get('bed_temper')}C")


def main():
    common = argparse.ArgumentParser(add_help=False)
    common.add_argument("--ip", default=argparse.SUPPRESS,
                        help="printer LAN IP (required for camera/upload/print; omit on status for CN Cloud)")
    common.add_argument("--serial", default=argparse.SUPPRESS,
                        help="target serial (optional if unique in BambuStudio.conf)")
    common.add_argument("--code", default=argparse.SUPPRESS,
                        help="LAN access code (defaults to BambuStudio.conf)")

    ap = argparse.ArgumentParser(
        parents=[common],
        description="Bambu printer tool (LAN MQTT/FTPS/camera + CN Cloud status fallback when --ip is omitted)",
    )
    ap.set_defaults(ip=None, serial=None, code=None)
    sub = ap.add_subparsers(dest="cmd", required=True)

    sub.add_parser("status", parents=[common],
                   help="query LAN status (with --ip) or CN Cloud + saved printers (without --ip)")
    sub.add_parser("list", parents=[common],
                   help="list saved printers and CN Cloud devices (read-only; no MQTT/print)")

    cam = sub.add_parser("camera", parents=[common], help="capture LAN port 6000 JPEG snapshot")
    cam.add_argument("out", nargs="?", default="/tmp/bambu_cam.jpg", help="output JPEG path")

    up = sub.add_parser("upload", parents=[common], help="upload 3mf/gcode over LAN FTPS")
    up.add_argument("file", help="file path to upload")

    pr = sub.add_parser("print", parents=[common], help="upload and start print over LAN")
    pr.add_argument("file", help="sliced 3mf path")
    pr.add_argument("--plate", type=int, default=1, help="plate index (default: 1)")
    pr.add_argument("--ams-mapping", help="comma-separated 0-based AMS tray indices (auto-matched by default)")
    pr.add_argument("--no-ams", action="store_true", help="disable AMS")
    pr.add_argument("--no-bed-leveling", action="store_true", help="skip pre-print bed leveling (reuse last mesh)")
    pr.add_argument("--no-flow-cali", action="store_true", help="skip pre-print flow calibration (reuse last K)")
    pr.add_argument("--no-vibration-cali", action="store_true", help="skip pre-print vibration check")

    args = ap.parse_args()
    if args.cmd == "list":
        list_devices(args)
        return
    if args.cmd == "status" and not args.ip:
        cloud_status(args.serial)
        return

    if args.cmd == "camera":
        last_err = None
        for serial, code in lan_targets(args):
            try:
                n = capture_camera(args.ip, code, args.out)
                print(f"saved {args.out} ({n} bytes, serial={serial})")
                return
            except Exception as e:
                last_err = e
        sys.exit(f"camera capture failed: {last_err}")

    printer = connect_lan(args)
    try:
        if args.cmd == "status":
            print("state", printer.get_state())
            print("file", printer.get_file_name())
            print("progress", printer.get_percentage(), "%")
            print("remaining", printer.get_time(), "min")
            print("nozzle", printer.get_nozzle_temperature(), "C")
            print("bed", printer.get_bed_temperature(), "C")
            print("light", printer.get_light_state())
            print("wifi", printer.wifi_signal())
            for aid, unit in printer.ams_hub().ams_hub.items():
                for tid, t in sorted(unit.filament_trays.items()):
                    print(f"ams {aid}:{tid}", t.tray_type, t.tray_color)
            vt = printer.vt_tray()
            if vt and getattr(vt, "tray_type", None):
                print("vt_tray", vt.tray_type, vt.tray_color)
            return
        name = Path(args.file).name
        with open(args.file, "rb") as f:
            print("upload:", printer.upload_file(f, name))
        if args.cmd == "print":
            if args.no_ams:
                mapping = [0]
            elif args.ams_mapping:
                mapping = [int(x) for x in args.ams_mapping.split(",")]
            else:
                with zipfile.ZipFile(args.file) as z:
                    root = ET.fromstring(z.read("Metadata/slice_info.config"))
                    req_types = [f.attrib.get("type", "") for f in root.findall(".//plate/filament")
                                 if float(f.attrib.get("used_m") or 0) > 0 or float(f.attrib.get("used_g") or 0) > 0]
                trays = {tid: (t.tray_type or "") for unit in printer.ams_hub().ams_hub.values()
                         for tid, t in unit.filament_trays.items() if getattr(t, "tray_type", None)}
                mapping, used_tids = [], set()
                for rtype in req_types or ["PLA"]:
                    tid = next((i for i, tp in sorted(trays.items()) if tp.upper() == rtype.upper() and i not in used_tids), None)
                    if tid is None:
                        sys.exit(f"AMS missing filament type {rtype!r} (loaded={trays}); load spool or pass --ams-mapping")
                    used_tids.add(tid)
                    mapping.append(tid)
            mc = printer.mqtt_client
            msg = mc._client.publish(mc.command_topic, json.dumps({
                "print": {
                    "command": "project_file",
                    "param": f"Metadata/plate_{args.plate}.gcode",
                    "file": name,
                    "bed_leveling": not args.no_bed_leveling,
                    "bed_type": "textured_plate",
                    "flow_cali": not args.no_flow_cali,
                    "vibration_cali": not args.no_vibration_cali,
                    "url": f"ftp:///{name}",
                    "layer_inspect": False,
                    "sequence_id": "10000000",
                    "use_ams": not args.no_ams,
                    "ams_mapping": mapping,
                }
            }))
            msg.wait_for_publish()
            print("print:", msg.is_published(), "ams_mapping:", mapping)
    finally:
        printer.disconnect()


if __name__ == "__main__":
    main()

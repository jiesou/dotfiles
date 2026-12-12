#!/usr/bin/env python3
import argparse
import json
import re
import subprocess
import tempfile
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

SYS_BBL = Path.home() / ".var/app/com.bambulab.BambuStudio/config/BambuStudio/system/BBL"
STRIP_KEYS = ("instantiation", "setting_id", "inherits", "include")


def _load_json(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8", errors="replace"))


def flatten_preset(kind: str, name_or_path: str, extra: dict | None = None) -> dict:
    folder = SYS_BBL / kind
    p = Path(name_or_path)
    if not p.is_file():
        stem = name_or_path[:-5] if name_or_path.endswith(".json") else name_or_path
        p = folder / f"{stem}.json"
    if not p.is_file():
        raise FileNotFoundError(f"preset not found: {p}")

    visited: set[Path] = set()

    def resolve(fp: Path) -> dict:
        fp = fp.resolve()
        if fp in visited:
            return {}
        visited.add(fp)
        raw = _load_json(fp)
        merged: dict = {}
        parent = raw.get("inherits")
        if parent:
            pp = fp.parent / f"{parent}.json"
            if pp.is_file():
                merged.update(resolve(pp))
        for inc in raw.get("include") or []:
            ip = fp.parent / f"{inc}.json"
            if ip.is_file():
                merged.update(resolve(ip))
        merged.update(raw)
        return merged

    out = resolve(p)
    leaf_name = out.get("name") or p.stem
    for k in STRIP_KEYS:
        out.pop(k, None)
    out["from"] = "User"
    out["type"] = kind
    if kind in ("machine", "process"):
        out["inherits"] = leaf_name
    if kind == "machine" and "nozzle_volume_type" not in out and "default_nozzle_volume_type" in out:
        out["nozzle_volume_type"] = out["default_nozzle_volume_type"]
    if kind == "filament" and not out.get("filament_colour"):
        out["filament_colour"] = ["#00AE42"]
    if extra:
        out.update(extra)
    return out


def _bed_bounds(machine: dict) -> tuple[float, float, float, float, list[tuple[float, float, float, float]]]:
    pts = [tuple(map(float, p.split("x"))) for p in machine.get("printable_area", ["0x0", "256x256"])]
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    excludes = []
    ex_pts = machine.get("bed_exclude_area") or []
    if len(ex_pts) >= 4:
        ep = [tuple(map(float, p.split("x"))) for p in ex_pts]
        excludes.append((min(p[0] for p in ep), min(p[1] for p in ep), max(p[0] for p in ep), max(p[1] for p in ep)))
    return min(xs), min(ys), max(xs), max(ys), excludes


def _count_tool_changes(gcode: str) -> int:
    changes, started = 0, False
    for line in gcode.splitlines():
        if not started:
            if "; MACHINE_START_GCODE_END" in line:
                started = True
            continue
        m = re.match(r"M620\s+S(\d+)A", line.strip())
        if m and int(m.group(1)) < 255:
            changes += 1
    return changes


def audit_slice(out_path: Path, out_dir: Path, machine: dict, expected_bed: str, allow_support: bool) -> None:
    res_file = out_dir / "result.json"
    res = json.loads(res_file.read_text(encoding="utf-8", errors="replace")) if res_file.is_file() else {}
    if res and res.get("return_code", 0) != 0:
        raise RuntimeError(f"audit failed: result.json return_code={res.get('return_code')} ({res.get('error_string')})")

    with zipfile.ZipFile(out_path) as z:
        names = set(z.namelist())
        gcodes = sorted(n for n in names if re.fullmatch(r"Metadata/plate_\d+\.gcode", n))
        if not gcodes:
            raise RuntimeError("audit failed: no Metadata/plate_*.gcode in output 3mf")
        gc_text = z.read(gcodes[0]).decode("utf-8", errors="replace")
        gc_head = gc_text[:65536]
        if "gcode_claim_action" not in gc_head or "G29" not in gc_head:
            raise RuntimeError("audit failed: start G-code missing gcode_claim_action or G29 (template include missing)")

        ps = json.loads(z.read("Metadata/project_settings.config").decode("utf-8", errors="replace"))
        vendors = ps.get("filament_vendor") or []
        if any(v == "(Undefined)" for v in vendors):
            raise RuntimeError(f"audit failed: silent filament fallback detected (filament_vendor={vendors})")
        bed = ps.get("curr_bed_type")
        if expected_bed and bed != expected_bed:
            raise RuntimeError(f"audit failed: curr_bed_type={bed!r}, expected {expected_bed!r}")
        xml_warnings = []
        if "Metadata/slice_info.config" in names:
            root = ET.fromstring(z.read("Metadata/slice_info.config"))
            for w in root.findall(".//plate/warning"):
                msg = w.attrib.get("msg", "")
                if msg not in ("not_support_traditional_timelapse", "not_generate_timelapse"):
                    xml_warnings.append(f"level={w.attrib.get('level')} code={w.attrib.get('error_code')} msg={msg}")

    problems = []
    xmin, ymin, xmax, ymax, excludes = _bed_bounds(machine)
    total_g, main_g, total_sec = 0.0, 0.0, 0.0
    for plate in res.get("sliced_plates") or []:
        if plate.get("warning_message"):
            problems.append(f"slicer warning: {plate['warning_message']}")
        total_sec += float(plate.get("total_predication") or 0)
        for f in plate.get("filaments") or []:
            tg, mg = float(f.get("total_used_g") or 0), float(f.get("main_used_g") or 0)
            total_g += tg
            main_g += mg
            if tg <= 0:
                problems.append(f"filament id={f.get('id')} has 0 g (missing density or vanished)")
        sup_s = float((plate.get("feature_type_times") or {}).get("Support", 0))
        if sup_s > 0 and not allow_support:
            problems.append(f"unexpected supports generated ({sup_s:.0f} s); pass --allow-support if intended")
        boxes = []
        for o in plate.get("objects") or []:
            b = o.get("bbox") or {}
            x0, y0 = float(b.get("x", 0)), float(b.get("y", 0))
            x1, y1 = x0 + float(b.get("width", 0)), y0 + float(b.get("depth", 0))
            if x0 < xmin - 0.5 or y0 < ymin - 0.5 or x1 > xmax + 0.5 or y1 > ymax + 0.5:
                problems.append(f"'{o.get('name')}' off bed [{x0:.1f},{y0:.1f}]..[{x1:.1f},{y1:.1f}] vs [{xmin},{ymin}]..[{xmax},{ymax}]")
            elif x0 < xmin + 5 or y0 < ymin + 5 or x1 > xmax - 5 or y1 > ymax - 5:
                print(f"  [EDGE WARNING] '{o.get('name')}' <5mm from bed edge: [{x0:.1f},{y0:.1f}]..[{x1:.1f},{y1:.1f}]")
            for ex in excludes:
                if x0 < ex[2] and ex[0] < x1 and y0 < ex[3] and ex[1] < y1:
                    problems.append(f"'{o.get('name')}' touches bed_exclude_area {ex}")
            for n2, a0, b0, a1, b1 in boxes:
                if x0 < a1 - 0.2 and a0 < x1 - 0.2 and y0 < b1 - 0.2 and b0 < y1 - 0.2:
                    problems.append(f"'{o.get('name')}' overlaps '{n2}'")
            boxes.append((o.get("name"), x0, y0, x1, y1))

    changes = _count_tool_changes(gc_text)
    ftypes = [t for t in (ps.get("filament_type") or []) if t]
    if len(set(ftypes)) > 1:
        problems.append(f"mixed filament materials {ftypes} (e.g. PLA+PETG poor bonding/temp mismatch)")
    for w in xml_warnings:
        problems.append(f"official slice_info warning: {w}")

    if problems:
        raise RuntimeError("audit failed:\n  - " + "\n  - ".join(problems))

    print(f"AUDIT OK: {out_path}")
    print(f"  model={ps.get('printer_model')} bed={bed} filaments={ps.get('filament_type')} "
          f"nozzle_temp={ps.get('nozzle_temperature')} bed_temp={ps.get('textured_plate_temp') or ps.get('hot_plate_temp')}")
    print(f"  est_time={total_sec/60:.1f} min  total_g={total_g:.2f} g (model={main_g:.2f} g, purge={max(total_g-main_g,0):.2f} g)  tool_changes={changes}")
    if total_g > 100.0:
        print(f"  [CONFIRM REQUIRED] total filament {total_g:.2f} g > 100 g")


def main():
    ap = argparse.ArgumentParser(
        description="Safe Bambu Studio CLI slicer (flattens presets, audits result.json/slice_info/G-code; extra flags forwarded)"
    )
    ap.add_argument("-o", "--output", required=True, help="output sliced .3mf path")
    ap.add_argument("--machine", default="Bambu Lab A1 0.4 nozzle", help="machine preset name or JSON path")
    ap.add_argument("--process", default="0.20mm Standard @BBL A1", help="process preset name or JSON path")
    ap.add_argument("--filament", action="append", help="filament preset (repeatable or ';'-separated)")
    ap.add_argument("--bed-type", default="Textured PEI Plate", help="curr_bed_type (default: Textured PEI Plate)")
    ap.add_argument("--plate", type=int, default=0, help="plate index to slice (default: 0 = all)")
    ap.add_argument("--allow-support", action="store_true", help="allow generated supports in audit")
    args, rest = ap.parse_known_args()

    in_paths, extra_flags = [], []
    for tok in rest:
        if not tok.startswith("-") and Path(tok).is_file() and tok.lower().endswith((".stl", ".3mf", ".obj")):
            in_paths.append(str(Path(tok).resolve()))
        else:
            extra_flags.append(tok)
    if not in_paths:
        ap.error("no existing .stl/.3mf/.obj input file provided")

    fil_list: list[str] = []
    for item in args.filament or ["Bambu PLA Basic @BBL A1"]:
        fil_list.extend(x.strip() for x in item.split(";") if x.strip())

    out_path = Path(args.output).resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory(prefix="bambu_slice_") as td:
        tdir = Path(td)
        out_dir = tdir / "out"
        out_dir.mkdir()
        machine = flatten_preset("machine", args.machine)
        m_json, p_json = tdir / "machine.json", tdir / "process.json"
        m_json.write_text(json.dumps(machine), encoding="utf-8")
        p_json.write_text(json.dumps(flatten_preset("process", args.process, {"curr_bed_type": args.bed_type})),
                          encoding="utf-8")
        f_jsons = []
        for idx, f_name in enumerate(fil_list):
            fj = tdir / f"filament_{idx}.json"
            fj.write_text(json.dumps(flatten_preset("filament", f_name)), encoding="utf-8")
            f_jsons.append(str(fj))

        cmd = [
            "bambu-studio",
            "--load-settings", f"{m_json};{p_json}",
            "--load-filaments", ";".join(f_jsons),
            "--slice", str(args.plate),
            "--outputdir", str(out_dir),
            "--export-3mf", out_path.name,
            *extra_flags,
            *in_paths,
        ]

        proc = subprocess.run(cmd, capture_output=True, text=True)
        if proc.returncode != 0:
            raise SystemExit(f"bambu-studio exited {proc.returncode}:\n{proc.stdout}\n{proc.stderr}")
        exported = out_dir / out_path.name
        if not exported.is_file():
            raise SystemExit(f"bambu-studio did not produce {exported}:\n{proc.stdout}\n{proc.stderr}")
        exported.replace(out_path)
        audit_slice(out_path, out_dir, machine, args.bed_type, args.allow_support)


if __name__ == "__main__":
    main()

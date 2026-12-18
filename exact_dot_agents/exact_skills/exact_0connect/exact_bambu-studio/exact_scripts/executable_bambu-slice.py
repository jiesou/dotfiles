#!/usr/bin/env python3
import argparse
import json
import os
import re
import subprocess
import tempfile
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

SYS_BBL = Path.home() / ".var/app/com.bambulab.BambuStudio/config/BambuStudio/system/BBL"
STRIP_KEYS = ("instantiation", "setting_id", "inherits", "include")
IDENTITY_KEYS = ("name", "from", "type", "inherits", "setting_id", "instantiation") + tuple(
    k for k in ("printer_settings_id", "print_settings_id", "machine_settings_id", "filament_settings_id")
)


def _load_json(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8", errors="replace"))


def _reference_overrides(presets: dict, ref: dict) -> dict:
    out = {}
    for kind, preset in presets.items():
        numeric = {"layer_height", "wall_loops", "enable_support", "nozzle_temperature",
                   "nozzle_temperature_initial_layer", "hot_plate_temp", "textured_plate_temp",
                   "cool_plate_temp", "support_top_z_distance", "support_bottom_distance",
                   "support_density", "initial_layer_height", "line_width", "top_surface_density",
                   "bottom_surface_density", "infill_density", "support_line_width"}
        for k, v in ref.items():
            if k not in preset or k in IDENTITY_KEYS or k in STRIP_KEYS:
                continue
            if k in numeric or (isinstance(v, (str, int, float)) and not isinstance(v, bool)):
                if isinstance(v, type(preset[k])) or (isinstance(v, (int, float)) and isinstance(preset[k], (int, float))):
                    out.setdefault(kind, {})[k] = v
        if kind == "process":
            for k in ("support_type", "curr_bed_type", "filament_type", "printer_model", "filament_vendor"):
                if k in preset and k in ref and isinstance(ref[k], type(preset[k])):
                    out.setdefault(kind, {})[k] = ref[k]
        print(f"  reference overrides for {kind}: {len(out.get(kind, {}))} keys")
    return out


def _load_reference(path: str) -> tuple[dict, dict]:
    with zipfile.ZipFile(path) as z:
        ref = json.loads(z.read("Metadata/project_settings.config").decode("utf-8", errors="replace"))
    model = ref.get("printer_model") or ""
    if not model:
        raise SystemExit(f"reference has no printer_model: {path}")
    nozzle = ref.get("nozzle_diameter") or []
    nozzle = nozzle[0] if isinstance(nozzle, list) and nozzle else str(nozzle)
    if nozzle and "." in str(nozzle):
        candidate = f"{model} {nozzle} nozzle"
        if (SYS_BBL / "machine" / f"{candidate}.json").is_file():
            model = candidate
    presets = {
        "machine": flatten_preset("machine", model),
        "process": flatten_preset("process", ref.get("print_settings_id") or ""),
        "filament": None,
    }
    fids = ref.get("filament_settings_id") or []
    if fids:
        presets["filament"] = [flatten_preset("filament", f) for f in fids]
    return ref, presets


def _preset_search_dirs(kind: str) -> list[Path]:
    dirs = [SYS_BBL / kind]
    user_root = SYS_BBL.parent.parent / "user"
    if user_root.is_dir():
        dirs += sorted(p for p in user_root.glob(f"*/{kind}") if p.is_dir())
    return dirs


def _find_preset_file(kind: str, stem: str) -> Path | None:
    for d in _preset_search_dirs(kind):
        p = d / f"{stem}.json"
        if p.is_file():
            return p
    return None


def flatten_preset(kind: str, name_or_path: str, extra: dict | None = None) -> dict:
    p = Path(name_or_path)
    if not p.is_file():
        stem = name_or_path[:-5] if name_or_path.endswith(".json") else name_or_path
        p = _find_preset_file(kind, stem) or SYS_BBL / kind / f"{stem}.json"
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
            pp = _find_preset_file(kind, parent)
            if pp is not None:
                merged.update(resolve(pp))
        for inc in raw.get("include") or []:
            ip = _find_preset_file(kind, inc)
            if ip is not None:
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
    ap.add_argument("--reference-3mf", help="reference 3MF: override preset numeric values from its project_settings.config")
    args, rest = ap.parse_known_args()

    in_paths, extra_flags = [], []
    for tok in rest:
        if not tok.startswith("-") and Path(tok).is_file() and tok.lower().endswith((".stl", ".3mf", ".obj")):
            in_paths.append(str(Path(tok).resolve()))
        else:
            extra_flags.append(tok)
    if not in_paths:
        ap.error("no existing .stl/.3mf/.obj input file provided")

    ref, ref_presets = (None, None)
    if args.reference_3mf:
        ref, ref_presets = _load_reference(args.reference_3mf)
        fil_list = [p["name"] for p in (ref_presets["filament"] or [flatten_preset("filament", a) for a in (args.filament or ["Bambu PLA Basic @BBL A1"])])]
        if ref.get("curr_bed_type"):
            args.bed_type = ref["curr_bed_type"]

    if not ref:
        fil_list: list[str] = []
        for item in args.filament or ["Bambu PLA Basic @BBL A1"]:
            fil_list.extend(x.strip() for x in item.split(";") if x.strip())

    out_path = Path(args.output).resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    overrides = _reference_overrides(
        {"machine": ref_presets["machine"], "process": ref_presets["process"],
         **({f"filament_{i}": p for i, p in enumerate(ref_presets["filament"] or [])} if ref_presets else {})},
        ref,
    ) if ref else {}

    # flatpak rejects /tmp root; /tmp/agents is the shared sandbox scratch
    tmp_base = os.environ.get("TMPDIR") or "/tmp/agents"
    Path(tmp_base).mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="bambu_slice_", dir=tmp_base) as td:
        tdir = Path(td)
        out_dir = tdir / "out"
        out_dir.mkdir()
        machine = ref_presets["machine"] if ref else flatten_preset("machine", args.machine)
        m_json, p_json = tdir / "machine.json", tdir / "process.json"
        if ref:
            for key, val in overrides.get("machine", {}).items():
                machine[key] = val
        m_json.write_text(json.dumps(machine), encoding="utf-8")
        process = ref_presets["process"] if ref else flatten_preset("process", args.process)
        process.update(overrides.get("process", {}))
        process["curr_bed_type"] = args.bed_type
        p_json.write_text(json.dumps(process), encoding="utf-8")
        f_jsons = []
        for idx, f_name in enumerate(fil_list):
            fj = tdir / f"filament_{idx}.json"
            filament = ref_presets["filament"][idx] if ref and ref_presets.get("filament") and idx < len(ref_presets["filament"]) else flatten_preset("filament", f_name)
            filament.update(overrides.get(f"filament_{idx}", {}))
            fj.write_text(json.dumps(filament), encoding="utf-8")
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

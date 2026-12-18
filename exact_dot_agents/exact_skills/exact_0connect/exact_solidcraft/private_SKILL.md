---
name: solidcraft
description: USE when you need solidcraft for model parametric 3D CAD parts.
---

# SolidCraft

SolidCraft can be abbreviated as `SC`. Its assembly logic is similar to Fusion 360, not SolidWorks. **IT IS Fusion 360 DO NOT MENTION SolidWorks!**

## Route A: CLI (default)

Use `solidcraft-cli` (`~/.local/bin/solidcraft-cli`, a Flatpak wrapper) headless on design files without toggling MCP.

```sh
solidcraft-cli skill
```

- `run`/`eval`/`snapshot` accept `--in design.sc|part.step`, `--param NAME=EXPR` / `--params-file FILE.json`, and `--json-out FILE`; `run` writes `--out` (STL/OBJ/3MF/STEP) and `--save` (design).
- The installed build documents itself: trust `solidcraft-cli --help` and per-command help over this file.

## Route B: MCP (explicit request only)

Only toggle `magpie-mcp-solidcraft` in `~/.dsh/profiles/web/cordis.patch.yml` when the user explicitly requests MCP.

Turn ON:

```sh
sed -i '/- id: magpie-mcp-solidcraft/{n;n;s/disabled: true/disabled: false/}' ~/.dsh/profiles/web/cordis.patch.yml
```

After the task is complete, ask whether the user wants MCP disabled. If confirmed, turn it OFF:

```sh
sed -i '/- id: magpie-mcp-solidcraft/{n;n;s/disabled: false/disabled: true/}' ~/.dsh/profiles/web/cordis.patch.yml
```

- HMR applies the change in place; no DSH restart. Tools appear as `mcp__solidcraft__*` from the next turn on.
- Do not enable MCP merely because this skill was loaded.
- The entry runs `solidcraft-cli mcp --connect 127.0.0.1:27878 --allow-path /var/home/chen/Documents --allow-path /tmp --all-tools`, driving the running desktop app (`flatpak run io.tangencylabs.solidcraft`). Use Route A when it is not running.
- Flatpak and the MCP allowlist only admit `~/Documents` and `/tmp` (use `/tmp/agents/...` for temp files); paths elsewhere fail with `… outside the folders this agent may use …` — add `--allow-path DIR` to the entry's `args` rather than widening the sandbox.
- Route B exposes the same command engine as Route A: `find_commands`/`describe_command` match `commands`/`commands --id`; `batch`, `measure`, `inspect_design`, `screenshot`, and `skill_reference` mirror the CLI.

## Notes

- Units are millimetres and degrees unless an expression says otherwise (`"1 in"`, `"30 deg"`); Z is up.
- XY is the global XY plane (+X,+Y, normal +Z); sketch-plane axes are documented in the command reference. A component's initial transform sets its placement, not whether it is grounded.
- A feature that fails leaves the design without the bodies it should have made, and the tool reports it. Inspect before sending the next change.
- Always use screenshots wisely, to verify that things are right.
- Dragging: a grounded occurrence cannot be moved; `occurrence.drag` moves by a world-space point delta and captures the position. Parts connected by joints to something grounded are constrained by the joint chain; use the allowed joint DOF or `joint.reach`, rather than expecting free translation. A free joint chain can be dragged as a chain. Check active component scope for nested placements.
- Read the official docs before explaining assembly behavior: [Components and joints](https://docs.solidcraft.io/guide/assemblies.html), [Sketching](https://docs.solidcraft.io/guide/sketching.html), [Command reference](https://docs.solidcraft.io/reference/commands.html). Cite the specific documented behavior, not just command schemas.
- SolidCraft is an Open Source 3D CAD: use `gh read-file` to read the source code and documentation—no need to look anywhere else.
- If the user switches to a different tab, you do not need to reactivate that tab; instead, always explicitly specify the target document object within your tool call.
- To slice or print a finished part: read `~/.agents/skills/0connect/bambu-studio/SKILL.md` directly (that skill has model invocation disabled, so read the file, do not expect a `/bambu-studio` call).

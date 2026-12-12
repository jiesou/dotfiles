---
name: solidcraft
description: Enable mcp-solidcraft. USE when you need to model parametric 3D CAD parts, or run SolidCraft scripts headless.
disable-model-invocation: true
---

# SolidCraft

Toggle `mcp-solidcraft` in `~/.dsh/profiles/web/cordis.patch.yml`:

Turn ON:

```sh
sed -i '/- id: mcp-solidcraft/{n;n;s/disabled: true/disabled: false/}' ~/.dsh/profiles/web/cordis.patch.yml
```

Ask the user whether they would like to disable the tool, after the user confirms that the task is complete, disable the MCP tool to avoid consuming context for subsequent tasks.

Turn OFF:

```sh
sed -i '/- id: mcp-solidcraft/{n;n;s/disabled: false/disabled: true/}' ~/.dsh/profiles/web/cordis.patch.yml
```

Notes:

- HMR applies the change in place; no DSH restart.
- Headless: no window, and `screenshot` still renders on the GPU. When the desktop app runs, the same server bridges to it, so the user watches the model appear.
- Desktop app: it is installed in Flatpak, launch it by `flatpak run io.tangencylabs.solidcraft`
- Always use screenshots wisely, to verify that things right.
- SolidCraft's asm logic **is similar to Fusion 360**, rather than SolidWorks.
- **IT IS Fusion 360 DO NOT MENTION SolidWorks!**
- the Flatpak sandbox sees `~/Documents`, and the MCP server additionally limits itself to its recovery and scratch folders. Paths elsewhere fail with `… outside the folders this agent may use …` — add `--allow-path DIR` to the entry's `args` rather than widening the sandbox.
- Every tool runs the same engine commands the toolbar does: `execute` takes a command name and JSON params, `batch` takes a list, and `describe_command` returns a command's parameter contract. Call `commands`/`describe_command` instead of guessing parameter names.
- Units are millimetres and degrees unless an expression says otherwise (`"1 in"`, `"30 deg"`); Z is up.
- A feature that fails leaves the design without the bodies it should have made, and the tool reports it. Inspect before sending the next change.
- Prefer MCP tools for direct modeling unless the user requests CLI. For reproducible scripts, inspection, or when the user says CLI, use `solidcraft-cli` (`run`/`eval`/`snapshot`/`commands`) without toggling MCP.
- Read the official docs before explaining assembly behavior: [Components and joints](https://docs.solidcraft.io/guide/assemblies.html), [Sketching](https://docs.solidcraft.io/guide/sketching.html), [Command reference](https://docs.solidcraft.io/reference/commands.html). Cite the specific documented behavior, not just command schemas.
- Dragging: a grounded occurrence cannot be moved; `occurrence.drag` moves by a world-space point delta and captures the position. Parts connected by joints to something grounded are constrained by the joint chain; use the allowed joint DOF or `joint.reach`, rather than expecting free translation. A free joint chain can be dragged as a chain. Check active component scope for nested placements.
- XY is the global XY plane (+X,+Y, normal +Z); sketch-plane axes are documented in the command reference. A component's initial transform sets its placement, not whether it is grounded.
- SolidCraft is a Open Source 3D CAD, just use `gh read-file` to read the source code and documentation—no need to look anywhere else.
- If the user switches to a different tab, you do not need to reactivate that tab; instead, you should always explicitly specify the target document object within your tool call, so you do not need to reactivate that tab.
- To slice or print a finished part: read `~/.agents/skills/0connect/bambu-studio/SKILL.md` directly (that skill has model invocation disabled, so read the file, do not expect a `/bambu-studio` call).

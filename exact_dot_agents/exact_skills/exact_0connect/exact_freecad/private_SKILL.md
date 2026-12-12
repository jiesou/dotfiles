---
name: freecad
description: Toggle mcp-freecad. USE when you need to model, script, or inspect FreeCAD parts.
disable-model-invocation: true
---

# FreeCAD

Toggle `mcp-freecad` in `~/.dsh/profiles/web/cordis.patch.yml`:

Turn ON:

```sh
sed -i '/- id: mcp-freecad/{n;n;s/disabled: true/disabled: false/}' ~/.dsh/profiles/web/cordis.patch.yml
```

Ask the user whether they would like to disable the tool, after the user confirms that the task is complete, disable the MCP tool to avoid consuming context for subsequent tasks.

Turn OFF:

```sh
sed -i '/- id: mcp-freecad/{n;n;s/disabled: false/disabled: true/}' ~/.dsh/profiles/web/cordis.patch.yml
```

Notes:

- HMR applies the change in place; no DSH restart. Tools appear as `mcp__freecad__*` from the next turn on.


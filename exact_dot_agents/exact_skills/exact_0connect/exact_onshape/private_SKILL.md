---
name: onshape
description: Enable mcp-onshape (Onshape Labs FeatureScript MCP). USE when you need to write, test, or push FeatureScript features / Feature Studios into the user's Onshape account.
disable-model-invocation: true
---

# Onshape FeatureScript

Toggle `mcp-onshape` in `~/.dsh/profiles/web/cordis.patch.yml`:

Turn ON:

```sh
sed -i '/- id: mcp-onshape/{n;n;s/disabled: true/disabled: false/}' ~/.dsh/profiles/web/cordis.patch.yml
```

Ask the user whether they would like to disable the tool, after the user confirms that the task is complete, disable the MCP tool to avoid consuming context for subsequent tasks.

Turn OFF:

```sh
sed -i '/- id: mcp-onshape/{n;n;s/disabled: false/disabled: true/}' ~/.dsh/profiles/web/cordis.patch.yml
```

Notes:

- HMR applies the change in place; no DSH restart. The tools appear as `mcp__onshape__*` from the next turn on.
- The endpoint is Onshape Labs' FeatureScript MCP server (`https://fs-mcp.labs.onshape.app/mcp`, bridged by `npx mcp-remote`). It writes FeatureScript and runs it inside the user's documents — it is not a REST-shaped CAD API: no sketch/extrude tools, no STEP/STL export.
- OAuth: the first call opens the browser; the user approves on `mcp-auth.labs.onshape.app`. `mcp-remote` caches the grant at `~/.mcp-auth/mcp-remote-v1/a8d6348993e80abb41c408d724718070_tokens.json` (the hash of that URL). A tool call failing with `invalid_token` / `invalid_grant` means re-auth: drop that file and reconnect — this needs the user at the browser, so ask rather than retrying in a loop.
- Every call spends the user's **annual** Onshape API allocation (2,500 requests/year on Free/Standard; HTTP 402 when it runs out). No overage: say once per session that this work consumes it, and read `get_api_usage` at the start.
- Cost ladder, cheapest first: `test_featurescript` (bare lambda, best error messages) → `put_featurescript` (compile check) → `test_feature` (expensive; compile failures surface only as `could not find Trojan feature spec`) → `create_geometry` (most expensive: branches a workspace, renders three views). Never debug a compile error through `test_feature`; call `create_geometry` once at the end, with `clean=false` to keep the branch.
- Cheap loop: get `did/wid/eid` from the document URL the user pastes (free), keep that Part Studio open in a browser tab (it regenerates live, zero API cost), predict the numbers by hand, then verify in ONE batched `test_featurescript` lambda — body counts, volumes, bounding boxes, point probes in a `report` array — before pushing.
- `test_featurescript` takes a lambda only (a top-level `import` fails); its `id` argument arrives as a map, so `makeId(...)` your own.
- Derived parts from a COTS library: `FRCBearing::import(path: "did/versionId/elementId", version: "<microversionId>")` — the version is the tab's microversion, not the document version; Part Studios only.
- `search_featurescript_documentation` is weak for API details; `get_featurescript` on a std-library element (`did/version/eid`) reads the real source.

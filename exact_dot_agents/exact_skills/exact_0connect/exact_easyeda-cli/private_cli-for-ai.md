# For AI: Command-Line Client

Operational notes for driving the editor through the CLI. Concepts and command
discovery are covered in [SKILL.md](./SKILL.md); this file collects the recipes
and gotchas that are not discoverable from `--help` alone.

Everything below was verified against **client 4.1.128**. API visibility may
change between versions — re-check with `doc api --search` / `--method-name`
before relying on a signature.

## Screenshots

There is **no dedicated screenshot subcommand** (`--search screenshot` matches
nothing relevant). All image capture goes through `invoke` and the extension
API.

### Current canvas (what you see in the window)

`eda.dmt_EditorControl.getCurrentRenderedAreaImage(tabId?)` — beta — returns a
`Blob` (`image/png`) of the currently rendered canvas area. Without `tabId` it
uses the last focused canvas. Returns `undefined` when no canvas is rendered.

```bash
# probe: size/type only
lceda-pro invoke --session <SID> --code '
const img = await eda.dmt_EditorControl.getCurrentRenderedAreaImage();
if (!img) throw new Error("no rendered image");
return { size: img.size, type: img.type };'
```

To get the pixels back to the caller, convert the Blob to base64 in the
invocation (or write it to disk with `eda.sys_FileSystem.saveFileToFileSystem`
inside the same invocation):

```javascript
const img = await eda.dmt_EditorControl.getCurrentRenderedAreaImage();
const b64 = await new Promise((res) => {
	const fr = new FileReader();
	fr.onload = () => res(String(fr.result).split(',')[1] || '');
	fr.readAsDataURL(img);
});
return { size: img.size, type: img.type, b64 };
```

```javascript
await eda.sys_FileSystem.saveFileToFileSystem(
	'C:/path/to/shot.png', img, undefined, true); // 4th arg: force overwrite
```

### Whole page at a chosen resolution

`eda.sch_ManufactureData.getPngFile(name, { width, height })` — beta, since
v3.2.183 / v4.1.23 — exports the schematic as PNG (max side 4096; give only
`width` or only `height` and the other follows the aspect ratio). Multi-page
schematics return a ZIP instead of a single PNG, and the returned file name is
authoritative — do not infer it from the requested name.

### Frame the shot: region and selective captures

`getCurrentRenderedAreaImage()` captures whatever is on screen, so a
full-canvas capture of a dense board is usually too small to read — and the
copper-pour hatch can bury the traces you are trying to verify. Aim the camera
first, then capture:

- **Region** — `eda.dmt_EditorControl.zoomToRegion(left, right, top, bottom, tabId?)`
  (beta; PCB coordinates in mil, schematic/symbol in 0.01 inch),
  `zoomToSelectedPrimitives()` after selecting the primitives of interest, or
  `pcb_Document.zoomToBoardOutline()` for the whole board. Give the render a
  moment to settle before capturing.
- **Selective** — hide the layers that clutter the shot (copper pours,
  silkscreen, ratlines, …) with `eda.pcb_Layer.setLayerInvisible(layer)` — one
  layer id or an array (`EPCB_LayerId`: `MULTI` 12, `TOP_SILKSCREEN` 3,
  `RATLINE` 57). Restore with `setLayerVisible(...)` afterwards so the user's
  window is left as you found it.

```javascript
// zoom to a region, hide silkscreen + ratlines, capture, restore
await eda.dmt_EditorControl.zoomToRegion(0, 2000, 0, 1500, tabId);
await eda.pcb_Layer.setLayerInvisible([3, 57]); // TOP_SILKSCREEN, RATLINE
await new Promise((r) => setTimeout(r, 500));
const img = await eda.dmt_EditorControl.getCurrentRenderedAreaImage(tabId);
await eda.pcb_Layer.setLayerVisible([3, 57]);
return { size: img.size, type: img.type };
```

A framed, decluttered capture is far more useful for verification than a
full-canvas one.


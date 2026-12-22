# GerberLens

GerberLens is a browser-based PCB inspection and review app for Jira, with Confluence attachment imports and a contextual Rovo agent. It uses local CAD parsing and Forge storage. PCB data is processed inside the app and is never sent to an external CAD service.

## Capabilities

- **PCB Viewer and Compare:** high-DPI canvas, pan/zoom, orientation, rotation, measurements with reliable center snapping, component/pin/net details, layer color/opacity/order/isolation, semantic differences and bounded raster XOR. Older/Newer rigid alignment includes corresponding drill centers. PNG, comparison CSV and printable HTML layer reports include source names and raster resolution.
- **3D Viewer:** local Three.js CAD-style scene with unrestricted trackball rotation, pan, zoom, fit, reset, fullscreen and top/bottom/isometric views. Closed PCB outlines, cutouts, verified drills, declared thickness, surface copper, available mask and silkscreen are rendered from source geometry. Silkscreen text uses a preview font; absent thickness stays unknown and yields a planar substrate. KiCad ZIP packages can supply self-contained VRML 2.0 (.wrl, .vrml, KiCad units of 2.54 mm) or converted STL (millimetres) referenced by footprints; scale, offset, rotation and board-side placement are applied locally. Missing or unsupported models leave a bare board. STEP, textures, remote references, structural VRML node reuse and complex routed drill features remain unsupported; no substitute component bodies are generated.
- **BOM & assembly:** searchable component list and grouped BOM CSV, placement selection across supported views, and a per-source browser-local checklist.
- **Schematic and design documents:** local inspection of modern KiCad schematics (embedded symbol line/rectangle/circle/arc and pin geometry, wires, labels and sheets), legacy schematic wires and references, modern symbol libraries, footprint files, and KiCad project metadata. Load the required sheets separately in Sources; reference matching cross-probes the current PCB. Legacy external symbol bodies, complex modern symbol features, electrical schematic analysis and library resolution are incomplete.
- **Manufacturing:** KiCad PCB, RS-274X/X2 Gerber, Excellon (explicit units; ambiguous drill coordinates are preview-only), and bounded ZIP imports. An ODB++ ZIP subset reads the matrix and one step's standard circular and orthogonally oriented rectangular pads, round-aperture lines/arcs and straight polygon surfaces. Unsupported features and negative matrix layers are reported; incomplete layers disable measurements and XOR. ODB++ component/net data, panel/step repeat, arbitrary symbols, compressed feature members, and tar/gzip containers are unsupported. See the [ODB++ format specification](https://odbplusplus.com/design/odb-design-format-specification/).
- **Collaboration:** registered Jira source sets are immutable, and original historical comparison and discussion records remain accessible through permission-checked resolvers. Component/board comments and Jira tasks retain exact association, duplicate prevention and write confirmation. Rovo provides one native board-chat entry point and a selected-component explanation shortcut. The native conversation retains the capabilities for changes, discussion and evidence-backed rationale; the bridge creates a new conversation when explicitly opened. All seven MCP identifiers remain unchanged.
- **My boards:** private Forge-stored personal PCB/fabrication files, independent of ticket boards. Owners can explicitly grant or revoke another Atlassian account's read access. Personal files are bounded to 300 KB before compression and 200 KB compressed storage. Shared sources appear in the recipient's My boards list; they are not Jira attachments.

## Development

From the Forge app directory:

```sh
npm ci
npm test
npm run build
python tests/browser_smoke.py
forge lint
```

The browser suite needs Python Playwright and Microsoft Edge. It uses local fixture resolvers and compiled assets; it makes no live Jira mutations.

GerberLens reuses the MIT-licensed tracespace Gerber parser/plotter, fflate and Three.js (including local VRML/STL loaders), and its own bounded KiCad and ODB++ readers. Raster geometry comparison has finite resolution and reports omitted pad shapes, so it is intended for visual inspection and review. Live Jira/Confluence permissions, native Rovo rendering and MCP connectivity require site-level verification after development deployment.

The stable fallback branch is gerberlens-clean-ui. The viewer release remains a local development candidate unless explicitly approved for a different environment.

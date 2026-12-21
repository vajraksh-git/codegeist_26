# GerberLens — PCB Viewer

GerberLens is a PCB viewer for inspecting KiCad and fabrication files, comparing revisions, and collaborating through Jira. Open **GerberLens** in your Jira project and choose an existing board or use Import PCB on a Jira issue. A single PCB file opens directly in Viewer. Add another revision only when a comparison is useful.

## Viewer controls

- Drag to pan, scroll to zoom around the pointer, and use **Fit** to frame the board. **Reset view** returns to the top at fit scale. **Full view** opens browser fullscreen when available and expands within the app frame otherwise. [Atlassian Forge iframe capabilities](https://developer.atlassian.com/platform/forge/custom-ui/iframe/)
- **Bottom** mirrors the board geometrically. Coordinates and signed X/Y measurement offsets retain the source axis convention. Select **Measure**, click two points, and use Escape to clear the tool. Units can be switched between millimeters and inches.
- Open **Layers and fabrication** to show, hide, isolate or correct individual artwork layers. X2 file-function attributes take precedence over filenames. The viewer keeps visibility and manual corrections during app navigation. Corrections are viewing preferences for the current session.
- In **Components**, search by reference, value, footprint or net. Open a pin's net to highlight connected KiCad pads and copper. **Export BOM CSV** groups the extracted component records for the inspected revision. **PNG** captures the current camera, orientation and visible layers. Use **Comments on canvas** to control whether comment markers appear in the image.
- **Compare** overlays the exact baseline and candidate. **Side by side** gives both revisions the same scale and shares pan and zoom. Selecting a change preserves the camera. **Locate** centers the chosen component. **Focus changes** dims other geometry.

Native KiCad PCB, Gerber RS-274X and X2 artwork, Excellon `.drl` and fabrication ZIPs use the existing parser stack. Gerber exposes geometry without component or net inference. Excellon integer coordinates without a declared digit format and zero suppression remain viewable, with measurement disabled while that layer is visible. Plating names come from source metadata or explicit filename conventions. Gerber geometry and drills must share a source coordinate origin to align.

The workspace has five tabs:

- **Viewer** — inspect geometry and select components without moving the camera. Use Locate to center a selected part.
- **Changes** — inspect objective changes between two selected revisions and see the overlay.
- **Components** — search references, values, and footprints in the selected revision.
- **Activity** — discussion and explicit Jira associations, with comments independently resolved or reopened.
- **Files** — choose Upload, Jira attachments or Confluence attachments; inspect validation results, open files, add revisions or select an earlier comparison.

Layer controls and component details are collapsible. The board remains visible beside the active panel, including at narrower host widths. Rovo and MCP retain their existing keys and retrieve factual board records and activity.

## Local verification

Run from the app directory with the existing dependencies:

```powershell
npm test
npm run build
uv run --no-project --with playwright python tests/browser_smoke.py
forge lint
```

After authorization, deploy to development with `forge deploy -e development --non-interactive`. The project tab, issue panel and agent are titled GerberLens. The app ID and existing module keys are preserved. The prior Jira user-read scope upgrade is required before deployment.

### Revisions and review history

Open **Files** to view saved comparisons or open one or two registered revisions. Each board has a persistent ID; each revision is addressed by the SHA-256 of its bytes within that board. Comparison identity includes the ordered baseline and candidate hashes. Import a new revision belonging to the existing design, or choose **Create new board (different design)** when importing another design. Imported files stay in Jira or versioned Confluence attachments. Reopening a comparison checks source access and exact content hashes.

Comments bind to the comparison and the actual revision containing their component. Jira tasks link to the exact comparison; use **Link existing** to explicitly carry a task forward while keeping its previous association. Legacy records without verified comparison identity are displayed as earlier or unspecified. Jira parent-child relationships remain intact. Older comparisons lost before the registry was added cannot be reconstructed with certainty; their preserved tasks and comments are never assigned by component-name matching.

Board activity reports actual Jira statuses. The viewer does not calculate release readiness or inferred blockers. Legacy evidence and action keys are retained for compatible reads and explicit submissions.

See [DEMO.md](DEMO.md), [skill.md](skill.md) and [TEST_REPORT.md](TEST_REPORT.md).

Fresh installations contain no boards. Import PCB is the starting action. Test files are available in the repository for local verification only and are excluded from the Forge deployment.

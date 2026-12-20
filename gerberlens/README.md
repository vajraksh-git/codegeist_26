# GerberLens

GerberLens brings PCB evidence into the Jira engineering change order (ECO) where a hardware team signs off. Firmware needs to know whether an IC pin changed nets. Mechanical needs the connector's old and new positions. Procurement needs the exact parts and values that changed. A screenshot leaves each team dependent on the engineer with KiCad open. GerberLens reads release attachments directly from a Confluence spec page or the Jira issue. Reviewers can inspect the original board, see the associated Jira work, and create a follow-up at the affected component.

## Judge testing guide

Use a Jira project where you can attach files, edit an ECO and create issues. Replace `HW-12` and `HW` below with that ECO's key and project. The [four-minute recording script](SUBMISSION.md#four-minute-demo-video) includes a shot list.

1. **Open Import on the ECO.** The drawer has three sources. **Jira** lists this ticket’s existing attachments. **Confluence** finds linked spec pages or searches by page title. **Upload** accepts a drop or file picker and attaches the new files to Jira. A single KiCad board supplies layers, components and nets. Select **Rev A (.kicad_pcb)** and **Rev B (.kicad_pcb)** to compare releases.
2. **Test a Confluence release.** Attach the two boards and a fabrication layer to a Confluence page you can read. Link the page to the Jira ECO, then choose **Import → Confluence**. Select the linked page, or search for its title. Select the revisions, tick the fabrication files and click **Load selection**. Verify the page-title link in the panel and that Jira has no new attachments. Run the same diff from Rovo. The review records the selected versions. Publishing a newer attachment lets another reviewer explicitly select it.
3. **Test layer stacking or the sample.** Use **Import → Upload** to add a `.GBL` and then a `.GTL` in separate uploads. Open **Gerber** and check both layers. The existing revision tabs and diff remain available. A ZIP works too. The Jira and Confluence pickers offer labeled checkboxes and **Select all Gerbers**. **Parser notes (N)** holds nonfatal assumptions. **Clear** unloads the review and removes it from the Hub, while Jira work, review notes and source attachments are retained. For the judge reference board, use **No KiCad file handy? Load sample Rev A & Rev B** at the foot of the drawer. Expect 78 × 48 mm, 18 components in A and 19 in B.
4. **Inspect the changes.** Select **Diff Overlay** and the **Rev A → B Diff** tab. The table below gives the expected sample results. Select a component, pan, zoom at the pointer, and use **Fit** to reset. Toggle Top Copper, Bottom Copper, Silkscreen and Edge Cuts. The toolbar also offers green, black and blue solder masks.
5. **Verify live health.** In native Jira create an open Bug called `U1 pinout needs review`. Link it to the board’s Jira issue or create it as a child of that issue. After Jira indexes it, refresh the panel. Enable **Health Heatmap** and inspect U1 on Rev B. Its inspector should link to the Bug. Move the Bug to In Progress and then Done. With no higher-priority issue on U1, the highlight changes from red to amber to green. Health refreshes on focus, on **Refresh**, and every 30 seconds while visible.
6. **Turn evidence into work.** In **Inspector & Pins**, select J1, enter a clearance question and drop a pin. **All board pins** is the default. Select U1 and check that the J1 pin remains in the list. Switch to **Selected component pins** to narrow the list. Click **Create review task** on the pin and open the returned key. Check the mechanical change in its description and the parent or ECO link. A project without a usable subtask type falls back to a supported standard issue type. Jira surfaces template-specific required fields.
7. **Check project scope.** Open **GerberLens Board Hub** in project navigation. Select the ECO and verify its board, affected Jira links and project totals. With only the sample review imported, expect 19 components and four impact flags. A Bug that matches several components counts once as a blocker. Resolve the pin in the panel and refresh the Hub to check the open-pin total.

| Sample component | Deterministic evidence | Overlay |
| --- | --- | --- |
| U1 | Firmware · pin 14 net changes from PA2 to PA5 | Amber modified |
| R14 | Procurement · resistor value changes from 10k to 4.7k | Amber modified |
| J1 | Mechanical · USB-C connector moves 2.5 mm | Cyan moved with a dashed outline at the Rev A position |
| C12 | Procurement · 1uF capacitor added | Green added. Swap A and B to see red removed. |

### Rovo Chat, Rovo Studio and an external IDE

1. In Rovo Chat, choose **GerberLens PCB Agent**. Ask “Summarize the board on HW-12” and “Which pin and net changed on HW-12?” Compare U1, pin 14 and both net names with the panel. Ask “Which PCB components on HW-12 in project HW have open Jira work?”
2. With U1 selected and **All board pins** visible, ask “Add a warning pin on R14 on HW-12 with the note ‘Confirm substitute stock’.” The pin should appear within the five-second visible-panel polling interval. Ask “Create an ECO subtask on HW-12 for R14 with summary ‘Verify resistor sourcing’ and description ‘Check the 4.7k replacement’.” Open the actual returned key.
3. A site admin can manage the installed app’s MCP tool exposure in Atlassian Administration under **Connected apps → GerberLens**. In Rovo Studio, open an agent you can edit, add the GerberLens tools available to the site, and test the same questions with the ECO key. The bundled ECO Agent already declares all five actions. [Atlassian Forge MCP modules](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-mcp/)
4. In Cursor, Claude Code or Codex, connect the hosted HTTP endpoint, authenticate to the installed Atlassian site and discover the enabled tools. The open-source skill includes the exact connection commands and an agent workflow. For clients that load skills by convention, copy it into the client's skills directory as `gerberlens-eco-review/SKILL.md`. [IDE skill and connection commands](skill.md)
5. Compare all five results with Jira. On a fresh ECO, add just one KiCad attachment and ask for its summary and health. A diff reports `TWO_REVISIONS_REQUIRED`. With only Gerber artwork, check the layer list and empty component matches. An empty issue returns `NO_HARDWARE`.

| MCP tool | Example arguments |
| --- | --- |
| `get-board-summary` | `{"issueKey":"HW-12"}` |
| `diff-board-revisions` | `{"issueKey":"HW-12"}` |
| `get-board-health` | `{"projectKey":"HW","issueKey":"HW-12"}` |
| `add-pcb-review-pin` | `{"issueKey":"HW-12","componentRef":"U1","note":"Confirm PA5 in firmware","severity":"warning"}` |
| `create-eco-subtask` | `{"issueKey":"HW-12","componentRef":"U1","summary":"Check GPIO mapping","description":"Verify pin 14 against Rev B"}` |

## Architecture and data handling

| Surface | Responsibility |
| --- | --- |
| `jira:issuePanel` | React and Vite Custom UI. A 2D canvas plots the original ECAD bytes, with component inspection, semantic diffs, live Jira state and spatial pins. |
| `jira:projectPage` | Board Hub aggregates visible imported ECOs and opens their physical health maps. |
| `rovo:agent` and `rovo:mcp` | The ECO Agent and Atlassian-hosted MCP endpoint share the five action handlers above. Rovo interprets the request. Forge computes the geometry, matches and before/after evidence. |
| Forge resolvers and Jira REST | The panel uses the caller's Jira access. Actions use `api.asApp()` for Jira operations and read-only checks against the authenticated caller's issue visibility and permissions. Project issue search is paginated. Follow-ups use project issue-type metadata. |
| Forge KVS and release attachments | Jira or the selected Confluence page holds the originals. Installation-scoped KVS holds the review selection, project index, numbered pins and follow-up reservations. Compact reviews cache geometry and source bytes. Dense reviews reread the selected files, including the pinned Confluence attachment versions. The panel, Hub and all five tools check the caller’s access to the selected sources before returning cached board data. |

Jira is required and Confluence is optional on the same site. The Jira and storage scopes are `read:jira-work`, `write:jira-work` and `storage:app`. Confluence adds `read:page:confluence`, `read:attachment:confluence` and `read:content-details:confluence` for title search. The Jira read, Confluence page and attachment scopes allow offline permission checks for external tools. The manifest declares local resources and no external egress, remote backend or tunnel. No external LLM key is required. A connected MCP client receives the tool output its user is authorized to request. Atlassian determines Runs on Atlassian eligibility for the deployed release. [Forge MCP authorization](https://developer.atlassian.com/platform/forge/read-jira-issues-with-a-rovo-mcp-tool/) · [Runs on Atlassian](https://developer.atlassian.com/platform/forge/runs-on-atlassian-apps/)

### Import limits and interpretation

- Direct upload accepts up to **3,500,000 bytes per file**. Forge limits incoming frontend invocations to 500 KB. The browser sends up to four indexed 240 KiB binary chunks concurrently (320 KiB base64 each), and Forge verifies the reassembled SHA-256 before attaching the file in Jira. For larger files use Jira’s native attachment uploader, then **Import → Jira**. [Forge invocation limits](https://developer.atlassian.com/platform/forge/limits-invocation/)
- Jira and Confluence import accept up to **12 MiB per attachment**, **24 MiB of selected files per review**, and up to 32 fabrication layers. Supported entries in a ZIP may total 12 MiB uncompressed. Parsed geometry is capped at 24 MiB and the packaged source response at 4.3 million base64 characters. An import that exceeds the budget leaves the preceding review available.
- KiCad 7/8/9 and legacy module parsing covers footprint placement, values, pad nets and functions, tracks, drilled vias, footprint and board edge arcs, and plated or unplated pads. The renderer approximates curves and some custom pad shapes. Use the source ECAD tool for fabrication and design-rule checks.
- Jira health scopes visible issues by Jira link, child relationship, or an exact issue key or selected KiCad filename in the summary, description or labels within the same project. It then matches complete component designators in summaries and descriptions. Done and In Progress take precedence over issue type. Open Bugs, Blockers and critical/highest-priority work are red. Other open work is blue. Multiple matches use the most urgent visible state.

## Build and verify

From this app directory in PowerShell, use Node 24, npm and Forge CLI 16. The browser smoke check below uses Python through `uv`, Playwright and an installed Microsoft Edge. It runs the actual built frontend and resolvers against local Jira and KVS test doubles.

```powershell
npm ci
npm test
Set-Location static/frontend
npm run build
Set-Location ../..
forge lint --approve MAJOR_VERSION_RULE
uv run --no-project --with playwright python tests/browser_smoke.py
```

Pass the path to a large real `.kicad_pcb` file as the final browser-test argument to exercise the native attachment workflow and report pan/zoom frame intervals. The built Custom UI resource is `static/frontend/dist`. The three bundled hardware files are included through `app.package.extraFiles`.

## Deploy and upgrade

Run from the directory containing `manifest.yml` as a contributor to the registered app. These commands target an **existing development installation** on your Forge demo site. The three Confluence read scopes require a major-version scope upgrade. Plain `forge lint` reports this as an approval item. The named CLI rule acknowledges that specific upgrade.

```powershell
forge deploy --verbose -e development --approve MAJOR_VERSION_RULE --non-interactive
forge install --upgrade --demo-site --verbose -e development --product Jira --confirm-scopes --non-interactive
```

Connect **Confluence** to the Jira installation on the same site under Atlassian Administration → Connected apps → GerberLens. The optional product connection is a separate administration step. A Jira-only site can use the Jira and Upload tabs. [Atlassian multi-app migration](https://developer.atlassian.com/platform/forge/migrating-a-forge-app-to-support-multiple-atlassian-apps/)

For the production release, use the production environment in both commands. On a first production installation omit `--upgrade`.

```powershell
forge deploy --verbose -e production --approve MAJOR_VERSION_RULE --non-interactive
forge install --upgrade --demo-site --verbose -e production --product Jira --confirm-scopes --non-interactive
forge eligibility -e production
```

After upgrading, import a restricted Confluence release as an authorized reviewer. Check the panel, Hub, Rovo and external MCP as both that reviewer and a Jira user without access to the page. The latter should receive an unavailable-source result. For release evidence and Marketplace preparation, see the [progress tracker](../progress.md) and [submission pack](SUBMISSION.md).

## Release Command Center

Import the current board selection to register content hashes, then open the project page. The assessment connects measured changes to linked Jira requirements and revision-specific reviewer evidence. Use **Inspect board changes** for the existing canvas. The ECO Coordinator and the MCP read tool return the same findings. See [the reproducible demo](DEMO.md), [architecture](ARCHITECTURE.md) and [test report](TEST_REPORT.md).
## Repairing an existing workspace

Open the GerberLens issue card and choose **Open board workspace** for the full-size modal. On the project Overview, **Register existing revisions** reads the accessible original attachments and computes their hashes. If a source has moved, use **Import hardware** to select its replacement. To inspect fabrication files, choose the files in Import and explicitly select the matching KiCad revision under **Fabrication source belongs to**.

# GerberLens implementation tracker

Updated 7 December 2026. The Forge app lives in `gerberlens/`.

| Plan step | State | Evidence |
| --- | --- | --- |
| 1. Inspect the starter | Complete | Confirmed Forge CLI 16.1.0 and Node 24. Preserved the registered app ID. Baseline lint found a missing UI build and missing Rovo metadata. |
| 2. Build and test the hardware engine | Complete | KiCad parsing, RS-274X plotting, Gerber ZIP import and deterministic diffs pass six Node test groups. An independent kiutils reader opened the 18- and 19-footprint boards. |
| 3. Implement Forge, Jira and Rovo | Complete locally | Five shared actions serve the agent and MCP. Six additional workflow tests cover the actual handlers with Jira and KVS test doubles, including access checks, concurrent pins, subtask fallback and recovery after a lost create response. |
| 4. Build and inspect the Custom UI | Complete locally | A clean `npm ci` and `npm run build` succeeded. Both Jira modules point to the verified Vite resource. The production bundle passed a browser smoke test under a same-origin CSP. |
| 5. Validate the finished manifest | Complete | `forge lint` returned **No issues found**. The installed CLI's webpack configuration compiled the backend and all six handler exports loaded. The original app ID, local icon, relative JS/CSS paths and five tool registrations were checked. |
| 6. Supply deployment commands and verification checklist | Complete | The [runbook](gerberlens/README.md) includes install and upgrade commands, all five MCP inputs, Jira and Rovo checks, and a five-minute walkthrough. |

## Verification evidence

- **12 automated tests passed.** The sample loader uploads the original files and calls the attachment importer with Jira's returned IDs. The integration test checks byte identity and compares the two import results.
- **The 78 × 48 mm sample has four revision impacts.** U1 pin 14 changes from PA2 to PA5. R14 changes from 10k to 4.7k. J1 moves 2.5 mm. C12 is added in Rev B.
- **Browser checks passed** for sample loading, pointer selection and panning, revision and layer switches, Gerber pixels, zoom and fit, diff selection, pin creation, Jira follow-up, attachment re-import and Board Hub totals. The mobile layout fit at 390 px. The run used the production frontend and actual resolver code with local Jira and KVS substitutes.
- **CSP and scope** were checked with locally bundled scripts, styles and artwork. The browser run reported zero CSP violations. Jira remains the destination for full ticket details, workflow and assignees.

## Remaining on the target site

- [ ] Deploy to the development environment and install or upgrade on the Forge demo site.
- [ ] Import the samples and a separate hardware attachment. Verify persisted pins, live issue status colors, real Jira follow-ups and project totals.
- [ ] Invoke all five actions in Rovo Chat with a site account.
- [ ] Enable external tools in Atlassian Administration, connect an MCP client through OAuth and repeat the read and write checks.
- [ ] If pursuing the Marketplace bonus, complete the separate listing and publication process.

## 8 December 2026 · Release polish and cross-silo library

The project owner verified the existing Jira panel, Board Hub, Rovo Agent and all five MCP tools on one-atlas-gztm.atlassian.net. The ECAD palette, semantic diff, upload validation, sample fallback, skill and submission pack are present. The pre-library Node suite passed all 21 tests. The production Vite build retained the CommonJS factory unwrap and replaced the two tracespace dynamic global lookups with globalThis.

- [x] Read the existing tracker, manifest, runbook and submission copy.
- [ ] Add permission-checked Confluence discovery, versioned release import and page attribution.
- [ ] Consolidate the import controls and preserve existing revisions while adding fabrication layers.
- [ ] Parallelize indexed upload chunks and collapse nonfatal parser notes.
- [ ] Run the updated test suite, production build, browser CSP smoke test and Forge lint. Record local results separately from the installed-site checks.

### Cross-silo implementation checkpoint

- [x] Implemented same-site linked pages, title search, paginated attachment discovery, version-pinned downloads, source attribution and shared Jira/Confluence import. Local permission-revocation tests cover the panel, Hub and all five actions.
- [x] Consolidated Jira, Confluence and Upload into one drawer. Added persistent revision choices, fabrication checkbox chips, inner copper and incremental stacking, collapsed parser notes and a ticket-level Clear.
- [x] Replaced serial uploads with four bounded workers. Each 320 KiB base64 request is stored in pieces below the 240 KiB KVS value limit. Out-of-order completion reproduced the original bytes in Jira.
- [x] Updated the judge guide, Marketplace copy, Devpost text and four-minute recording script. CLI lint reported zero warnings and errors plus the expected new-scope approval. The explicit major-version approval passed.

### Changed-file inventory for the release polish and library

Paths below are relative to the Forge app except for the workspace tracker.

| File | Change |
| --- | --- |
| `manifest.yml` | Kept the registered app ID and five tool registrations. Declared required Jira, optional same-site Confluence and three Confluence read scopes. |
| `src/confluence.js` | Discovers linked pages, searches titles, follows attachment pagination, checks caller visibility and downloads the chosen attachment version. |
| `src/index.js` | Shares import, access and source checks across the panel, Hub and actions. Registers library, additive upload and clear resolvers. Prevents overlapping edits from silently replacing an active review. |
| `src/jira.js` | Shares the attachment pipeline for samples, uploads, versioned Confluence files and multi-layer selections. |
| `src/storage.js` | Keeps source ownership and selection with the cached model. Dense reviews retain a source index. |
| `src/uploads.js` | Validates chunk indices and content hash, stages bounded KVS values and reserves the Jira upload against concurrent retries. |
| `src/pcb/uploads.mjs` | Shares supported extensions, direct-upload limits, chunk size and revision ordering. |
| `src/pcb/kicad.mjs` | Handles plated, unplated and slotted pad drills and modern fill flags. |
| `src/pcb/import.mjs` | Preserves both Gerber factory unwraps and imports standalone artwork, mask, inner copper, drill files and ZIP sets. |
| `src/pcb/layers.mjs` | Uses filenames and Gerber attributes to classify fabrication layers and label picker chips. |
| `src/pcb/open-review.mjs` | Opens original source bytes in the browser and composes multi-file artwork. |
| `src/pcb/review.mjs` | Adds semantic change categories to deterministic cross-team diff evidence. |
| `static/frontend/vite.config.js` | Exposes both tracespace factories to ES modules and replaces their legacy dynamic global lookup for CSP. |
| `static/frontend/src/Board.jsx` | Draws the ECAD palette, mask themes, drilled pads, diff ghosts and fabrication stack in a stable layer order. |
| `static/frontend/src/gerber.js` | Draws copper flashes in gold and preserves per-layer polarity. |
| `static/frontend/src/main.jsx` | Hosts the two-button header, source links, pin filters, semantic legend, empty state and collapsed parser notes. |
| `static/frontend/src/ImportDrawer.jsx` | Provides the Jira, Confluence and Upload tabs, preset revision slots, labeled fabrication checkboxes, sample and Clear. |
| `static/frontend/src/upload.js` | Sends up to four indexed chunks at once, tracks completions, and merges the resulting Jira attachments. |
| `static/frontend/src/style.css` | Styles the graphite board surface, responsive header, import drawer, layer chips and review legend. |
| `tests/forge-fixture.mjs` | Models paginated Confluence pages, version-specific downloads, permission revocation and the KVS value limit. |
| `tests/readiness.test.mjs` | Covers KiCad versions, semantic diffs, upload validation, byte identity and the five actions on single, empty and artwork-only ECOs. |
| `tests/library.test.mjs` | Covers source discovery, mixed-source stacking, revision preservation, stale edits, revocation, Clear and out-of-order upload completions. |
| `tests/browser-fixture.mjs` | Serves the built assets with strict CSP and supplies local Jira, Confluence and KVS responses to the real resolvers. |
| `tests/browser_smoke.py` | Exercises the drawer, upload and drop, Confluence release selection, Gerber pixels, notes, pins, tasks, Hub and 365 px layout. Accepts a large real board for pan/zoom timing. |
| `skill.md` | Provides IDE MCP connection commands, source permissions, evidence interpretation and write workflows. |
| `README.md` | Documents architecture, source and size limits, judge workflows, scope upgrade and the restricted-page release check. |
| `SUBMISSION.md` | Contains Marketplace and Devpost copy and a four-minute demo built around a linked Confluence release. |
| `../progress.md` | Appends dated milestones, verification evidence and remaining site and publication checks. |

### Final gate · 8 December 2026

| Check | Result |
| --- | --- |
| Node tests | **25 passed, 0 failed, 0 skipped.** Includes all 21 previous tests and four new cross-product and transport tests. |
| Vite production build | Passed from `static/frontend`, 254 modules transformed. The relative asset paths resolve under the manifest resource. |
| Production browser smoke | Passed in Edge under same-origin CSP with zero policy violations or uncaught JavaScript errors. Used the actual built frontend and handlers with local Jira, Confluence and KVS substitutes. Verified the two header buttons, real file pick/drop, linked pages and title search, mixed sources, retained revisions, semantic diff, collapsed parser notes, Clear, pin scopes, Jira follow-up, Hub and narrow layout. |
| Large board | The 189-component KiCad 8 video board opened through the native attachment flow. Scripted pan/zoom frame intervals on this machine were **17.0 ms median and 25.2 ms p95** in the final run. |
| Forge lint | Plain lint reported **0 errors, 0 warnings, 1 major-version approval** for the added scopes. `forge lint --approve MAJOR_VERSION_RULE` exited 0 with **No issues found**. |
| Backend and skill | The installed Forge CLI webpack configuration compiled all six handler exports. The skill validator passed. |
| Site baseline | Read-only installation inventory lists Jira development major version 2 at one-atlas-gztm.atlassian.net. The cross-silo release was exercised locally and is ready for deployment. |

**Remaining release work**

- [ ] Deploy this build, upgrade the existing demo-site Jira installation and connect optional Confluence on that site. Commands appear in the README.
- [ ] On the upgraded site, import a restricted release from its Confluence page. Repeat the panel, Hub, Chat and IDE checks with accounts that have and lack page access. Record end-to-end upload time on the site if reporting a speedup.
- [ ] For a production listing, verify eligibility on the deployed version, meet the multi-app paid-listing requirement, record the four-minute demo and submit the Marketplace and Devpost entries.

## 9 December 2026 · Board review UX and Jira issue scope

- [x] Scoped the panel, Board Hub and MCP health results to visible Jira links, children and explicit board identifiers. Added a regression test for unrelated boards sharing U1.
- [x] Removed the Hub shortcut and replaced old change-management labels. Muted the Confluence source link and limited the Jira status legend to statuses present on the viewed board.
- [x] Added component categories in the inspector, diff and canvas. The inspector shows changed pins inline and keeps the full pin list collapsed by default.
- [x] Renamed the GerberLens PCB Agent and required parsed before/after evidence in its review pin prompt. Existing Forge keys stay registered.
- [x] Verified 26 Node tests, Vite production build, browser smoke under strict CSP, and Forge lint with no issues.
- [ ] Verify the updated agent prompt and board-specific Jira links after the next deployment.

## Compact board workspace and comments

- [x] Consolidated board identity, provenance, revisions, Rovo and import into one toolbar. Verified both views fit a 1000 × 560 browser viewport without page scrolling.
- [x] Added part search, component centering and spotlight, team impact filters, comment attribution and direct Jira task actions in the issue panel and Hub.
- [x] Production build, 26 Node tests and the local browser workflow passed, including a task created from a Hub search result.
- [ ] Verify the updated layout and clipboard behavior inside the installed Jira iframe after deployment.

## 2026-12-10 · V2 release assurance

- [x] Checkpointed the pre-V2 application and existing tracker in Git at 0da0fb9.
- [x] Added hashed revision registration, structured Jira and Confluence contracts, deterministic impact findings, evidence applicability and a policy-based human approval gate.
- [x] Added the Release Command Center, component investigation links, GerberLens agent, release-context read and reviewed MCP evidence submission.
- [x] Added an isolated robotics scenario, firmware config checker, guided setup and implementation documentation.
- [x] 33 Node tests passed, including mocked Jira/Confluence workflows. Vite build and production browser smoke passed. Upgraded development installation with the two requested Graph scopes.
- [ ] Live test the V2 Jira, Confluence, Graph, Rovo and IDE workflow using a dedicated demo project. Confirm access denial with a second account.
- [ ] Expand historical revision navigation, review-role policy, cross-revision comment filtering, impact resolution history and automatic discovery of prior validation work on child issues.
## 2026-12-10 · Product correctness repairs

- Checkpointed V2 at 022c0f0. Added explicit board/revision/artwork binding, migration and import recovery, compact Jira issue card with a modal, related-board lookup and Confluence source guidance.
- Local verification: 35 tests and production browser smoke passed. Live PD-9 opened at Atlassian sign-in. Awaiting authenticated inspection, screenshots and real Rovo/Graph/MCP invocation. No demo records created in Jira.

## Signed-in development verification · 4.4.0
PD-9 previously inferred MotorCtrl from a shared Confluence page while its modal had no imported review. Removed that implicit association and validated requested modal targets through direct Jira relationships. The page titled PowerCtrl Hardware Release lists MotorCtrl A/B files. Loaded the bundled PowerCtrl sample explicitly on PD-9. Measured a 121 px issue card and 601 px modal, confirmed J1 moved 2.5 mm, Rev B Gerber renders without the semantic sidebar, and Rev A correctly has no fabrication. The live Coordinator returned four matching changes and insufficient evidence. Its enclosure-risk wording remains stronger than the available verification. Browser captures are under gerberlens/evidence. External MCP and Graph remain unverified.

## Focused hardware review redesign
- Pushed pre-redesign checkpoint f726eb4 to origin/main; local screenshots, notes and environment files excluded.
- Replaced command center UI with searchable hardware review list and change-first workspace. Added departmental task preview and revision-specific reservations, canonical broad diff, explicit suspicious-pair confirmation and contextual details.
- Existing 35 tests plus grouped task/stale-comparison regression passed. Production build passed. Forge lint blocked in sandbox by authentication/network. Browser smoke rerun pending.
- Remaining: external MCP and real Jira integration checks after authorized deployment; historical provenance and legacy tool write guarantees require further refinement.

- Browser smoke passed, and actual local screenshots at desktop and 1000×560 were inspected. Improved heading contrast and viewer controls. Forge lint succeeded with the authenticated CLI. No deployment performed.

## Workspace polish and storage quota
- Recoverable checkpoint: 2ae4feb, already pushed to origin/main.
- Implemented review summary, progress, Changes/Review tasks switch, searchable Jira picker, missing-group creation, compact list, 40/60 wide layout and stacked narrow layout. Removed redundant background polling. Status and comment refresh uses permission-checked project metadata; compact list avoids heavy geometry and old aggregate scans.
- Local fixture estimates: 26,189 to 1,802 direct KVS bytes for one live + pins pair, excluding queries and billing overhead. MotorCtrl local pair produces eight actual changes, PowerCtrl produces four.
- 38 Node tests, production build, responsive Playwright checks and Forge lint passed. Simulated dark theme and Rovo width changes locally. External MCP, actual billing and installed modal verification remain pending. No deployment or new permissions.

## Clean product implementation
- Branch gerberlens-clean-ui from pushed checkpoint e27263e. Replaced accumulated frontend/CSS with consistent comparison workspace, objective categories, explicit create/link Jira work, focus control and stable camera selection. Existing backend departmental tasks remain accessible. No new scopes; A/B registry retained.
- 39 Node tests passed, local browser smoke passed both real fixture pairs, responsive light/dark, camera and zero control-induced calls. Build and lint passed. Actual live Rovo/MCP and Jira link behavior remain to be verified.

- Development deployment 4.8.0 succeeded from 782e8f9 before the additional UI clarification. Actual live PD-7 MotorCtrl loaded eight changes and docked Rovo screenshot captured. No live mutations. Subsequent visual refinement prioritizes findings at narrow widths and selected evidence, investigation guidance and actual Jira work inline; Vite and local browser checks passed. Existing primary storage and action semantics preserved.

- Final commit 80e7722 deployed as development 4.9.0, Runs on Atlassian eligible. Main untouched; final local screenshots and actual 4.8 desktop Rovo sidebar inspected before deploying. Read-only final PD-7 opened with eight changes and Rovo visible. No live mutations or new scopes.

## Rovo / MCP integration audit and focused improvements
- Retained GerberLens GerberLens agent and all seven existing shared action/MCP keys; no CSS, comparison workflow, scope or storage schema changes.
- Ask Rovo now supplies issue, board identity, revision filenames/hashes and selected exact change evidence. Instructions distinguish measured facts, documented reasons and investigative leads.
- Added optional component-focused reads and exact revision guards, revision-scoped Jira work, and correlation IDs in responses and compact logs. Existing read result fields remain compatible.
- 40/40 local Node tests, Vite build and Forge lint passed. Forge 16.1.0 printed only its newer CLI availability notice. Local MotorCtrl A/B through the mocked Forge transport and actual parser returned U1 pads 18 and 48 TIM1_CH1 → TIM1_CH2; no Jira task created. A read-only demonstration firmware fixture flags both old expectations for investigation. No production firmware tested.
- Official external MCP preview endpoint and administrator/OAuth setup documented in skill.md. External client discovery/execution remains unverified until authenticated connection is available.
- Development 4.10.0 deployed successfully; Forge reported Runs on Atlassian eligibility. Live PD-7 MotorCtrl contextual launch carried the actual board UUID, both source hashes and the selected U1 pin 18 delta. Rovo reported both changed pins, linked PD-18/PD-11/PD-12/PD-13, and cited the Confluence release page; no documented reason was established in its first response. It called open work a blocker without substantiating that designation, so that wording needs human review. Forge development logs confirmed successful `summary` b0953a39-cffe-4f46-a593-634786fbe153, `diff` 4021e7d5-d6e4-457f-aea5-a0c4eec83ba8, and `health` d29be2c2-ba40-4efe-a61c-6c844d6518d9 on 2026-12-20 at 17:33:49 UTC. No live write actions invoked.
- Follow-up after live evidence review: the agent initially relied on source metadata. Extended existing `get-board-health` with optional `includeContext` and `componentRef`. It reads bounded caller-visible issue descriptions plus latest comments, and selected Confluence source page text, with source IDs and explicit unavailable/truncation coverage. Mocked integration verifies retrieval and user impersonation. Updated agent instructions to say when only metadata was fetched and distinguish heuristic health status from evidence of blocking release.
- Deployment 4.11.0 succeeded; Forge lint clean and Runs on Atlassian eligibility confirmed. Unauthenticated HTTP MCP initialize against the exact app endpoint returned HTTP 401 with OAuth challenge. No external OAuth connection was configured in the available client, so authenticated `tools/list` or `tools/call` is still pending; no external tool claim is made.
- Final 4.11.0 live Rovo trace verified `includeContext: true`, `componentRef: U1`, and both expected hashes. Actual diff output contained eight changes, including both U1 pad net transitions. Jira returned PD-7/PD-13/PD-18 descriptions and zero visible comments; Confluence page 2556167 v2 returned an empty-text body. None documented a design rationale. Rovo accurately reported missing rationale; it still called heuristic high-priority work a release blocker, so use actual Jira statuses and human review for that decision. Matching Forge logs at 17:38:12–13 UTC: diff 855c3014-1a65-474c-9d14-cf1a92cd6f94, summary fc233ead-4280-4b98-beb6-e199e1e7e561, health f42d7a1f-6467-4dbe-8ad7-bec6d8c07605, all success. No Jira writes, firmware changes or production deployment.

## Comparison integrity and factual PCB activity (gerberlens-clean-ui)
- Verified branch and existing working tree first. Checkpoint 026ea4e preserves the preceding verified Rovo/MCP changes; unrelated untracked files remain untouched.
- Root cause: imports overwrote the issue's active review records; comment visibility used a revision hash without the ordered comparison and general Jira relationships were merged into component-related work through text matching. Exact task keys existed, but general/inferred work bypassed them.
- Added a metadata-only ordered comparison registry keyed by board ID and baseline/candidate content hashes. Existing active record/cache remains a fast-access pointer; historical opening checks access and source hashes. New revision imports require explicit same-design confirmation and unrelated designs require an explicit new board. Registered revisions can be opened alone or compared in either direction. Previous Jira links, scoped tasks and comments remain on their original identity. Carrying forward an existing task explicitly records its prior association, without changing its Jira parent.
- Legacy comments lacking exact comparison identity and legacy contracts/evidence lacking verified board identity are preserved and separately labeled. The previously active comparison is lazily archived on the next mutation; comparisons overwritten before this registry cannot safely be reconstructed. Legacy exact task-key associations continue to work. New action outputs include historical comparison IDs and optionally guard the exact current board/pair; stale UI responses are ignored.
- General Jira relationships are informational and separate from comparison-linked work. No runtime keyword/reference-based association, automatic blocker classification, health score or release readiness assessment remains. Existing health/release action keys return factual board activity and recorded evidence. Pure legacy analysis helpers remain unused by runtime for historical regression reference. No scopes, app ID, parser or layout CSS changes.
- Verification: 44/44 Node tests passed, covering independent PD-7/PD-9 mock boards with overlapping refs, A/B reversal, adding C, explicit unrelated-board creation, same content on independent boards, migration without comparison history, stale write rejection, historical hash mismatch, reopening and carry-forward. Local built-browser smoke passed (including holding an old status response during a comparison switch, real local MotorCtrl sources where present, uploads, Confluence, Gerber, camera and CSP). Vite build and Forge lint passed. No live deployment or live data mutation in this phase. Live migration and Rovo/MCP action execution on a deployed version remain pending.

## Refresh, discussion and Jira task workflows
- Fixed inconsistent comment visibility: while viewing a candidate, a removed component comment could be saved on the baseline but filtered out of the visible list. The review now lists every comment for the exact comparison, with its actual revision; canvas pins remain revision-scoped. Confirmed persistence updates the local list immediately, even if the subsequent Jira refresh fails. Blank drafts are disabled, failed writes retain text, and a stable comment request ID deduplicates retries.
- Refresh preserves board mode/camera/selection/filters, coalesces repeated manual requests, reports loading, last successful time and retryable errors. General Jira work remains separate; parent and live issue statuses are reported from Jira.
- Added Note/Question/Issue discussion types, author and timestamp, open/total count, resolve/reopen and conversion of comments to Jira tasks. Jira task form supports editable title/description, project create-metadata priority options, assignable user lookup and explicit confirmation. PCB context is human-readable; ordered comparison identity is kept in Jira issue properties and Forge association records. Association write failure returns the created Jira key and retry reuses the reserved issue.
- Added classic read:jira-user scope for caller and assignable user retrieval. Forge lint reported 0 errors, 0 warnings, 1 major-version approval (scope change); no deployment or installation upgrade performed. Existing app ID and action keys retained.
- Local Node tests: 45 passed; Vite production build passed. Browser regression exercises failed comment retry, disabled draft, editable task, delayed refresh and comparison isolation. See TEST_REPORT.md for final verification.
- Final local browser smoke passed, including simulated comment failure and retry, disabled concurrent refresh and editable task creation.

## Viewer-first experience
- Verified the working branch was gerberlens-clean-ui and the tracked tree was clean before edits. Visible Jira panel, project tab, browser title and Rovo agent are now GerberLens; registered module keys, app ID, storage, parser and external action keys are retained.
- Viewer defaults to the selected PCB revision. The single canvas remains mounted beside Viewer, Changes, Components, Activity and Files. Compare opens the deterministic overlay; Components has searchable reference/value/footprint records and objective details; Activity preserves scoped comments, task creation/linking and statuses; Files manages history and sources inline. Panels collapse without hiding the viewer, and keyboard navigation uses arrow/Home/End keys with accessible focus.
- Source selection now has file metadata and geometry validation before confirmation. Upload preview uses the same KiCad/Gerber parser on local bytes; Jira and Confluence preview validates caller-visible attachments through a read-only resolver, and import revalidates. Single-file viewing is first-class; new single revisions can open alone or optionally compare against the current revision. Existing historical associations and previous upload API behavior remain valid.
- Verification: 46/46 Node tests passed (including preview without changing the active state and opening Rev C alone). Vite build passed. Local built-browser regression passed list and all five tabs in light/dark at 1400/850/600 px, no horizontal overflow, keyboard navigation, component selection retaining camera, collapse controls, comments/tasks, historical switches, fabrication and CSP. Reviewed final screenshots in gerberlens/evidence/viewer-first-validated-20261221. Narrow width is a simulated Rovo-sidebar content area; native Jira sidebar opening was not tested for this undeployed version.
- Forge lint: 0 errors, 0 warnings, 1 MAJOR_VERSION_RULE approval due to read:jira-user scope from the preceding phase, no new scope changes here. No deployment or upgrade, no live Jira writes.

## Phase 3 completion — development 5.0.0
- Removed production sample loading and packaged sample source files; clean installations start with an empty board list and Import PCB. Fixture imports are test-only, through the ordinary attachment parser/resolver. No existing development board or Jira record was deleted.
- Removed unused inferred health and release assessment functions and automatic department classification; retained factual scope-aware activity, exact comparisons, legacy data and installed action/module identifiers. Updated product, demo and integration documentation.
- 43/43 Node tests passed, Vite production build passed, local compiled browser smoke passed (including light/dark, narrow layouts, keyboard, single-board, historical comparison, comment/task and CSP checks). Forge lint: zero errors/warnings; major-version scope approval acknowledged. Inspected deployment bundle and found no sample files or sample-loader identifiers.
- Deployed development version 5.0.0 and successfully upgraded the Jira installation on one-atlas-gztm.atlassian.net (read:jira-user scope). Forge reported Runs on Atlassian eligibility.
- Live PD-7: verified GerberLens branding, Back, Viewer default, all five tabs, eight MotorCtrl changes including both U1 net changes, searchable components, and contextual Rovo launch under the GerberLens name. Posted a clearly labeled development note and converted it to PD-20; Jira displayed To Do after refresh, with the comment preserved. Standalone Rev B disabled Changes and had zero associated work/comments; reopening the original pair restored the review history. Existing PD-5, PD-7 and PD-9 remain accessible.
- Actual native Rovo chat invoked Get board summary and Get board activity. At the narrow 774 px live browser width, the native Jira overlay covered part of the board; local responsive checks passed. Final Rovo response, authenticated external MCP execution, new-site install and newly uploaded live files were not retested. Production deployment remains pending.

## Phase 4 — PCB viewer controls and fabrication inspection

### Inventory before implementation

| Area | Implemented | Partial | Missing |
| --- | --- | --- | --- |
| Navigation | Pointer pan, cursor-centered wheel zoom, Fit and zoom percentage | Fit doubled as reset | Bottom mirror, full view, coordinate readout, units, measurement and Escape |
| Layers | Basic visibility toggles | One toggle per broad category grouped some different layers together | Per-file visibility, isolate, show/hide all, manual classification and view preferences |
| Components | KiCad reference, value, footprint, position and pad/net details | Search skipped nets, highlight only marked the component | Rotation display, net highlight and extracted BOM export |
| Comparison | Baseline, candidate, overlay, deterministic changes, filters, Locate and Focus changes | Short revision labels, outline-only changes lacked a strong selection cue | Shared-scale synchronized side-by-side view |
| File handling | KiCad, RS-274X, fabrication ZIP limits | X2 classification favored filename suffixes, Excellon geometry had no plating or measurement reliability indication | Attribute-first classification, explicit ambiguous-layer handling and stronger coordinate checks |
| Export | — | — | Current-view PNG and BOM CSV |

### Implemented

- Top and mirrored bottom view share inverse source-coordinate transforms. Fit, Reset view, full view, relative zoom, coordinates, units, two-point distance and signed offsets all use the same camera math.
- Individual KiCad layers and fabrication files can be grouped, shown, hidden and isolated. Local preferences survive board navigation. Gerber X2 attributes have priority, and manual display corrections apply to the current fabrication source set.
- Search includes KiCad nets. Pin details highlight declared net geometry and pads. CSV exports extracted BOM rows. PNG reproduces the visible layers, camera and optional comment markers.
- Added synchronized side-by-side comparison alongside baseline, candidate and overlay. Clicking changes highlights without panning. Both full revision filenames are shown. PCB revision and Jira association records are reused.
- ZIP and geometry limits were strengthened. Excellon with explicit units but ambiguous integer format remains preview-only for measurement. Plated and non-plated files align in fixture tests using the same origin and normalized millimeters. Existing parser dependencies `gerber-parser` 4.2.7, `gerber-plotter` 4.2.8, and `fflate` 0.8.4 declare MIT licenses. No new dependencies or file extensions.

### Phase 4 verification

- 48/48 Node tests passed. Fixtures cover mixed millimeter/inch Gerber and plated/non-plated drill alignment, rotated KiCad components, invalid files, ZIP limits, and a known 3–4–5 measurement.
- The built application passed the browser suite for measured distances, synchronized comparison coordinates, fullscreen, PNG and CSV downloads, layer isolation and correction, net selection, existing Jira workflows and CSP.
- Vite production build and Forge lint passed. The development deployment uses the existing app identity and permissions.

## GerberLens agent and MCP simplification

- Audited the existing seven authenticated MCP tools. The four read tools provide board details, revision differences, activity and recorded test evidence. The three write tools retain their identifiers and require user confirmation. The contextual agent exposes the three PCB reads and helps draft follow-ups in chat.
- The board action supplies the registered board identity, exact ordered comparison, revision slot and optional component. The Forge bridge gates availability. Results use bounded pages, exact references and explicit associations.
- Fresh Jira issue status is returned once per explicitly linked issue with a read timestamp. Diff and document responses do not provide competing status fields. Verified baseline live PD-7: PD-18 and PD-20 are To Do; other explicitly linked tasks are Done or In Progress. The prior generated response was unavailable for reconstructing the precise mismatch.
- Authenticated baseline PD-7 and PD-9 showed separate board identities and reversed U1 net changes on pads 18 and 48, with no linked work on PD-9. PD-5 initially rejected the saved source check; slot-by-slot identity matching now avoids false mismatches from KVS key ordering while preserving byte checks.
- 50/50 tests, compiled browser smoke including the contextual bridge payload, and Vite build passed. Forge lint completed without issues.

## Performance and release-readiness pass

- Development 5.2.0 baseline authenticated Board Activity for PD-7 returned in 6,172, 2,748 and 2,783 ms end to end. Existing grouped Forge logs contained invocation IDs and completion times without handler durations. This pass adds duration-only structured logging for viewer resolvers and existing MCP actions.
- In `node tests/benchmark-viewer.mjs`, medians of five warm runs with 10 ms of simulated latency per Jira or Confluence REST call were 155.1 → 62.6 ms for the board list, 155.1 → 62.2 ms for a cold board open, 154.6 → 61.9 ms for an unchanged reopen, and 171.4 → 93.5 ms for Activity. These are fixture timings rather than Atlassian network measurements. Board list calls fell from 10 to 4 and board open calls from 13 to 4. Activity kept 11 reads and overlaps independent requests.
- The warm response fell from 15,342 to 1,418 bytes in the fixture. It omits geometry only after rechecking source access and confirming an exact cache key. The current Jira frame retains at most two parsed boards. No cache persists across browser reloads or installations. Cold decode/parse/diff ran at 12.8 ms before and 15.2 ms after in separate fixture runs, so no parser speedup is claimed.
- Initial entry JavaScript fell from about 282.4 kB to 255.0 kB. Larger parser chunks were already deferred. Board canvas, layer panel and import controls now load on demand. Updating a change filter leaves the canvas untouched when camera, geometry and overlays are unchanged.
- The built Edge browser suite passed the fixture workflows for one-file import, Gerber/drills, comparison and measurement, comments (post, resolve, reopen), Jira tasks (create, link, external status change and refresh), comparison history, reload, light/dark, and the contextual Rovo bridge. The Node suite passed 51 tests including denied Confluence access after a cached board open. Forge lint and production build passed.
- Forge deployed 5.3.0 from 7110535 to development. The existing Jira installation is up to date. Authenticated MCP returned the PD-7 statuses and separate PD-5 and PD-9 board evidence. PD-7 end-to-end samples were 4,699, 1,852 and 1,707 ms after deployment, with handler durations of 2,044, 1,282 and 1,146 ms. This is a three-call live spot check, not an SLA. Live Jira browser access was unavailable. Native Rovo rendering and conversation, live collaboration mutations and a fresh Atlassian installation remain unverified in this pass. Final production deployment and distribution require explicit approval.

## Navigation, registered Confluence boards and issue-panel refresh

- Traced generated task descriptions to Jira REST `self` URLs. New descriptions link to the board's Jira issue using the installation context or Jira server-info website metadata. Action responses use site-qualified website URLs, while in-app task navigation delegates the site-relative path to Forge router. Confluence source links resolve the installation's Confluence website only after checking current source access. Earlier Jira descriptions are preserved, and bounded discussion reads can report the broken link targets found in their link marks.
- Native Jira reads accept the Jira issue key or issue ID from the action payload context. Registered Confluence selections are used even if the Jira issue has no directly attached files; versioned downloads use the caller's permissions. Missing registrations return the Import PCB steps. Agent instructions call for a fresh lookup after import. Native Atlassian session state is controlled by Jira.
- The issue card rechecks registered-board state after a successful import event, modal close and focus. Context changes and overlapping requests cannot replace the current card with an earlier response. The card shows Open PCB viewer for a registered board.
- 54/54 unit/integration tests passed. The local built Edge browser suite passed both issue-panel and project-page Confluence import workflows, site navigation bridge calls, panel refresh and historical comparison isolation. Production build and Forge lint passed. Authenticated MCP on the previous 5.3.0 deployment confirmed PD-22 had a registered MotorCtrl comparison and two associated tasks (PD-23 and PD-24).
- Development 5.4.0 deployed from `4338a5f`. Forge reported Runs on Atlassian eligibility and the connected Jira/Confluence development installation was up to date. No production deployment or distribution change was made.
- Created development verification issue PD-25. Jira rejected the short Confluence redirect URL as a native attachment link, but accepted the canonical page URL. The issue panel discovered the linked page and its two MotorCtrl attachments. Imported the actual Rev A/B files, validated 66 → 68 components at 110 × 75 mm and eight changes, and repeated the same import from the project page. The board and ordered comparison IDs remained identical on the repeated import. The panel changed from Import PCB to Open PCB viewer and retained that state after closing, reopening and refreshing Jira.
- Live navigation opened PD-24 from the project-page Activity tab and PD-25 from the issue-panel viewer on the actual Jira domain. The Confluence source URL also opened the correct page. New Jira description links are covered by regression tests. Historical broken description links confirmed in bounded reads: PD-20 → PD-7, PD-21 → PD-9, and PD-23/PD-24 → PD-22. Existing descriptions were not edited. This was a scan of available comparison associations, not every issue on the site.
- Native contextual Rovo on PD-25 confirmed the selected comparison and C19 value change (100nF → 220nF). A fresh native issue-level session on PD-22 invoked board details, activity and diff actions, identified the registered MotorCtrl board, both To Do tasks and the two existing comments. It acknowledged the missing documented rationale. Jira displayed Needs input after returning evidence, confirming that the native session label is not a board-registration error. Forge logs showed successful action invocations.
- Authenticated MCP returned both U1 pin 18 and pin 48 changes (TIM1_CH1 → TIM1_CH2) for PD-25. The new comparison had zero comments and zero tasks, PD-22 retained two comments and two tasks, and PD-5 returned the distinct PowerCtrl revision and component data. Forge logs matched the MCP diff and activity invocation IDs. Live testing used the existing authorized account; denied-source access and out-of-order card responses were exercised in automated fixtures rather than changing production permissions.

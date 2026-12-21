# V2 test report

## Node tests

33 passed, zero failed or skipped. The suite includes pure parser, revision comparison, contract and policy tests and mocked Jira, Confluence and Forge integration tests. The release workflow exercises sample import, contract discovery, changed and unchanged interfaces, baseline verification, authenticated tool reads, idempotent pending evidence and denied access. A Confluence test checks version binding and revoked access. A malformed or unstructured instruction cannot define an engineering requirement.

## Browser and build

The production Vite build passed. The Playwright smoke check passed against the production assets with a local Forge bridge and mock Jira/Confluence. It exercises file upload, layered import, sample boards, PCB interactions, comments, task creation and the project viewer. The sample firmware check passed against the real Rev A source.

## Forge and live integrations

Forge lint reported zero warnings and errors. The new Graph scopes required a major version approval during the first development deployment. Forge accepted the deployment and upgraded the development installation on one-atlas-gztm.atlassian.net. This confirms packaging, installation and permission-change acceptance. Live Jira/Confluence requirement evaluation, Graph memberships, Rovo Chat and an external MCP client have not been independently exercised in this session. The workflow fixture uses real sample board bytes and simulated Atlassian responses.

## Remaining acceptance work

Exercise a subsequent hardware revision and duplicate import under live storage, restricted source access with two tenant users, and the IDE submit/review sequence on the development installation. Verify graph results with a signed-in user who belongs to a visible team. The app does not automatically infer approvals from a Done issue or reopen that issue.

A third-revision integration test also verifies immutable duplicate import metadata and the B-to-C parent relationship. Ran the firmware check against Rev B twice: the original PA2 configuration failed and a temporary PA5 configuration passed.
## Issue panel and fabrication repair checks

35 Node tests passed. The new migration regression exercises repeat registration, retained legacy comments and explicit board/revision/artwork binding. Production-bundle browser testing passed with a simulated Forge bridge, including unassigned fabrication, explicit attachment association and absence of the KiCad sidebar in fabrication mode. The live PD-9 URL redirected to Atlassian login. Authenticated screenshots, Rovo responses, Teamwork Graph and IDE client results remain pending.

## Signed-in development verification · 4.4.0
PD-9 previously inferred MotorCtrl from a shared Confluence page while its modal had no imported review. Removed that implicit association and validated requested modal targets through direct Jira relationships. The page titled PowerCtrl Hardware Release lists MotorCtrl A/B files. Loaded the bundled PowerCtrl sample explicitly on PD-9. Measured a 121 px issue card and 601 px modal, confirmed J1 moved 2.5 mm, Rev B Gerber renders without the semantic sidebar, and Rev A correctly has no fabrication. The live Coordinator returned four matching changes and insufficient evidence. Its enclosure-risk wording remains stronger than the available verification. Browser captures are under gerberlens/evidence. External MCP and Graph remain unverified.

## Focused hardware review redesign
Local verification: 36 Node tests passed, including grouped departmental task idempotency and stale comparison rejection. Production Vite build passed. Forge lint returned No issues found after running with the existing authenticated CLI. The browser smoke test passed against the production bundle using a local mock Forge bridge. Captures of the list and populated workspace are in evidence/redesign-local-list.png and evidence/redesign-local-workspace.png. No deployment or live Jira mutation was performed.

## Workspace polish and storage-read regression
- Baseline: 36 tests passed at checkpoint 2ae4feb. Final: 38 passed, zero failed or skipped. Added metadata-only refresh and compact-list tests.
- MotorCtrl local file comparison: 66 to 68 components, eight changes (four procurement, two mechanical, two firmware). PowerCtrl: four changes across three departments.
- Vite build and Forge lint passed. Playwright production bundle with local mock Forge bridge passed; responsive widths 1400, 1100, 850 and 600, then return to 1100; checked no horizontal overflow, filter/fit/resize trigger zero invocations, departmental task button disappears after three groups are created, and existing import/comment paths work. Simulated light/dark host state; screenshots in evidence/polish-workspace-*.png. No live integration testing.
- Storage estimate uses UTF-8 JSON lengths of fixture KVS direct get records, excludes query results, network overhead and billing metering. Old one live invocation (two review reads) plus one pins invocation (one artwork read): 26,189 bytes. New equivalent pair uses two metadata reads: 1,802 bytes (93.1% lower). No heavy records read. Removed both five-second and thirty-second polling loops; status and comments refresh on explicit refresh, workspace open and relevant successful mutations. Compact list reads project metadata and accessible Jira review records; avoids old project-wide health and pin aggregation.
- Existing older reviews may have narrower stored flags until reimported. Issue picker searches Jira on demand, max 25 returned per request. Actual billing savings and installed Jira iframe theme/resize behavior remain unverified.

## Clean product branch
Checkpoint e27263e on main; separate branch gerberlens-clean-ui. Baseline 38 Node tests; final 39 passed. Added native issue link regression (duplicate link, exact revision evidence, stale comparison rejection). Local production browser smoke passed actual PowerCtrl (4) and MotorCtrl (8) file imports, category and search, camera selection stability, explicit locate, Jira create/link, comments, Confluence, fabrication, responsive widths, simulated dark mode, CSP and no resolver calls during local controls. Lint no issues; Vite build passed. Local screenshots in evidence/clean-*.png. This is mocked Atlassian backend verification. The existing A/B selection model remains; no historical revision browser or automatic approval. Deployment status recorded separately.

## Clean branch genuine development inspection
Forge development deployment 4.8.0 succeeded from 782e8f9, Runs on Atlassian eligible. One signed-in project visit confirmed the existing PD-5, PD-7 and PD-9 records, actual MotorCtrl eight-change comparison, and live docked Rovo coexistence. Captures: evidence/clean-live-motorctrl.jpg, evidence/clean-live-rovo-docked.jpg. No live writes or Rovo prompts were submitted. Docking Rovo revealed the narrow layout prioritized the board; follow-up adjustment prioritizes findings, moves selected evidence inline and overlays sticky board evidence at desktop widths. Local final screenshots clean-workspace-1100.png, clean-dark.png, clean-workspace-600.png and clean-context.png inspected. Browser smoke passed again. Actual Jira link/create and external MCP execution remain unverified.

Final development deployment 4.9.0 (source commit 80e7722) succeeded with clean Forge lint and Runs on Atlassian eligibility. Final read-only Jira visit opened the existing MotorCtrl PD-7 comparison and observed eight changes with Rovo open. Captures: clean-final-live-light.jpg and clean-final-live-rovo.jpg (narrow host viewport); the earlier clean-live-rovo-docked.jpg shows the desktop sidebar. Final local light/dark and selected-finding screenshots were inspected before 4.9.0 deployment. No live Jira writes, live agent response or MCP invocation tested in this pass.

## Focused Rovo/MCP verification

- 40/40 Node tests passed, including comparison identity, component evidence, stale guards and no task creation during read-only action invocation. Forge fixture tests mock Jira/Forge transport.
- Local real MotorCtrl revisions exercised through the same handlers with mocked transport. Both U1 pad 18 and 48 changed from TIM1_CH1 to TIM1_CH2. The illustrative firmware mapping check marked both for investigation with no edits.
- Vite production build succeeded; Forge lint reported no issues. External OAuth client is not configured in the available Codex client; live external discovery and execution have not been verified.
- Live development 4.10.0: PD-7 MotorCtrl opened with eight changes. Selected pin 18 and Ask Rovo launched the registered Coordinator with the actual board/revision identity. Response gave both pin deltas and real Jira/Confluence links. The first answer did not establish an intentional design rationale and overstated open work as blocking. Successful live action logs: summary b0953a39-cffe-4f46-a593-634786fbe153, diff 4021e7d5-d6e4-457f-aea5-a0c4eec83ba8, health d29be2c2-ba40-4efe-a61c-6c844d6518d9. No production deployment or live writes.
- Expanded mocked integration assertions for opt-in Jira comments and selected Confluence page content. All 40 tests passed. This path uses the existing permission client and REST scopes, and does not persist retrieved text.
- Development 4.11.0 deployed after clean Forge lint. App-specific MCP endpoint received a single unauthenticated initialize request and responded 401, presenting an OAuth challenge. Authenticated external tool discovery and execution require a user-authorized compatible client and enabled tools.
- Final 4.11.0 verified via Rovo Debug response: precise revision hashes supplied to diff; health used includeContext=true and componentRef=U1. Actual response retrieved PD-7, PD-13, PD-18 descriptions with zero visible comments and Confluence page 2556167 v2 with no substantive text. Both exact U1 changes appeared. Logs matched response invocation IDs for diff 855c3014-1a65-474c-9d14-cf1a92cd6f94, summary fc233ead-4280-4b98-beb6-e199e1e7e561, health f42d7a1f-6467-4dbe-8ad7-bec6d8c07605 (success). The agent still treated the heuristic high-priority status as a release blocker, which is an interpretation that requires human review. No documented reason or physical validation established.

## Comparison-integrity phase

- `npm test`: 44 passed, 0 failed. Fixture-backed integration covers PD-7/PD-9 isolation, reversed pairs, Rev C, new board, equal-hash independent boards, legacy records, exact historical source verification, stale write and explicit carry-forward. Jira and Forge transport is mocked; parser consumes actual KiCad fixture bytes.
- `npm run build`: clean Vite production build.
- `tests/browser_smoke.py`: passed against the built bundle with mocked Jira/Forge storage, including deliberate delayed live response across a revision switch, historical reopen, local MotorCtrl files, explicit associated tasks and comments, Confluence, Gerber, responsive viewport, stable camera and CSP checks. Test screenshots now use a temporary directory to preserve existing local evidence.
- `forge lint`: no issues found; CLI availability notice only.
- No live deployment, Jira changes, schema-destructive migration or external tool invocation performed. Legacy assessment and health helpers are retained solely as historical pure-code regression references; runtime responses provide factual activity and evidence.

## Refresh, comment and task workflow verification
- `npm test`: 45 passed, 0 failed, including failed comment write, duplicate retries, resolve/reopen, editable task content and fields, partial association failure recovery, and updated Jira status retrieval. Jira/Forge transport is mocked.
- `npm run build`: passed. `forge lint`: 0 errors, 0 warnings, 1 approval (`MAJOR_VERSION_RULE`, Jira user-read scope added). A development scope upgrade is required before live verification; no live deployment performed.
- Final local browser smoke passed, including blank-comment disabled state, simulated failed persistence retaining the draft, successful retry, editable task title, disabled concurrent refresh, and ordered comparison switch.

## Viewer-first UI verification
- 46/46 Node tests passed, including read-only source preview, standalone revision opening, previous identity, upload and Jira/Forge mocked integration regressions.
- Local compiled UI browser checks passed in light/dark at 1400, 850 and 600 px for the board list and all five workspace tabs. Verified keyboard tabs, accessible controls, predictable collapse, no horizontal overflow, zero selection-induced requests, stable camera, single-file and pair imports, selection validation, prior comment/task workflows and CSP. Final screenshots: `evidence/viewer-first-validated-20261221/` (local, untracked).
- Vite build passed. Forge lint reports 0 errors, 0 warnings, 1 major-version approval due to the previously added Jira user-read scope. Real hosted Jira/Rovo sidebar remains unverified; local narrowed content-width tests simulate the host layout. No live deployment in this phase.

## Phase 3 completion — development 5.0.0
- Removed production sample loading and packaged sample source files; clean installations start with an empty board list and Import PCB. Fixture imports are test-only, through the ordinary attachment parser/resolver. No existing development board or Jira record was deleted.
- Removed unused inferred health and release assessment functions and automatic department classification; retained factual scope-aware activity, exact comparisons, legacy data and installed action/module identifiers. Updated product, demo and integration documentation.
- 43/43 Node tests passed, Vite production build passed, local compiled browser smoke passed (including light/dark, narrow layouts, keyboard, single-board, historical comparison, comment/task and CSP checks). Forge lint: zero errors/warnings; major-version scope approval acknowledged. Inspected deployment bundle and found no sample files or sample-loader identifiers.
- Deployed development version 5.0.0 and successfully upgraded the Jira installation on one-atlas-gztm.atlassian.net (read:jira-user scope). Forge reported Runs on Atlassian eligibility.
- Live PD-7: verified GerberLens branding, Back, Viewer default, all five tabs, eight MotorCtrl changes including both U1 net changes, searchable components, and contextual Rovo launch under the GerberLens name. Posted a clearly labeled development note and converted it to PD-20; Jira displayed To Do after refresh, with the comment preserved. Standalone Rev B disabled Changes and had zero associated work/comments; reopening the original pair restored the review history. Existing PD-5, PD-7 and PD-9 remain accessible.
- Actual native Rovo chat invoked Get board summary and Get board activity. At the narrow 774 px live browser width, the native Jira overlay covered part of the board; local responsive checks passed. Final Rovo response, authenticated external MCP execution, new-site install and newly uploaded live files were not retested. Production deployment remains pending.

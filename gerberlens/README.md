# GerberLens — Hardware Reviews

GerberLens is a PCB viewer for inspecting KiCad and fabrication files, comparing revisions, and explicitly linking Jira work to hardware evidence. Open Hardware Reviews in the project, select an imported review, or choose New review and its home Jira issue. Import baseline and candidate files from Jira, Confluence or local files. Use sample boards to exercise the same parser and storage pipeline.

The change list opens beside the PCB. Search or filter objective changes, select a change to highlight its component in place, and use Locate to move the camera explicitly. Open contextual details to create or link Jira work. The backend preserves the exact comparison identity and component evidence. Existing explicitly associated tasks remain accessible on their original comparison. General Jira relationships appear separately, with actual Jira statuses.

Use the view selector for baseline, candidate, comparison or associated fabrication artwork. Layer controls and component details are expandable. The issue panel opens the same workspace in a modal. Rovo and MCP retain their existing action keys and retrieve factual board records and activity.

## Local verification

Run from the app directory with the existing dependencies:

```powershell
npm test
npm run build
uv run --no-project --with playwright python tests/browser_smoke.py
forge lint
```

After authorization, deploy to development with `forge deploy -e development --non-interactive`. The project module title changes to GerberLens Hardware Reviews. Existing installation scopes and app ID are preserved.

### Revisions and review history

Open **Manage revisions** to view saved comparisons or open one or two registered revisions. Each board has a persistent ID; each revision is addressed by the SHA-256 of its bytes within that board. Comparison identity includes the ordered baseline and candidate hashes. Import a new revision belonging to the existing design, or choose **Create new board (different design)** when importing another design. Imported files stay in Jira or versioned Confluence attachments. Reopening a comparison checks source access and exact content hashes.

Comments bind to the comparison and the actual revision containing their component. Jira tasks link to the exact comparison; use **Link existing** to explicitly carry a task forward while keeping its previous association. Legacy records without verified comparison identity are displayed as earlier or unspecified. Jira parent-child relationships remain intact. Older comparisons lost before the registry was added cannot be reconstructed with certainty; their preserved tasks and comments are never assigned by component-name matching.

Board activity reports actual Jira statuses. The viewer does not calculate release readiness or inferred blockers. Legacy evidence and action keys are retained for compatible reads and explicit submissions.

See [DEMO.md](DEMO.md), [skill.md](skill.md) and [TEST_REPORT.md](TEST_REPORT.md).

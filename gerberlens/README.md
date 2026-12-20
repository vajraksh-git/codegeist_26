# GerberLens — Hardware Reviews

GerberLens helps Jira users turn KiCad revision changes into departmental review work. Open Hardware Reviews in the project, select an imported review, or choose New review and its home Jira issue. Import baseline and candidate files from Jira, Confluence or local files. Use sample boards to exercise the same parser and storage pipeline.

The change list opens beside the PCB. Search or filter objective changes, select a change to highlight its component in place, and use Locate to move the camera explicitly. Open contextual details to create or link Jira work. The backend preserves the exact comparison identity and component evidence. Existing departmental work remains accessible through linked Jira work.

Use the view selector for baseline, candidate, comparison or associated fabrication artwork. Layer controls and component details are expandable. The issue panel opens the same workspace in a modal. Rovo and MCP retain their existing action keys; release assurance remains available internally.

## Local verification

Run from the app directory with the existing dependencies:

```powershell
npm test
npm run build
uv run --no-project --with playwright python tests/browser_smoke.py
forge lint
```

After authorization, deploy to development with `forge deploy -e development --non-interactive`. The project module title changes to GerberLens Hardware Reviews. Existing installation scopes and app ID are preserved.

Legacy reviews may require registration before creating revision-scoped tasks. Historic task and verification records remain stored. Explicitly confirm suspicious KiCad pairs using the import checkbox. Fabrication associations do not establish design identity.

See [DEMO.md](DEMO.md), [skill.md](skill.md) and [TEST_REPORT.md](TEST_REPORT.md).

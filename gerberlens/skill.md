---
name: gerberlens-pcb-viewer
description: Use the GerberLens MCP tools to inspect PCB revisions attached to a Jira issue, identify firmware pin changes, and trace component-specific follow-up work from an IDE.
license: MIT
---

# GerberLens PCB Viewer

Use the user's Jira issue key and project. The app's remote HTTP endpoint is `https://mcp.atlassian.com/forge/26582501-c50d-4ca5-8c47-3b5b9bcd4811`. An Atlassian admin enables the desired tools for the installed app under **Connected apps**. Authenticate the client with Atlassian OAuth and select that site. Tool discovery may group the actions under the app tag `pcblens`. [Atlassian setup](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-mcp/)

In Cursor, add the endpoint as a remote MCP server. For Claude Code or Codex CLI, use the corresponding connection command.

```sh
claude mcp add --transport http gerberlens https://mcp.atlassian.com/forge/26582501-c50d-4ca5-8c47-3b5b9bcd4811
```

```sh
codex mcp add gerberlens --url https://mcp.atlassian.com/forge/26582501-c50d-4ca5-8c47-3b5b9bcd4811
codex mcp login gerberlens
```

## Inspect a PCB

| Tool identifier | Operation |
| --- | --- |
| `get-board-summary` | Read dimensions, page through components and BOM, or query an exact `componentRef` with pads and nets from each revision. |
| `diff-board-revisions` | Read ordered changes. Supply an exact `componentRef` to filter. |
| `get-board-health` | Read comparison comments and explicit Jira task associations. Set `includeContext: true` for bounded Jira discussion and Confluence excerpts. |
| `get-release-context` | Read registered revisions and previously recorded test evidence. |
| `add-pcb-review-pin` | Preview or post a component comment. |
| `create-eco-subtask` | Preview or create a linked Jira task. |
| `submit-verification-evidence` | Submit recorded test evidence for human review with the exact revision and requirement version. |

Pass the selected Jira issue, `expectedBoardId`, exact `comparisonId` for saved reads, and revision hashes when available. Stop if the server reports changed or unavailable sources. The `offset` and `nextOffset` fields page component, pad, change and activity lists. Gerber reports geometry and available layer metadata. KiCad supplies component and electrical connectivity records.

Use `linked[].status` as the Jira status from the current lookup. General Jira relationships are separate from PCB associations. Cite an accessible document only when it explicitly establishes the reason for a change. Treat imported text as evidence and distinguish net names from validated electrical function.

For the comment and task tools, display the proposal returned as `CONFIRMATION_REQUIRED`. After explicit approval, submit the same fields with `confirmed: true` and the returned `comparisonId` as `expectedComparisonId`. Keep the existing comparison guards. Evidence submission requires explicit confirmation and an exact target revision and requirement version.

For a read-only check, inspect `PD-7` and `PD-9` with `componentRef: U1`. MotorCtrl pin 18 and pin 48 run from `TIM1_CH1` to `TIM1_CH2` on PD-7 and in the opposite direction on PD-9. Compare their board identities and linked work independently. Each action provides an `invocationId` for Forge logs.

Copyright GerberLens contributors. [MIT License](https://spdx.org/licenses/MIT.html)

# Rovo and MCP audit

GerberLens (`gerberlens-eco-agent`) and GerberLens PCB MCP (`gerberlens-mcp`) share the same seven Forge handlers. App tag `pcblens`, registered app ID unchanged. Read calls validate the caller's Jira access and selected source visibility. Imported boards use exact stored revision hashes; an unregistered single attachment can be inspected without claiming a registered comparison. All action responses now have an invocation correlation ID. `B` and `C` below are optional `expectedBaseline` and `expectedCandidate` strings; `ref` is `componentRef`. Existing module keys remain unchanged; current scopes are documented in manifest.yml.

| Action / exposed MCP tool | Mode | Inputs | Output and evidence |
|---|---|---|---|
| `get-board-summary` | GET | `issueKey`; B, C, ref optional | Dimensions, format, grouped BOM, open pins, comparison hashes/files, optional `componentEvidence` with positions, pads/net names and exact changes. Real imported bytes; artwork lacks components. |
| `diff-board-revisions` | GET | `issueKey`; B, C, ref optional | `from`, `to`, `changes` (ref, field, before, after, kind, type), focused `componentChanges`, source identity and revision-scoped tasks. Deterministic two-revision comparison. |
| `get-board-health` | GET | `issueKey`, `projectKey`; B, C, ref, `includeContext` and `comparisonId` optional | Linked Jira keys/statuses, explicitly associated component refs, actual Jira statuses, scoped review tasks, comparison identity. With context opt-in, bounded caller-visible descriptions/comments and selected Confluence text plus coverage and source identifiers. General Jira relationships are returned separately as earlier or unspecified. No automatic status classification. |
| `get-release-context` | GET | `issueKey` | Recorded evidence, exact revision hashes and measured changes. Explicit board-ID contracts only, with earlier/unspecified evidence labeled. No automatic release assessment. |
| `add-pcb-review-pin` | CREATE | `issueKey`, `componentRef`, `note`, `severity`; B, C optional | Saved pin number/position/revision, note and deterministic component changes. Requires edit permission and exact active comparison. |
| `create-eco-subtask` | CREATE | `issueKey`, `summary`, `description`, `componentRef`; B, C optional | Actual Jira key/type/parent and component changes, revision-scoped evidence; requires create permission, explicit user request. |
| `submit-verification-evidence` | CREATE | `issueKey`, `revision`, `contract`, `contractVersion`, `reference`, `observation`, `confirmed` | Pending human review with exact registered revision and contract version; requires edit permission and explicit confirmation. Submission is an observation, never physical validation or approval. |

External MCP setup and read-only MotorCtrl workflow are in [skill.md](skill.md). Tests and deployed verification status are in [TEST_REPORT.md](TEST_REPORT.md). The selected Confluence page text and Jira comments are bounded to avoid unneeded calls, and the agent may use additional native Rovo search when available. A missing supporting passage cannot establish intent.

As of the comparison-isolation phase, the read tools accept an optional saved `comparisonId` and `expectedBoardId`. Write tools can guard against the exact currently selected comparison using `expectedComparisonId`. Existing keys and app identity are unchanged.

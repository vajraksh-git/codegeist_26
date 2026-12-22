# Privacy Policy — GerberLens Studio

**Last updated:** December 22, 2026

GerberLens Studio is a student-developed Atlassian Forge hackathon application for viewing, comparing, and discussing KiCad PCB and Gerber fabrication files inside Jira and Confluence.

## 1. Personal Data Declaration

**Yes.** GerberLens Studio stores limited personal data in Atlassian Forge Key-Value Storage (`@forge/kvs`) for more than 24 hours, specifically Atlassian account IDs and Jira display names associated with comments, verification records, and optional personal board ownership/sharing records.

GerberLens Studio does **not** store email addresses in app storage.

## 2. Data Stored

### Persistent Forge KVS records (no automatic TTL)
- **Review comments (`pin:*`)**: Comment text, component reference and coordinates, resolution state, timestamp, Jira display name (`author`, fetched from `/rest/api/3/myself` with fallback `'Rovo'` or `'Jira reviewer'`), and Atlassian `accountId` (`authorId`).
- **Verification records (`verification:*`)**: Reviewer Atlassian `accountId` (`reviewer`), evidence reference, observation text, revision/contract identifiers, and timestamp.
- **Personal board records (`personal:board:*`, `personal:grant:*`, `personal:access:*`, `personal:data:*`)**: Owner Atlassian `accountId` (`owner`), shared recipient Atlassian `accountId` (`accountId`, plus SHA-256-hashed keys), and board file metadata/compressed content.
- **Board & comparison metadata (`review:*`, `artwork:*`, `project:*`, `board-home:*`, `revision:*`, `comparison:*`, `followup:*`, `review-work:*`, `review-group:*`)**: Uploaded/linked file names, component references, comparison identifiers, gzipped board/source packs (within KVS limits), Confluence page/attachment IDs, and linked Jira issue keys.

### Short-lived Forge KVS records (auto-expired)
- **Staged upload chunks (`upload:*`)**: Deleted after attachment upload to Jira; **20-minute TTL**. Key includes a SHA-256 hash of `[accountId, issueId, name, fileHash]`.
- **Upload/import locks (`upload-finish:*`, import lock)**: **1- to 2-minute TTL**, deleted upon completion.

### Client-side browser storage
- **`localStorage` (`gerberlens.viewerPrefs.v1`)**: Non-personal display preferences only (layer visibility, board orientation, units, comment marker toggle, layer type overrides).

## 3. Permissions Used

Requested Forge scopes in `gerberlens/manifest.yml`:
- `read:jira-user` (user display name and issue/assignee context)
- `read:jira-work` and `write:jira-work` (reading issues/attachments, creating subtasks/links, updating issue associations)
- `read:page:confluence`, `read:attachment:confluence`, and `read:content-details:confluence` (reading linked Confluence pages and PCB attachments)
- `storage:app` (Atlassian-hosted Forge KVS)

## 4. Rovo & MCP Processing

- The Rovo agent (`gerberlens-eco-agent`) and MCP server (`gerberlens-mcp`) expose board details, revision diffs, comments, verification evidence, and Jira statuses to Atlassian Rovo and authorized MCP clients that invoke those actions.
- All tool calls run within Atlassian Forge under the caller's Jira/Confluence permissions.

## 5. External Data Transfers

**None.** GerberLens Studio declares no external egress (`permissions.external`) and makes no outbound `fetch()` calls to third-party servers. All app storage and API traffic stay within Atlassian's Forge platform and your Atlassian site (Runs on Atlassian eligible).

## 6. Retention & Deletion

- **Persistent KVS records** (`pin:*`, `verification:*`, `personal:*`, board/comparison metadata) have **no automatic TTL** and no built-in self-service deletion UI.
- **Sharing grants** (`personal:grant:*`, `personal:access:*`) are deleted when revoked via `personal-share` (`revoke: true`).
- **`clear-review`** only clears the active selection when permitted; it does not delete comments or historical records.
- **Jira & Confluence content** (attachments, created subtasks, links, descriptions containing comment text) is governed by your Atlassian site's retention and deletion controls.
- **Uninstalling the app** removes app access; residual Forge KVS data follows Atlassian's standard Forge app-storage lifecycle.

## 7. Support & Privacy Requests

To report an issue or ask about data handled by GerberLens Studio, open a GitHub issue at:
https://github.com/vajraksh-git/codegeist_26/issues

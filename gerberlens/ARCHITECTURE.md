# GerberLens architecture

The Forge resolver resolves caller-visible Jira and versioned Confluence attachments. A shared deterministic parser reads KiCad boards, Gerber layers and ZIP archives. React Custom UI renders the board on an HTML canvas. Import previews parse bytes without changing the active board. Imported source files remain in Jira or Confluence.

Each board has a persistent identity and each revision a SHA-256 content hash. A comparison includes the ordered revision pair. Installation-scoped KVS retains immutable metadata, historical comparison source references and explicitly scoped comment/task associations. Large source records are rebuilt from permission-checked attachments when necessary. History depends on the availability of the original source bytes. Legacy records without verified comparison identity remain separately labeled.

The Jira and Rovo/MCP surfaces share permission-checked handlers. Activity reports actual work-item statuses from Jira. Explicit task creation uses Jira's supported types and metadata, and an idempotent operation property supports recovery. Discussion resolution is independent of Jira workflow. Legacy evidence actions preserve recorded facts. No automatic assessment or department-based task creation is exposed.

The app has no external runtime servers or LLM keys. Test fixtures and local screenshots are excluded from the Forge bundle. Installation identity, module keys and persistent records are retained across upgrades.

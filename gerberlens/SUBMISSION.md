# GerberLens submission pack

## Marketplace listing draft

**App name** GerberLens

**Tagline** Inspect and compare PCBs directly in Jira.

**Summary** Open KiCad or Gerber files from Jira attachments, Confluence or local uploads. Inspect the geometry and component records, compare selected revisions, and attach discussions and actual Jira work to the exact board context.

- Viewer-first PCB inspection with native layer controls and component search.
- Deterministic comparison of values, footprints, pad connections, positions and outlines.
- Explicitly associated discussions and Jira tasks, with contextual Rovo and MCP access.

Original sources remain in Jira or Confluence. Forge hosts the application and installation-scoped metadata. The application has no external runtime servers or LLM keys. Caller permissions and source visibility are checked before retrieval. Administrators control external MCP access. Marketplace eligibility and listing publication must be verified separately.

## Devpost draft

**Inspiration** PCB designers often share screenshots with people working in Jira. Those screenshots omit component, revision and net context, making it difficult to investigate a change or connect it to a specific task.

**What it does** GerberLens opens one PCB directly or compares two selected revisions. The viewer shows actual geometry and searchable components. Differences come from the parsed files. Teams can discuss a component and explicitly create or link Jira work scoped to the ordered comparison. Users can retrieve the same factual board context in Rovo or through compatible MCP clients.

**How we built it** A shared JavaScript KiCad parser interprets PCB geometry and nets. Gerber and Excellon parsers produce canvas commands for fabrication layers. Forge resolves Jira and Confluence source attachments and retains immutable revision hashes and comparison metadata in KVS. React Custom UI presents the interactive workspace. Existing Forge Rovo and MCP action keys invoke the shared deterministic handlers.

**Challenges** Source bytes and revisions must remain tied to the correct board. Attachment size limits required bounded chunked uploads, and historical comparisons require source visibility and byte verification. The browser and backend use the same parsers. Explicit Jira associations prevent unrelated work from appearing because of a shared component reference.

**Accomplishments** Single-board viewing, deterministic comparisons, searchable component inspection, scoped discussion, real linked Jira tasks, and historical comparisons are implemented. Test fixture files are local verification assets. A fresh installation starts empty.

**Main technology** Forge hosts Custom UI, resolver functions, attachment integrations and KVS. The GerberLens Rovo agent and hosted MCP module share existing deterministic tools. The skill describes read-only board and firmware-interface inspection, source identity and evidence limitations. Engineering facts come from parsed files and actual Jira/Confluence records.

## Four-minute demonstration

| Time | Action |
|---|---|
| 0:00–0:30 | Open the existing demo board. Show the Viewer and an actual selected component. |
| 0:30–1:00 | Open Files, show the source and saved revisions, then compare them. |
| 1:00–1:40 | Inspect a real change and show its exact before/after evidence. |
| 1:40–2:15 | Open Activity, post a discussion, and create or link Jira work with the component context. |
| 2:15–2:45 | Refresh actual Jira status and show that earlier comparison work remains separate. |
| 2:45–3:20 | Ask the GerberLens Rovo agent to explain the measured change and cite accessible project context. |
| 3:20–4:00 | If authorized external MCP execution is verified, use the same board and revision in an IDE to inspect exact changed nets. Otherwise show the actual available read-only tool results and state the external connection status. |

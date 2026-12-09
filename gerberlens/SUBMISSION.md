# GerberLens submission pack

## Atlassian Marketplace listing

**App name**  
GerberLens

**Tagline**  
Review PCB changes where your team signs off on them.

**Summary**  
Open a trusted Confluence hardware release directly in a Jira engineering change order, or review boards attached to the ticket. Inspect the hardware, see which components have open Jira work, and turn a specific board change into a follow-up with the evidence attached.

**Highlight 1 · Compare the releases on the spec page**  
Select two KiCad revisions from a linked or searched Confluence page. Firmware gets pin and net changes, procurement gets part and value changes, and mechanical engineers get connector movement and board outline changes. Click a diff entry to find the part on the board.

**Highlight 2 · Find open work on the physical board**  
Jira issues that mention component references appear on the canvas. Inspect a connector, drop a numbered review pin and create a real Jira follow-up. The Board Hub shows which imported ECOs still have blockers and open pins.

**Highlight 3 · Take the same evidence into your IDE**  
Ask the GerberLens PCB Agent in Rovo or an authorized external MCP client about the same board. Both use the same five Forge actions. The bundled agent skill explains how to trace a firmware question back to a component, revision and Jira issue.

**Data security summary**  
Original hardware files stay on the customer's Confluence spec page or Jira issue. Each Confluence import records the attachment versions and page link. Cached board reads recheck source visibility. Atlassian Forge hosts the app functions and installation-scoped storage. Browser rendering uses local assets. The app declares no external egress, remote backend or external LLM key. Site administrators control external MCP exposure. When a user connects an IDE client, the results of authorized tool calls are delivered to that client. Atlassian determines the Runs on Atlassian badge for each eligible Marketplace release.

**Publisher note**  
For Marketplace submission, Atlassian currently requires a paid listing for this multi-app compatibility model. Confirm pricing, licensing and the production badge with Marketplace before publishing. [Atlassian app compatibility](https://developer.atlassian.com/platform/forge/app-compatibility/)

## Devpost submission

### Inspiration

An electrical engineer can see a connector move in KiCad. The mechanical reviewer looking at a screenshot on the Jira ticket has to work out which connector it is, which revision the screenshot represents, and whether the enclosure still fits. Firmware and procurement face the same handoff for pin assignments and part substitutions. We built GerberLens to carry that evidence into the sign-off conversation.

### What it does

Open Import on a Jira ECO and choose a linked Confluence release, an existing Jira attachment or a new upload. GerberLens draws the selected board and links back to its release page. A second KiCad revision reveals changes by component and discipline. Jira issues mentioning those references appear on the physical board. A reviewer can pin a question on a component and turn it into linked Jira work. Fabrication teams can also inspect Gerber layers and drill hits. The project page gives reviewers a view across imported ECOs.

### How we built it

A shared JavaScript parser reads KiCad S-expressions, maps footprint-local coordinates onto the board, and resolves pad numbers and nets. The same import pipeline opens Jira files and versioned Confluence attachments. The Gerber pipeline stacks ZIP entries, individual fabrication layers and drill hits, and produces drawing commands from apertures, strokes, flashes and regions. React Custom UI renders the geometry on a 2D canvas. The backend compares the revisions deterministically and joins component references with visible Jira issues.

### Challenges

A large hardware file can exceed Forge's frontend invocation limit. We send up to four indexed chunks concurrently, verify the reassembled bytes, and then use Jira's attachment API. Larger files can enter through Jira’s native uploader. Another challenge was keeping the browser's Gerber parser and plotter callable after production bundling. Our release check runs the built app under a same-origin content security policy and verifies that a real layer produces canvas pixels.

### Accomplishments

The included PowerCtrl ECO gives the reviewers four independently inspectable changes. U1 pin 14 changes from PA2 to PA5, R14 changes from 10k to 4.7k, J1 moves 2.5 mm, and C12 is added. The sample link uploads the original files into Jira. Adding a fabrication layer later keeps both KiCad revisions in the review. Those files follow the same import and diff path as a judge's own board. Rovo and the IDE can retrieve the resulting evidence and create attributable follow-up work in the same issue context.

### Main Technology Explanation

Forge reads Confluence release pages through permission-checked APIs and feeds their selected attachment versions into the ECO. Atlassian Forge hosts the Jira issue panel, project page, resolver functions and KVS records. The `rovo:agent` module gives the GerberLens PCB Agent access to five deterministic actions for board summary, revision diff, board health, review pins and linked issue creation. The `rovo:mcp` module exposes those same actions through Atlassian's hosted MCP endpoint. The open-source `skill.md` tells an IDE agent how to discover the tools, interpret pin-level evidence, handle a single board or fabrication-only upload, and turn an explicitly requested follow-up into Jira work. Rovo supplies the conversational model. The board files supply the facts.

## Four-minute demo video

**Prepare before recording.** Open an ECO on the installed site. Link one open Jira Bug mentioning U1 to the board review issue. Attach the two PowerCtrl revisions and profile to a Confluence release page and link it to the ECO. Keep a separate copper layer ready in the drawer’s Upload tab. Connect the Rovo agent and an external MCP client to that site. Use the actual ECO and Bug keys throughout.

| Time | Screen and action | Narration | Judging emphasis |
| --- | --- | --- | --- |
| 0:00–0:20 | Start on the ECO. Show the engineer's question about the next board revision. | “Three people need to sign off. Firmware needs the pin assignment, purchasing needs the resistor value, and mechanical needs the connector position.” | Potential impact |
| 0:20–0:48 | Open Import → Confluence. Choose the linked release, select both revisions and its profile, then Load selection. Show the source page link. | “These are the releases on the spec page. The Jira review reads those attachment versions directly. The drawer also has a one-click sample.” | Technological implementation |
| 0:48–1:12 | Add the copper layer through Import → Upload. Select Gerber, toggle Edge Cuts, then switch to Rev B and inspect U1. | “The fabrication file gives us the profile. The KiCad board gives us component references, pads and nets.” | Design and implementation |
| 1:12–1:52 | Turn on Diff Overlay. Show the cyan J1 ghost, amber U1 and R14, and green C12. Open the diff list. | “J1 moved 2.5 millimetres. U1 pin 14 now uses PA5. Purchasing has two checks, a new resistor value and an added capacitor.” | Innovation and design |
| 1:52–2:20 | Turn to the health map. Open U1's linked Bug, then return to the ECO. | “The Bug mentions U1. The board shows its current Jira state at that component, and its issue key takes us to the actual work.” | Connected context and impact |
| 2:20–2:52 | Pin a clearance check to J1. Create the task and show its parent or link, displacement and returned Jira key. | “Mechanical can act on this exact connector. The follow-up carries the measured change with it.” | Technological implementation and impact |
| 2:52–3:16 | Open Board Hub. Select the ECO. Show open review pins and blockers. | “The release reviewer can find the board and the unfinished review from the project.” | Design and presentation |
| 3:16–3:39 | In Rovo, ask “Which firmware pin changed on this ECO?” Show the component, pad and both net names. | “The agent calls the revision diff. Its answer can be checked against the canvas.” | Best Agents — Rovo |
| 3:39–4:00 | In the IDE with the skill loaded, call the diff tool for the same ECO. End on U1, pin 14 and the actual Jira key. | “The firmware developer gets the same board evidence without leaving the code review. Everyone is signing off on the same revision.” | Best App with Atlassian MCP and presentation |

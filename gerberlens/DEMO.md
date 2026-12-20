# Running the release investigation

Use a dedicated development Jira project. The robotics scenario is fictional. The measurements come from the two PowerCtrl KiCad files.

1. Create a board review issue and use Import → Load sample Rev A & Rev B. The files become real attachments. Keep this issue key.
2. Open samples/robotics-contracts.json. For each of the four entries create a linked requirement in the demo project. Set its summary to the engineering check, and paste one complete JSON object into its description, replacing HW-1 with the board issue key. To repeat setup, reuse the same linked issues.
3. Open the project Release Command Center. Choose the board. The J1 connector moved from (9,24) to (11.5,24) mm and exceeds the fictional 0.5 mm tolerance. U1 pad 14 changed net from PA2 to PA5. H1 stays at (5,5) mm. The sample has no approved R14 sourcing record.
4. On J1 and H1 expand Record verification evidence. Select Baseline revision and confirm a **clearly labeled synthetic** test-report reference. Refresh. Compare J1’s stale record with H1’s unaffected interface. A Done status on either Jira issue does not clear the conflict.
5. Select Inspect board changes for the physical comparison. Ask the ECO Coordinator why the target is blocked. Compare its requirement keys and measurements to the release overview.
6. Run the mocked end-to-end workflow without creating any Jira content using: node --test tests/release-workflow.test.mjs

A release policy is optional. To explicitly declare a complete gate, put a JSON object with schema gerberlens.release-policy.v1, revision equal to the target SHA-256 and requirements equal to an array of required Jira keys in the board issue description. Use a dedicated board issue for this structured format. The gate checks coverage, evidence, outstanding changes and conflicts. A positive assessment still needs a human release decision.

### Confluence specification variant

In the development space, paste the J1 JSON object from the fixture into a Confluence code block. In the linked Jira requirement replace its description with the object below, substituting the actual board key and numeric page ID. The release overview reads the page as the caller and links the exact page version to the requirement. Losing page access prevents assessment.

    {"schema":"gerberlens.spec-link.v1","board":"HW-1","pageId":"71","ref":"J1","type":"placement"}

### Firmware exercise

Run `node samples/firmware/check.mjs samples/PowerCtrl_RevA.kicad_pcb samples/firmware/interface.json` from the app root. Repeat for Rev B to observe the mismatch. On a copy of the JSON, update the net using the parsed evidence, rerun against Rev B, then submit the artifact and result with the MCP workflow in skill.md. The test covers configuration-to-net agreement only.
## Manual isolation check

Open a KiCad candidate with previously imported unconfirmed artwork. Select Gerber. Verify the association prompt and absence of a semantic diff sidebar. Associate the proper artwork to Rev B, then switch to Rev A and open Gerber again. Only the registered target revision should display those layers. Verify the issue card opens its workspace in a large Jira modal.

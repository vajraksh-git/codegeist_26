"""Advanced viewer, sharing and collaboration browser regression."""
from pathlib import Path
import subprocess
import io
import zipfile
from playwright.sync_api import sync_playwright, expect
from browser_bridge import bridge

root=Path(__file__).resolve().parents[1]
host=subprocess.Popen(["node","tests/browser-fixture.mjs"],cwd=root,stdout=subprocess.PIPE,text=True)
try:
    url="http://127.0.0.1:"+host.stdout.readline().strip()
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel="msedge",headless=True)
        page=browser.new_page(viewport={"width":1200,"height":850})
        page.set_default_timeout(12000)
        errors=[]
        page.on("pageerror",lambda e:errors.append(str(e)))
        page.add_init_script(bridge)
        page.goto(url)
        page.locator('input[type=file]').set_input_files(root/"samples"/"PowerCtrl_RevB.kicad_pcb")
        page.get_by_role("button",name="Open PCB",exact=True).click()
        expect(page.get_by_role("tab",name="3D Viewer")).to_be_visible()
        page.get_by_role("tab",name="3D Viewer").click()
        canvas=page.get_by_label("Interactive 3D PCB")
        expect(canvas).to_be_visible()
        box=canvas.bounding_box()
        page.mouse.move(box["x"]+box["width"]/2,box["y"]+box["height"]/2)
        page.mouse.down()
        page.mouse.move(box["x"]+box["width"]/2+70,box["y"]+box["height"]/2+30,steps=5)
        page.mouse.up()
        expect(page.get_by_text("Physical stackup",exact=True)).to_be_visible()
        page.get_by_role("tab",name="BOM").click()
        expect(page.get_by_text("Assembly checklist",exact=True)).to_be_visible()
        page.locator(".assembly details").first.locator("summary").click()
        page.locator(".assembly-row input").first.check()
        expect(page.locator(".assembly-row input").first).to_be_checked()
        page.get_by_role("tab",name="Sources").click()
        schematic=b'(kicad_sch (version 20231120) (lib_symbols (symbol "Device:R" (symbol "R_0_1" (rectangle (start -1 2) (end 1 -2))))) (wire (pts (xy 10 10)(xy 10 20))) (symbol (lib_id "Device:R")(at 10 20 0)(unit 1)(property "Reference" "U1")(property "Value" "Fixture")))'
        page.get_by_label("Local design documents").set_input_files({"name":"main.kicad_sch","mimeType":"text/plain","buffer":schematic})
        expect(page.get_by_label("Schematic geometry")).to_be_visible()
        page.get_by_role("button",name="Select U1",exact=True).locator("circle").last.click()
        expect(page.locator(".context-details")).to_contain_text("U1")
        page.get_by_role("tab",name="Activity").click()
        page.get_by_role("textbox",name="Comment text").fill("Release fixture discussion")
        page.get_by_role("button",name="Post comment").click()
        expect(page.locator(".comment-body").get_by_text("Release fixture discussion")).to_be_visible()
        page.get_by_role("button",name="Create Jira task").click()
        dialog=page.get_by_role("dialog")
        expect(dialog).to_be_visible()
        dialog.get_by_role("button",name="Create Jira task",exact=True).click()
        expect(dialog.get_by_text("Jira task created")).to_be_visible()
        page.goto(url+"?hub")
        page.get_by_role("button",name="My boards").click()
        page.get_by_label("Personal PCB file").set_input_files(root/"samples"/"PowerCtrl_RevA.kicad_pcb")
        expect(page.get_by_text("Sharing",exact=True)).to_be_visible()
        page.get_by_text("Sharing",exact=True).click()
        page.get_by_label("Recipient account ID").fill("fixture-reader")
        page.get_by_label("Grant this account read access to the source file").check()
        page.get_by_role("button",name="Share board").click()
        expect(page.get_by_text("fixture-reader",exact=True)).to_be_visible()
        page.get_by_role("button",name="Revoke access").click()
        expect(page.get_by_text("fixture-reader",exact=True)).to_have_count(0)
        page.get_by_role("button",name="← My boards").click()
        data=io.BytesIO()
        with zipfile.ZipFile(data,"w") as archive:
            archive.writestr("job/matrix/matrix","LAYER {\nROW=1\nCONTEXT=BOARD\nTYPE=SIGNAL\nNAME=top\nPOLARITY=POSITIVE\n}\n")
            archive.writestr("job/steps/pcb/layers/top/features","UNITS=MM\n$0 r600\nL 0 0 10 10 0 P 0\nP 5 5 0 P 0 0\n")
        page.get_by_label("Personal PCB file").set_input_files({"name":"odb-preview.zip","mimeType":"application/zip","buffer":data.getvalue()})
        expect(page.get_by_text("odb-preview.zip",exact=True).first).to_be_visible()
        expect(page.locator("canvas")).to_be_visible()
        assert not errors,errors
        browser.close()
    print("Advanced browser regression passed")
finally:
    host.terminate()
    host.wait()

"""Focused 3D and contextual Rovo browser regression, using only local CAD assets."""
from pathlib import Path
import io
import subprocess
import zipfile
from playwright.sync_api import sync_playwright, expect
from browser_bridge import bridge

ROOT=Path(__file__).resolve().parents[1]
FIX=ROOT/"tests"/"fixtures"
host=subprocess.Popen(["node","tests/browser-fixture.mjs"],cwd=ROOT,stdout=subprocess.PIPE,text=True)

def archive(entries):
    result=io.BytesIO()
    with zipfile.ZipFile(result,"w",compression=zipfile.ZIP_DEFLATED) as z:
        for name,path in entries:
            z.writestr(name,path.read_bytes())
    return result.getvalue()

def ready(page,models,drills):
    canvas=page.get_by_label("Interactive 3D PCB")
    expect(canvas).to_have_attribute("data-ready","true",timeout=20000)
    expect(canvas).to_have_attribute("data-models",str(models))
    expect(canvas).to_have_attribute("data-drills",str(drills))
    return canvas

try:
    url="http://127.0.0.1:"+host.stdout.readline().strip()
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel="msedge",headless=True,args=["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"])
        page=browser.new_page(viewport={"width":1200,"height":850})
        page.set_default_timeout(15000)
        errors=[]
        page.on("pageerror",lambda error:errors.append(str(error)))
        page.add_init_script(bridge.replace("window.rovoLaunch=args;return true;","window.rovoLaunch=args;window.rovoLaunchCount=(window.rovoLaunchCount||0)+1;await new Promise(r=>setTimeout(r,250));return true;"))
        page.goto(url)
        page.locator("input[type=file]").set_input_files(FIX/"3d"/"fixture.kicad_pcb")
        page.get_by_role("button",name="Open PCB",exact=True).click()
        page.get_by_role("tab",name="3D Viewer").click()
        canvas=ready(page,0,2)
        expect(page.get_by_text("Bare PCB",exact=False)).to_be_visible()
        expect(page.get_by_role("button",name="Summarize discussion")).to_have_count(0)
        expect(page.get_by_role("button",name="Explain component")).to_have_count(0)
        ask=page.get_by_role("button",name="Ask about this board")
        expect(page.locator(".inspection-toolbar").get_by_role("button",name="Ask about this board")).to_be_visible()
        ask.evaluate("(button)=>{button.click();button.click()}")
        page.wait_for_function("window.rovoLaunchCount===1")
        assert "comparisonId" in page.evaluate("window.rovoLaunch.prompt")
        assert "expectedBoardId" in page.evaluate("window.rovoLaunch.prompt")
        assert '{"issueKey"' not in page.evaluate("window.rovoLaunch.prompt")
        page.get_by_role("button",name="Top",exact=True).click()
        box=canvas.bounding_box()
        z_values=[]
        for i in range(10):
            page.mouse.move(box["x"]+box["width"]*.5,box["y"]+box["height"]*.2)
            page.mouse.down()
            page.mouse.move(box["x"]+box["width"]*.5,box["y"]+box["height"]*.72,steps=8)
            page.mouse.up()
            page.wait_for_timeout(50)
            z_values.append(float(canvas.get_attribute("data-camera-position").split(",")[2]))
        assert min(z_values)<0<max(z_values),z_values
        page.get_by_role("button",name="Fit",exact=True).click()
        before_width=canvas.bounding_box()["width"]
        page.get_by_role("button",name="Hide panel").click()
        page.wait_for_timeout(100)
        assert canvas.bounding_box()["width"]>before_width+100
        page.set_viewport_size({"width":850,"height":760})
        page.wait_for_timeout(150)
        assert canvas.bounding_box()["height"]>180
        page.get_by_role("button",name="3D fullscreen").click()
        expect(page.get_by_role("button",name="Exit 3D fullscreen")).to_be_visible()
        page.get_by_role("button",name="Exit 3D fullscreen").click()
        page.set_viewport_size({"width":1200,"height":850})
        page.get_by_role("button",name="Show panel").click()
        page.get_by_role("tab",name="BOM").click()
        page.locator(".component-table").get_by_role("button",name="U1",exact=True).click()
        page.get_by_role("tab",name="3D Viewer").click()
        expect(page.get_by_label("Interactive 3D PCB")).to_have_attribute("data-selected-ref","U1")
        expect(page.get_by_role("button",name="Explain component")).to_be_visible()
        page.get_by_role("button",name="Explain component").click()
        page.wait_for_function("window.rovoLaunchCount===2")
        assert "U1" in page.evaluate("window.rovoLaunch.prompt")
        assert not page.evaluate("window.violations"),page.evaluate("window.violations")

        page.goto(url+"?modal&issue=HW-22")
        package=archive([("project/fixture.kicad_pcb",FIX/"3d"/"fixture.kicad_pcb"),("project/models/top.wrl",FIX/"3d"/"top.wrl"),("project/models/bottom.stl",FIX/"3d"/"bottom.stl")])
        page.locator("input[type=file]").set_input_files({"name":"model-package.zip","mimeType":"application/zip","buffer":package})
        page.get_by_role("button",name="Open PCB",exact=True).click()
        page.get_by_role("tab",name="3D Viewer").click()
        canvas=ready(page,2,2)
        page.get_by_role("button",name="Top",exact=True).click()
        box=canvas.bounding_box()
        page.mouse.click(box["x"]+box["width"]/2,box["y"]+box["height"]/2)
        try:
            expect(canvas).to_have_attribute("data-selected-ref","U1")
        except AssertionError:
            print("3D pick:",canvas.get_attribute("data-last-hit"),canvas.get_attribute("data-camera-position"))
            raise
        page.get_by_role("tab",name="BOM").click()
        expect(page.locator(".component-table .selected-row")).to_contain_text("U1")
        page.get_by_role("tab",name="3D Viewer").click()
        expect(page.get_by_label("Interactive 3D PCB")).to_have_attribute("data-selected-ref","U1")
        expect(page.get_by_text("2/4 components with local models",exact=False)).to_be_visible()
        page.get_by_role("button",name="Bottom",exact=True).click()
        assert float(page.get_by_label("Interactive 3D PCB").get_attribute("data-camera-position").split(",")[2])<0
        assert not page.evaluate("window.violations"),page.evaluate("window.violations")

        # A standalone Gerber/drill package uses the same CAD viewer through My boards.
        page.goto(url+"?hub")
        page.get_by_role("button",name="My boards").click()
        names=["profile.gko","top.gbr","bottom.gbr","mask.gbr","board-PTH.drl","board-NPTH.drl"]
        data=archive([(name,FIX/"fabrication"/name) for name in names])
        page.get_by_label("Personal PCB file").set_input_files({"name":"fabrication.zip","mimeType":"application/zip","buffer":data})
        page.get_by_role("button",name="3D Viewer",exact=True).click()
        ready(page,0,3)
        expect(page.locator(".cad-status > span").filter(has_text="Thickness unknown")).to_be_visible()
        assert not page.evaluate("window.violations"),page.evaluate("window.violations")
        assert not errors,errors
        browser.close()
        print("3D and Rovo polish regression passed")
finally:
    host.terminate()
    host.wait()

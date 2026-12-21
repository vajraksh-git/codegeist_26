"""Run from the Forge app root after the Vite build. Optional argument: a large native attachment."""

from pathlib import Path
import sys
import subprocess
import tempfile
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1]
files = root / "samples"
evidence = tempfile.TemporaryDirectory(prefix="gerberlens-browser-")
native = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else None
host = subprocess.Popen(
    ["node", "tests/browser-fixture.mjs", *([str(native)] if native else [])],
    cwd=root,
    stdout=subprocess.PIPE,
    text=True,
)
bridge = """
window.invocations=[];window.__bridge={callBridge:async(op,args)=>{
  if(op==="invoke")window.invocations.push(args.functionKey);
  const hub=location.search.includes('hub');
  if(op==='getContext') return {extension:{project:{key:'HW',id:'100'},...(hub?{}:{issue:{key:'HW-1'},modal:{workspace:true}})}};
  if(op==='invoke') {
    if(args.functionKey==='pin'&&window.failNextComment){window.failNextComment=false;return {error:'Fixture comment persistence failed'};}
    const result=await (await fetch('/invoke',{method:'POST',body:JSON.stringify({...args,hub})})).json();
    if(args.functionKey==='live' && window.delayNextLive){window.delayNextLive=false; await new Promise(resolve=>window.releaseLive=resolve);}
    return result;
  }
}};
window.violations=[];
document.addEventListener('securitypolicyviolation',e=>window.violations.push([e.violatedDirective,e.blockedURI,e.sourceFile,e.lineNumber,e.columnNumber,e.sample]));
"""
try:
    url = "http://127.0.0.1:" + host.stdout.readline().strip()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge", headless=True)
        page = browser.new_page(viewport={"width": 1100, "height": 820})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.add_init_script(bridge)
        page.goto(url)
        button = lambda title: page.get_by_role("button", name=title, exact=True)
        tab = lambda name: page.get_by_role("tab", name=name, exact=True)
        button("Manage revisions").click()
        tab("Upload").click()
        picker = page.get_by_label("Upload PCB files")
        picker.set_input_files({"name":"oversize.gbr","mimeType":"application/octet-stream","buffer":b"x"*3500001})
        expect(page.get_by_role("alert")).to_contain_text("Choose attachments")
        picker.set_input_files([files/"PowerCtrl_RevA.kicad_pcb",files/"PowerCtrl_RevB.kicad_pcb",files/"PowerCtrl_Profile.gko"])
        expect(page.get_by_role("heading",name="PowerCtrl",exact=True)).to_be_visible(timeout=15000)
        expect(page.locator(".finding-row")).to_have_count(4)
        canvas=page.locator("canvas")
        expect(canvas).to_be_visible()
        page.wait_for_function("()=>document.querySelector('canvas').width>200")
        before=page.evaluate("window.invocations.length")
        camera=canvas.get_attribute("data-camera")
        page.get_by_label("Change category").select_option("Connection changed")
        expect(page.locator(".finding-row")).to_have_count(1)
        page.locator(".finding-row").first.click()
        expect(page.locator(".context-details")).to_contain_text("PA5")
        assert canvas.get_attribute("data-camera")==camera
        page.get_by_label("Change category").select_option("All changes")
        page.get_by_label("Search changes").fill("J1")
        expect(page.locator(".finding-row")).to_have_count(1)
        page.locator(".finding-row").first.click()
        assert canvas.get_attribute("data-camera")==camera
        page.get_by_label("Search changes").fill("")
        page.get_by_label("Focus changes").check()
        button("Zoom in").click()
        moved=canvas.get_attribute("data-camera")
        page.locator(".finding-row").filter(has_text="U1").first.click()
        assert canvas.get_attribute("data-camera")==moved
        button("Locate").click()
        button("Fit").click()
        assert page.evaluate("window.invocations.length")==before
        page.get_by_text("Comments (0 open / 0 total)",exact=True).click()
        expect(button("Post comment")).to_be_disabled()
        page.get_by_label("Comment text").fill("Inspect net assignment")
        expect(button("Post comment")).to_be_enabled()
        page.evaluate("window.failNextComment=true")
        button("Post comment").click()
        expect(page.get_by_role("alert")).to_contain_text("Fixture comment persistence failed")
        expect(page.get_by_label("Comment text")).to_have_value("Inspect net assignment")
        button("Post comment").click()
        expect(page.get_by_text("Inspect net assignment",exact=True).first).to_be_visible()
        button("Create or link Jira work").click()
        button("Create issue").click()
        page.get_by_label("Task title").fill("Editable fixture task")
        button("Create Jira issue").click()
        expect(page.get_by_text("Jira work linked",exact=False)).to_be_visible()
        page.locator(".finding-row").filter(has_text="J1").first.click()
        button("Create or link Jira work").click()
        button("Link existing").click()
        page.get_by_label("Jira issue key").fill("HW-2")
        button("Link issue").click()
        expect(page.get_by_text("Jira work linked",exact=False)).to_contain_text("HW-2")
        # Hold an actual old status response while the comparison is changed; it must never reattach work.
        expect(button("Refresh")).to_be_enabled()
        page.evaluate("window.delayNextLive=true")
        button("Refresh").click()
        page.wait_for_function("()=>typeof window.releaseLive==='function'")
        expect(button("Refreshing…")).to_be_disabled()
        button("Manage revisions").click()
        page.get_by_text("Open or compare registered revisions",exact=True).click()
        a=page.get_by_label("Saved baseline revision",exact=True)
        b=page.get_by_label("Saved candidate revision",exact=True)
        old_a,old_b=a.input_value(),b.input_value()
        a.select_option(old_b)
        b.select_option(old_a)
        button("Open selection").click()
        expect(page.get_by_role("dialog",name="Import hardware")).to_have_count(0)
        expect(page.locator(".workspace-header")).to_contain_text("Rev B → Rev A")
        page.evaluate("window.releaseLive()")
        expect(page.get_by_text("Linked Jira work & comments (0 work · 0 open / 0 total)",exact=True)).to_be_visible()
        button("Manage revisions").click()
        page.get_by_text("Saved comparisons (2)",exact=True).click()
        button("PowerCtrl_RevA.kicad_pcb → PowerCtrl_RevB.kicad_pcb").click()
        expect(page.locator(".workspace-header")).to_contain_text("Rev A → Rev B")
        expect(page.get_by_text("Linked Jira work & comments (2 work · 1 open / 1 total)",exact=True)).to_be_visible()
        button("Manage revisions").click()
        tab("Jira").click()
        page.get_by_label("Fabrication source belongs to").select_option("b")
        button("Load selection").click()
        expect(page.get_by_role("dialog",name="Import hardware")).to_have_count(0)
        page.get_by_text("Viewer options",exact=True).click()
        button("Gerber fabrication").click()
        expect(page.locator("canvas")).to_be_visible()
        page.get_by_text("Viewer options",exact=True).click() if not button("Return to PCB").is_visible() else None
        button("Return to PCB").click()
        button("Manage revisions").click()
        tab("Confluence").click()
        expect(page.get_by_label("Linked pages")).to_contain_text("Power release")
        page.get_by_label("Baseline revision (.kicad_pcb)",exact=True).select_option("cf:71:att11:2")
        page.get_by_label("Candidate revision (.kicad_pcb)",exact=True).select_option("cf:71:att12:2")
        button("Load selection").click()
        expect(page.get_by_role("dialog",name="Import hardware")).to_have_count(0)
        expect(page.locator(".finding-row")).to_have_count(4)
        page.goto(url+"/?hub")
        expect(page.locator(".review-row").first).to_be_visible()
        page.screenshot(path=str(Path(evidence.name)/"clean-library.png"))
        page.locator(".review-row").first.click()
        expect(page.locator(".finding-row")).to_have_count(4)
        before=page.evaluate("window.invocations.length")
        for width in [1400,1100,850,600,1100]:
            page.set_viewport_size({"width":width,"height":800})
            expect(page.locator("canvas")).to_be_visible()
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"),width
            page.evaluate("window.scrollTo(0,0)")
            page.screenshot(path=str(Path(evidence.name)/f"clean-workspace-{width}.png"))
        assert page.evaluate("window.invocations.length")==before
        page.evaluate("document.documentElement.setAttribute('data-color-mode','dark')")
        page.screenshot(path=str(Path(evidence.name)/"clean-dark.png"))
        # Exercise the real MotorCtrl pair when the local reference files are present.
        motor=root.parent/"pcbs"
        if (motor/"MotorCtrl_RevA.kicad_pcb").exists() and (motor/"MotorCtrl_RevB.kicad_pcb").exists():
            button("Manage revisions").click()
            page.get_by_label("Create new board (different design)").check()
            tab("Upload").click()
            page.get_by_label("Upload PCB files").set_input_files([motor/"MotorCtrl_RevA.kicad_pcb",motor/"MotorCtrl_RevB.kicad_pcb"])
            expect(page.get_by_role("heading",name="MotorCtrl",exact=True)).to_be_visible(timeout=20000)
            expect(page.locator(".finding-row")).to_have_count(8)
            page.get_by_label("Change category").select_option("Connection changed")
            expect(page.locator(".finding-row")).to_have_count(2)
            page.get_by_label("Change category").select_option("All changes")
            page.evaluate("window.scrollTo(0,0)")
            page.screenshot(path=str(Path(evidence.name)/"clean-motorctrl.png"))
            page.locator(".finding-row").filter(has_text="Pin 18").click()
            expect(page.locator(".context-details")).to_contain_text("What to investigate")
            page.locator(".context-details").scroll_into_view_if_needed()
            page.screenshot(path=str(Path(evidence.name)/"clean-context.png"))
        assert not page.evaluate("window.violations"),page.evaluate("window.violations")
        assert not errors,errors
        print("Passed clean library, upload, comparison, camera stability, explicit Jira work, comments, Confluence, fabrication, responsive widths, CSP and zero local-control requests.")
        browser.close()
finally:
    host.terminate()
    host.wait(timeout=10)
    evidence.cleanup()

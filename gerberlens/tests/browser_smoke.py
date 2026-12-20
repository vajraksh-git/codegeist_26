"""Run from the Forge app root after the Vite build. Optional argument: a large native attachment."""

from pathlib import Path
import sys
import subprocess
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1]
files = root / "samples"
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
  if(op==='invoke') return (await fetch('/invoke',{method:'POST',body:JSON.stringify({...args,hub})})).json();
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
        expect(page.locator("header button")).to_have_count(3)
        button("Import").click()
        tab("Upload").click()
        picker = page.get_by_label("Upload PCB files")
        picker.set_input_files(
            {
                "name": "oversize.gbr",
                "mimeType": "application/octet-stream",
                "buffer": b"x" * 3500001,
            }
        )
        expect(page.get_by_role("alert")).to_contain_text("Choose attachments")
        picker.set_input_files(
            [
                files / "PowerCtrl_RevB.kicad_pcb",
                files / "PowerCtrl_RevA.kicad_pcb",
                files / "PowerCtrl_Profile.gko",
            ]
        )
        expect(page.get_by_role("heading", name="PowerCtrl")).to_be_visible(
            timeout=15000
        )
        pixel_check = """rgb=>{const c=document.querySelector('canvas'), p=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
          for(let i=0;i<p.length;i+=4) if(p[i]===rgb[0]&&p[i+1]===rgb[1]&&p[i+2]===rgb[2]&&p[i+3]>245)return true;
          return false;}"""
        page.wait_for_function(pixel_check, arg=[20, 83, 45])
        page.set_viewport_size({"width":1000,"height":560})
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        page.get_by_label("Board views").select_option("overlay")
        expect(page.get_by_label("Diff legend")).to_contain_text("Removed")
        expect(page.get_by_text("PA5", exact=True)).to_be_visible()
        expect(
            page.locator(".finding-row").filter(has_text="Pin 14")
        ).to_be_visible()
        expect(page.get_by_label("Jira status")).to_contain_text("Open blocker")
        expect(page.get_by_label("Jira status")).not_to_contain_text("In progress")
        page.locator(".finding-row").filter(has_text="U1").first.click()
        expect(page.locator(".part-title")).to_contain_text("IC / Chip")
        expect(page.locator(".changed-pins")).to_contain_text("PA5")
        pads = page.locator(".pads-and-nets")
        assert pads.get_attribute("open") is None
        pads.locator("summary").click()
        assert pads.get_attribute("open") is not None
        pads.locator("summary").click()
        button("+ Add comment").click()
        page.get_by_role("textbox", name="Comment text").fill("Check PA5")
        button("Post comment").click()
        button("+ Create Jira task").click()
        expect(page.get_by_role("status")).to_contain_text("HW-10")
        page.evaluate(
            """()=>window.__bridge.callBridge('invoke',{functionKey:'test-agent-pin',payload:{issueKey:'HW-1',componentRef:'R14',note:'Check sourcing',severity:'info'}})"""
        )
        button("Refresh").click()
        expect(page.get_by_text("Check sourcing", exact=False)).to_be_visible(
            timeout=10000
        )
        button("This component").click()
        expect(page.get_by_text("Check sourcing", exact=False)).to_have_count(0)
        button("All comments").click()
        page.get_by_label("Board views").select_option("art")
        expect(page.get_by_role("heading", name="No fabrication files associated with this revision.")).to_be_visible()
        expect(page.locator("aside")).to_have_count(0)
        button("Associate fabrication files").click()
        page.get_by_label("Fabrication source belongs to").select_option("b")
        button("Load selection").click()
        expect(page.get_by_role("dialog",name="Import hardware")).to_have_count(0)
        page.get_by_label("Board views").select_option("art")
        expect(page.locator("canvas")).to_be_visible()
        page.wait_for_function(
            """()=>{const c=document.querySelector('canvas');return c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(v=>v>0)}"""
        )
        # Exercise a genuine browser drop independently of the input element.
        button("Import").click()
        tab("Upload").click()
        gerber = (files / "PowerCtrl_Profile.gko").read_text().replace("%FSLA", "%FSA")
        page.evaluate(
            """s=>{const dt=new DataTransfer();dt.items.add(new File([s],'drop.gko'));document.querySelector('.upload-drop').dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}));}""",
            gerber,
        )
        expect(button("Associate fabrication files")).to_be_visible()
        button("Associate fabrication files").click()
        page.get_by_label("Fabrication source belongs to").select_option("b")
        button("Load selection").click()
        expect(page.get_by_role("dialog",name="Import hardware")).to_have_count(0)
        page.get_by_label("Board views").select_option("art")
        expect(page.get_by_label("Board views")).to_be_visible()
        notes = page.locator("details.parser-notes")
        expect(notes.locator("summary")).to_contain_text("Parser notes")
        expect(notes.locator("small").first).to_be_hidden()
        notes.locator("summary").click()
        expect(notes.locator("small").first).to_be_visible()
        button("Import").click()
        button("No KiCad file handy? Load sample Rev A & Rev B").click()
        expect(page.get_by_role("heading", name="Import hardware")).to_have_count(0)
        button("Import").click()
        tab("Confluence").click()
        expect(page.get_by_label("Linked pages")).to_contain_text("Power release")
        page.get_by_label("Page title").fill("Power")
        button("Search").click()
        expect(page.get_by_label("Matching pages")).to_contain_text("Power release")
        page.get_by_label("Rev A (.kicad_pcb)", exact=True).select_option(
            "cf:71:att11:2"
        )
        page.get_by_label("Rev B (.kicad_pcb)", exact=True).select_option(
            "cf:71:att12:2"
        )
        page.get_by_label("Select all Gerbers").check()
        button("Load selection").click()
        expect(button("Confluence ↗")).to_be_visible()
        page.get_by_label("Board views").select_option("overlay")
        button("Import").click()
        button("Clear").click()
        expect(page.get_by_role("heading", name="No hardware loaded")).to_be_visible()
        button("Import").click()
        button("No KiCad file handy? Load sample Rev A & Rev B").click()
        expect(page.get_by_role("dialog")).to_have_count(0)
        if native:
            button("Import").click()
            page.get_by_label("Rev A (.kicad_pcb)", exact=True).select_option("42")
            page.get_by_label("Rev B (.kicad_pcb)", exact=True).select_option("")
            page.get_by_label("Select all Gerbers").check()
            page.get_by_label("Select all Gerbers").uncheck()
            button("Load selection").click()
            expect(
                page.get_by_role("heading", name=native.stem.split("_Rev")[0], exact=True)
            ).to_be_visible(timeout=20000)
            # Dispatch input every animation frame. Measure actual frame intervals under pan and zoom.
            canvas = page.locator("canvas")
            box = canvas.bounding_box()
            page.mouse.move(box["x"] + 60, box["y"] + 80)
            page.mouse.down()
            timing = page.evaluate("""async()=>{const c=document.querySelector('canvas'), b=c.getBoundingClientRect(), t=[];
              let last=performance.now();
              for(let i=0;i<45;i++){const x=b.x+60+i*2,y=b.y+80+i;
                c.dispatchEvent(new PointerEvent('pointermove',{pointerId:1,clientX:x,clientY:y,bubbles:true}));
                if(i%6===0)c.dispatchEvent(new WheelEvent('wheel',{deltaY:i%12===0?-25:25,clientX:x,clientY:y,cancelable:true}));
                await new Promise(r=>requestAnimationFrame(r));const n=performance.now();t.push(n-last);last=n;}
              const sorted=t.slice(5).sort((a,b)=>a-b);return {median:sorted[20],p95:sorted[37]};}""")
            page.mouse.up()
            print(
                native.name,
                page.locator(".board-title p").inner_text(),
                "frame time ms",
                timing,
            )
            button("Fit").click()
        page.set_viewport_size({"width": 365, "height": 740})
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        assert page.locator("header").bounding_box()["y"] >= 0
        assert not page.evaluate("window.violations"), page.evaluate(
            "window.violations"
        )
        page.set_viewport_size({"width":1100,"height":700})
        page.goto(url + "/?hub")
        expect(page.locator(".review-row").first).to_be_visible()
        page.screenshot(path=str(root / "evidence" / "redesign-local-list.png"))
        page.locator(".review-row").first.click()
        expect(page.locator(".board-title h1")).to_be_visible()
        expect(page.locator(".finding-row").first).to_be_visible()
        page.set_viewport_size({"width":1000,"height":560})
        before_calls=page.evaluate("window.invocations.length")
        for width in [1400,1100,850,600,1100]:
            page.set_viewport_size({"width":width,"height":600})
            expect(page.locator("canvas")).to_be_visible()
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), width
            page.evaluate("window.scrollTo(0,0)")
            page.screenshot(path=str(root / "evidence" / f"polish-workspace-{width}.png"))
        page.get_by_label("Filter departments").select_option("Firmware")
        expect(page.locator(".finding-row")).to_have_count(1)
        page.get_by_label("Filter departments").select_option("All")
        button("Fit").click()
        page.evaluate("document.documentElement.setAttribute('data-color-mode','dark')")
        page.evaluate("window.scrollTo(0,0)")
        page.screenshot(path=str(root / "evidence" / "polish-workspace-dark.png"))
        page.evaluate("document.documentElement.removeAttribute('data-color-mode')")
        assert page.evaluate("window.invocations.length")==before_calls
        page.screenshot(path=str(root / "evidence" / "redesign-local-workspace.png"))
        page.set_viewport_size({"width":1000,"height":560})
        button("Create review tasks").click()
        expect(page.get_by_role("dialog",name="Create review tasks")).to_be_visible()
        button("Create 3 tasks").click()
        expect(button("Review tasks (3)")).to_be_visible()
        expect(button("Create review tasks")).to_have_count(0)
        button("Review tasks (3)").click()
        expect(page.locator(".department-task")).to_have_count(3)
        button("Changes (4)").click()
        page.get_by_text("Component details & comments",exact=True).click()
        page.get_by_label("Find part").fill("J1")
        page.locator(".part-results button").first.click()
        expect(button("+ Add comment")).to_be_visible()
        button("+ Create Jira task").click()
        expect(page.get_by_role("status")).to_contain_text("HW-")
        expect(button("Open ECO ↗")).to_have_count(0)
        assert not errors, errors
        assert not page.evaluate("window.violations"), page.evaluate(
            "window.violations"
        )
        print(
            "Passed production bundle, direct upload, drop, attachment selection, Confluence search/import, retained revisions, clear, sample, pin scopes, task, diff, parser notes, Gerber pixels, header, Hub and CSP checks."
        )
        browser.close()
finally:
    host.terminate()
    host.wait()

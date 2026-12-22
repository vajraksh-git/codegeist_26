"""Run from the Forge app root after the Vite build. Optional argument: a large native attachment."""

from pathlib import Path
import sys
import subprocess
import tempfile
import os
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1]
files = root / "samples"
evidence = tempfile.TemporaryDirectory(prefix="gerberlens-browser-")
evidence_path=Path(os.environ.get("GERBERLENS_UI_EVIDENCE",evidence.name))
evidence_path.mkdir(parents=True,exist_ok=True)
native = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else None
host = subprocess.Popen(
    ["node", "tests/browser-fixture.mjs", *([str(native)] if native else [])],
    cwd=root,
    stdout=subprocess.PIPE,
    text=True,
)
bridge = """
const boardEvents=new BroadcastChannel('fixture-forge-events');
window.invocations=[];window.__bridge={callBridge:async(op,args)=>{
  if(op==="invoke")window.invocations.push(args.functionKey);
  const params=new URLSearchParams(location.search);
  const hub=params.has('hub'), card=params.has('card'), issueContext=params.get('issue')||'HW-1';
  const modalBoardKey=params.has('modal')?issueContext:undefined;
  if(op==='getContext') return {extension:{project:{key:'HW',id:'100'},...(hub?{}:{issue:{key:issueContext},
    ...(card?{}:{modal:{workspace:true,importing:params.has('modal'),boardKey:modalBoardKey}})})}};
  if(op==='openModal'){window.fixtureModal=args;return true;}
  if(op==='navigate'){window.fixtureNavigation=args;return true;}
  if(op==='on'){
    const listener=e=>{if(e.data.event===args.event)args.callback(e.data.payload);};
    boardEvents.addEventListener('message',listener);
    return {unsubscribe:()=>boardEvents.removeEventListener('message',listener)};
  }
  if(op==='emit'){boardEvents.postMessage(args);return true;}
  if(op==='isRovoEnabled') return !location.search.includes('without-rovo');
  if(op==='openRovo') {window.rovoLaunch=args;return true;}
  if(op==='invoke') {
    if(args.functionKey==='pin'&&window.failNextComment){window.failNextComment=false;return {error:'Fixture comment persistence failed'};}
    if(args.functionKey==='task'&&window.failNextTask){window.failNextTask=false;return {error:'Fixture task creation failed'};}
    const result=await (await fetch('/invoke',{method:'POST',body:JSON.stringify({...args,hub,issueContext,modalBoardKey})})).json();
    if(args.functionKey==='panel')window.lastPanelWarm=result.data?.geometryUnchanged===true;
    if(args.functionKey==='live' && window.delayNextLive){window.delayNextLive=false; await new Promise(resolve=>window.releaseLive=resolve);}
    return result;
  }
}};
window.pcbPaints=0;
const clearCanvas=CanvasRenderingContext2D.prototype.clearRect;
CanvasRenderingContext2D.prototype.clearRect=function(...args){
  if(this.canvas.hasAttribute('data-camera'))window.pcbPaints++;
  return clearCanvas.apply(this,args);
};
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
        # Empty board shows only Open PCB and the three source tabs, hiding loaded controls.
        expect(page.get_by_role("heading", name="Open PCB", exact=True)).to_be_visible()
        expect(tab("Upload")).to_be_visible()
        expect(tab("Jira files")).to_be_visible()
        expect(tab("Confluence files")).to_be_visible()
        expect(button("Add version")).to_have_count(0)
        expect(button("Refresh")).to_have_count(0)
        expect(page.locator("#workspace-tab-Changes")).to_have_count(0)
        tab("Upload").click()
        picker = page.get_by_label("Upload PCB files")
        picker.set_input_files({"name":"oversize.gbr","mimeType":"application/octet-stream","buffer":b"x"*3500001})
        expect(page.get_by_role("alert")).to_contain_text("Choose attachments")
        picker.set_input_files([files/"PowerCtrl_RevA.kicad_pcb"])
        expect(page.get_by_text("Ready to open",exact=True)).to_be_visible()
        button("Open PCB").click()
        expect(page.get_by_role("heading",name="PowerCtrl",exact=True)).to_be_visible(timeout=15000)
        expect(page.locator("#workspace-tab-Viewer")).to_have_attribute("aria-selected","true")
        expect(page.locator("#workspace-tab-Changes")).to_be_disabled()
        expect(button("Add version")).to_have_count(0)
        expect(button("Refresh")).to_have_count(0)
        expect(page.locator("canvas")).to_be_visible()
        button('Ask about this board').click()
        launch=page.evaluate('window.rovoLaunch')
        assert launch['agentName']=='GerberLens'
        assert all(label in launch['prompt'] for label in ['HW-1','expectedBoardId','comparisonId','expectedBaseline','revisionSlot'])
        # Real canvas measurement on the 78 x 48 mm fixture, including mirrored coordinates.
        canvas=page.locator("canvas")
        canvas.scroll_into_view_if_needed()
        page.wait_for_function("()=>document.querySelector('canvas').width>200")
        box=canvas.bounding_box()
        scale=min((box['width']-64)/78,(box['height']-70)/48)
        center=(box['x']+box['width']/2, box['y']+box['height']/2)
        button('Measure').click()
        canvas.scroll_into_view_if_needed()
        box=canvas.bounding_box()
        center=(box['x']+box['width']/2, box['y']+box['height']/2)
        page.mouse.click(*center)
        page.mouse.click(center[0]+3*scale,center[1]+4*scale)
        expect(page.locator('.viewer-status')).to_contain_text('Distance')
        measured=float(page.locator('.viewer-status').inner_text().split('Distance ')[1].split()[0])
        assert abs(measured-5)<0.2, measured
        page.get_by_label('Coordinate units').select_option('in')
        expect(page.locator('.viewer-status')).to_contain_text('Distance')
        measured_in=float(page.locator('.viewer-status').inner_text().split('Distance ')[1].split()[0])
        assert abs(measured_in-5/25.4)<0.008, measured_in
        page.keyboard.press('Escape')
        expect(page.locator('.viewer-status')).not_to_contain_text('Distance')
        expect(page.locator('.orientation-badge')).to_contain_text('Top')
        button('Bottom').click()
        expect(button('Bottom')).to_have_attribute('aria-pressed','true')
        expect(page.locator('.orientation-badge')).to_contain_text('Bottom (mirrored)')
        button('Reset view').click()
        expect(button('Top')).to_have_attribute('aria-pressed','true')
        page.get_by_label('Coordinate units').select_option('mm')
        expect(button('Measure')).to_have_attribute('title', 'Measure distance (Esc to cancel)')
        button('Layers').click()
        expect(page.locator('.layer-panel')).to_be_visible()
        button('Layers').click()
        button('Fullscreen').click()
        expect(button('Exit fullscreen')).to_be_visible()
        button('Exit fullscreen').click()
        expect(button('Fullscreen')).to_be_visible()
        with page.expect_download() as png:
            button('Save image').click()
        assert Path(png.value.path()).read_bytes().startswith(b'\x89PNG')
        page.get_by_text('Layers and fabrication',exact=True).click()
        button('Hide all').click()
        assert page.locator('.layer-panel input:checked').count()==0
        page.get_by_role('button',name='Isolate Top copper',exact=True).click()
        assert page.locator('.layer-panel input:checked').count()==1
        button('Show all').click()
        assert page.locator('.layer-panel input:checked').count()==page.locator('.layer-panel input').count()
        page.get_by_text('Layers and fabrication',exact=True).click()
        tab('Components').click()
        page.get_by_label('Find on board').fill('PA2')
        expect(page.get_by_role('button',name='U1',exact=True)).to_be_visible()
        page.get_by_role('button',name='U1',exact=True).click()
        page.get_by_text('Part details',exact=True).click()
        button('PA2').click()
        expect(page.get_by_text('Highlighted net: PA2',exact=False)).to_be_visible()
        button('Clear net').click()
        page.get_by_label('Find on board').fill('')
        # Verify Escape clears component selection and Comments on canvas persists to localStorage.
        expect(page.locator('.selected-pill')).to_contain_text('U1')
        page.keyboard.press('Escape')
        expect(page.locator('.selected-pill')).to_have_count(0)
        page.get_by_label('Comments on canvas').uncheck()
        assert page.evaluate("JSON.parse(localStorage.getItem('gerberlens.viewerPrefs.v1')).annotations") is False
        page.get_by_label('Comments on canvas').check()
        assert page.evaluate("JSON.parse(localStorage.getItem('gerberlens.viewerPrefs.v1')).annotations") is True
        with page.expect_download() as csv:
            button('Export BOM CSV').click()
        text=Path(csv.value.path()).read_text()
        assert 'U1' in text and 'Manufacturer part number' in text
        tab("Files").click()
        expect(page.locator(".opened-files")).to_contain_text("PowerCtrl_RevA.kicad_pcb")
        expect(page.get_by_text("Saved versions",exact=False)).to_have_count(0)
        expect(page.get_by_text("Saved comparisons",exact=False)).to_have_count(0)
        expect(page.get_by_label("Add to this board")).to_have_count(0)
        expect(page.get_by_label("Create a new board")).to_have_count(0)
        page.get_by_text("Open or replace files",exact=True).click()
        picker.set_input_files([files/"PowerCtrl_RevA.kicad_pcb",files/"PowerCtrl_RevB.kicad_pcb",files/"PowerCtrl_Profile.gko", *sorted((root/'tests/fixtures/fabrication').glob('*.*'))])
        page.locator(".file-manager").get_by_role("button",name="Compare PCBs",exact=True).click()
        confirm_same=page.locator(".inline-confirm").get_by_role("button",name="Add to this board",exact=True)
        confirm_same.wait_for(state="visible",timeout=10000)
        confirm_same.click()
        expect(page.locator("#workspace-tab-Changes")).to_have_attribute("aria-selected","true")
        button('Side by side').click()
        expect(button('Side by side')).to_have_attribute('aria-pressed','true')
        expect(page.locator('.comparison-sources')).to_contain_text('Before')
        expect(page.locator('.comparison-sources')).to_contain_text('After')
        expect(page.locator('.comparison-sources')).to_contain_text('PowerCtrl_RevA.kicad_pcb')
        expect(page.locator('.comparison-sources')).to_contain_text('PowerCtrl_RevB.kicad_pcb')
        button('Zoom in').click()
        expect(page.get_by_label('Zoom percentage')).to_have_text('125%')
        canvas.scroll_into_view_if_needed()
        box=canvas.bounding_box()
        page.mouse.move(box['x']+box['width']*.25,box['y']+box['height']/2)
        expect(page.locator('.viewer-status')).to_contain_text(' mm')
        left=float(page.locator('.viewer-status').inner_text().split('X ')[1].split()[0])
        page.mouse.move(box['x']+box['width']*.75,box['y']+box['height']/2)
        right=float(page.locator('.viewer-status').inner_text().split('X ')[1].split()[0])
        assert abs(left-39)<0.25 and abs(right-left)<0.25,(left,right)
        button('Fit').click()
        button('Compare').click()
        if button("Show overlay").is_visible():
            button("Show overlay").click()
        expect(page.locator(".finding-row")).to_have_count(4)
        canvas=page.locator("canvas")
        expect(canvas).to_be_visible()
        page.wait_for_function("()=>document.querySelector('canvas').width>200")
        before=page.evaluate("window.invocations.length")
        camera=canvas.get_attribute("data-camera")
        page.evaluate("()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))")
        paints=page.evaluate('window.pcbPaints')
        page.get_by_label("Change category").select_option("Connection changed")
        expect(page.locator(".finding-row")).to_have_count(1)
        page.evaluate("()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))")
        assert page.evaluate('window.pcbPaints')==paints
        page.locator(".finding-row").first.click()
        expect(page.locator(".context-details")).to_contain_text("PA5")
        assert canvas.get_attribute("data-camera")==camera
        page.get_by_label("Change category").select_option("All changes")
        page.get_by_label("Find on board").fill("J1")
        expect(page.locator(".finding-row")).to_have_count(1)
        page.locator(".finding-row").first.click()
        assert canvas.get_attribute("data-camera")==camera
        # Verify electrical value normalization works in unified Find on board search (4k7 <-> 4.7k).
        page.get_by_label("Find on board").fill("4k7")
        expect(page.locator(".finding-row")).to_have_count(1)
        expect(page.locator(".finding-row").first).to_contain_text("R14")
        page.get_by_label("Find on board").fill("")
        page.get_by_label("Show changes only").check()
        button("Zoom in").click()
        moved=canvas.get_attribute("data-camera")
        page.locator(".finding-row").filter(has_text="U1").first.click()
        assert canvas.get_attribute("data-camera")==moved
        button("Locate").click()
        button("Fit").click()
        # Verify Prev / Next change navigation updates counter and selection.
        page.get_by_role("button",name="Next change",exact=True).click()
        expect(page.locator(".change-stepper")).to_contain_text("/4")
        page.get_by_role("button",name="Previous change",exact=True).click()
        expect(page.locator(".change-stepper")).to_contain_text("/4")
        page.locator(".finding-row").filter(has_text="U1").first.click()
        activity_calls=page.evaluate("window.invocations.slice(%d)" % before)
        assert activity_calls in ([],["live"]),activity_calls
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
        button('Resolve').click()
        expect(button('Reopen')).to_be_enabled()
        button('Reopen').click()
        expect(button('Resolve')).to_be_enabled()
        # Verify redundant Jira controls are removed.
        expect(button("Create or link Jira work")).to_have_count(0)
        expect(button("Link existing")).to_have_count(0)
        expect(button("Create issue")).to_have_count(0)
        # Measure inspector height before opening the dialog (must not grow!).
        inspector_height=page.locator("#workspace-panel").evaluate("el=>el.getBoundingClientRect().height")
        # Cancel creates no task and leaves Create Jira task visible.
        task_invokes_before=page.evaluate("window.invocations.filter(x=>x==='task').length")
        button("Create Jira task").click()
        dialog=page.get_by_role("dialog")
        expect(dialog).to_be_visible()
        assert page.locator("#workspace-panel").evaluate("el=>el.getBoundingClientRect().height")==inspector_height
        expect(dialog.get_by_text("Inspect net assignment")).to_be_visible()
        dialog.get_by_role("button",name="Cancel",exact=True).click()
        expect(dialog).to_be_hidden()
        assert page.evaluate("window.invocations.filter(x=>x==='task').length")==task_invokes_before
        # Modal dialog pins originating U1 comment association and makes background inert.
        button("Create Jira task").click()
        expect(dialog).to_be_visible()
        expect(dialog).to_contain_text("Component: U1")
        page.evaluate("window.failNextTask=true")
        dialog.get_by_label("Task title").fill("Editable fixture task")
        dialog.get_by_role("button",name="Create Jira task",exact=True).click()
        expect(dialog.get_by_role("alert")).to_contain_text("Fixture task creation failed")
        expect(dialog.get_by_label("Task title")).to_have_value("Editable fixture task")
        # Retry succeeds, shows Open in Jira without auto-opening, hides second Create Jira task, does not auto-resolve.
        dialog.get_by_role("button",name="Create Jira task",exact=True).click()
        expect(dialog.get_by_role("button",name="Open in Jira",exact=True)).to_be_visible()
        assert page.evaluate("window.fixtureNavigation")==None
        dialog.get_by_role("button",name="Open in Jira",exact=True).click()
        assert page.evaluate("window.fixtureNavigation.url")=="/browse/HW-10"
        dialog.get_by_role("button",name="Done",exact=True).click()
        expect(dialog).to_be_hidden()
        expect(button("Create Jira task")).to_have_count(0)
        expect(button("Resolve")).to_be_visible()
        expect(page.locator(".comment").first).to_contain_text("HW-10")
        assert page.evaluate("window.invocations.filter(x=>x==='task').length")==task_invokes_before+2
        assert page.evaluate("""async ()=> (await (await fetch('/invoke',{method:'POST',body:JSON.stringify({functionKey:'test-external-status',payload:{issueKey:'HW-10'}})})).json()).data""")
        work_summary=page.locator(".context-details summary").filter(has_text="Jira tasks")
        if not work_summary.evaluate("el=>el.parentElement.open"):
            work_summary.click()
        expect(button('Refresh')).to_be_enabled()
        button('Refresh').click()
        expect(page.locator('.context-details .work-list')).to_contain_text('In Progress')
        expect(page.locator(".comment").first).to_contain_text("In Progress")
        # Hold an actual old status response while the comparison is changed; it must never reattach work.
        expect(button("Refresh")).to_be_enabled()
        page.evaluate("window.delayNextLive=true")
        button("Refresh").click()
        page.wait_for_function("()=>typeof window.releaseLive==='function'")
        expect(button("Refreshing…")).to_be_disabled()
        tab("Files").click()
        page.get_by_text("Open or replace files",exact=True).click() if not page.locator(".file-manager").is_visible() else None
        tab("Jira files").click()
        expect(button("Validate selection")).to_have_count(0)
        a=page.get_by_label("Before (.kicad_pcb)",exact=True)
        b=page.get_by_label("After (.kicad_pcb)",exact=True)
        old_a,old_b=a.input_value(),b.input_value()
        page.get_by_role("button",name="Swap comparison order",exact=True).click()
        assert a.input_value()==old_b and b.input_value()==old_a
        button("Compare PCBs").click()
        expect(page.locator("#workspace-tab-Changes")).to_have_attribute("aria-selected","true")
        expect(page.locator(".workspace-header")).to_contain_text("Rev B → Rev A")
        page.evaluate("window.releaseLive()")
        page.locator("#workspace-tab-Activity").click()
        expect(button("Refresh")).to_be_visible()
        expect(page.get_by_text("0 open / 0 comments",exact=False)).to_be_visible()
        tab("Files").click()
        page.get_by_text("Open or replace files",exact=True).click() if not page.locator(".file-manager").is_visible() else None
        tab("Jira files").click()
        page.get_by_role("button",name="Swap comparison order",exact=True).click()
        page.get_by_label("Fabrication layers belong to").select_option("b")
        button("Compare PCBs").click()
        expect(page.locator("#workspace-tab-Changes")).to_have_attribute("aria-selected","true")
        page.locator("#workspace-tab-Activity").click()
        expect(page.get_by_text("1 open / 1 comments",exact=False)).to_be_visible()
        expect(page.locator(".work-list").first.locator("li")).to_have_count(1)
        page.get_by_text("Layers and fabrication",exact=True).click()
        button("Gerber fabrication").click()
        expect(page.locator("canvas")).to_be_visible()
        tab("Viewer").click()
        page.get_by_label("Find on board").fill("U1")
        expect(page.get_by_text("Component and net metadata are unavailable for Gerber-only files.",exact=True)).to_be_visible()
        page.get_by_label("Find on board").fill("")
        page.get_by_text("Layers and fabrication",exact=True).click() if not button("Return to PCB").is_visible() else None
        expect(page.get_by_text('board-PTH.drl',exact=True)).to_be_visible()
        expect(page.get_by_text('board-NPTH.drl',exact=True)).to_be_visible()
        page.get_by_label('Layer type for top.gbr').select_option('B.Cu')
        page.get_by_role('button',name='Isolate top.gbr',exact=True).click()
        assert page.locator('.layer-panel input:checked').count()==1
        button('Show all').click()
        button("Return to PCB").click()
        tab("Files").click()
        page.get_by_text("Open or replace files",exact=True).click() if not page.locator(".file-manager").is_visible() else None
        tab("Confluence files").click()
        expect(page.get_by_label("Linked Confluence pages")).to_contain_text("Power release")
        expect(page.get_by_label("Page title")).to_have_count(0)
        button("Search other pages").click()
        expect(page.get_by_label("Page title")).to_be_visible()
        button("Cancel").click()
        page.get_by_label("Before (.kicad_pcb)",exact=True).select_option("cf:71:att11:2")
        page.get_by_label("After (.kicad_pcb)",exact=True).select_option("cf:71:att12:2")
        page.get_by_role("button",name="Swap comparison order",exact=True).click()
        assert page.get_by_label("Before (.kicad_pcb)",exact=True).input_value()=="cf:71:att12:2"
        page.get_by_role("button",name="Swap comparison order",exact=True).click()
        button("Compare PCBs").click()
        expect(page.locator("#workspace-tab-Changes")).to_have_attribute("aria-selected","true")
        expect(page.locator(".finding-row")).to_have_count(4)
        page.goto(url+"/?hub")
        expect(page.locator(".review-row").first).to_be_visible()
        expect(button("Open PCB")).to_have_count(0)
        expect(button("Choose files")).to_have_count(0)
        expect(page.get_by_label("Search boards")).to_have_count(0)
        expect(page.get_by_label("Find Jira issue")).to_have_count(0)
        page.screenshot(path=str(evidence_path/"clean-library.png"))
        page.locator(".review-row").first.click()
        expect(page.locator("#workspace-tab-Viewer")).to_have_attribute("aria-selected","true")
        for theme in ["light","dark"]:
            page.evaluate("theme=>document.documentElement.setAttribute('data-color-mode',theme)",theme)
            for width in [1400,850,600]:
                page.set_viewport_size({"width":width,"height":800})
                for name in ["Viewer","Changes","Components","Activity","Files"]:
                    page.locator("#workspace-tab-"+name).click()
                    expect(page.locator("#workspace-panel")).to_be_visible()
                    expect(page.locator("canvas")).to_be_visible()
                    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"),(theme,width,name)
                    page.screenshot(path=str(evidence_path/f"{theme}-{width}-{name}.png"))
                # Verify sticky chrome, unclipped inspector heading, and bounded inspector scroll on wide viewports.
                if width >= 850:
                    assert page.locator(".workspace-sticky").evaluate("el=>getComputedStyle(el).position")=="sticky"
                    assert page.locator("#workspace-panel").evaluate("el=>getComputedStyle(el).overflowY")=="auto"
                    sticky_box=page.locator(".workspace-sticky").bounding_box()
                    heading_box=page.locator("#workspace-panel h2").first.bounding_box()
                    assert heading_box["y"] >= sticky_box["y"] + sticky_box["height"] - 2, (heading_box, sticky_box)
                page.locator("#workspace-tab-Viewer").click()
                page.get_by_label("Find on board").fill("100 nF")
                expect(page.locator(".search-results")).to_be_visible()
                page.get_by_label("Find on board").fill("")
                page.locator("#workspace-tab-Components").click()
                page.get_by_label("Find on board").fill("U1")
                expect(page.locator(".component-table tbody tr")).to_have_count(1)
                before_camera=page.locator("canvas").get_attribute("data-camera")
                page.locator(".component-table").get_by_role("button",name="U1",exact=True).click()
                assert page.locator("canvas").get_attribute("data-camera")==before_camera
                button("Hide panel").click()
                expect(page.locator("canvas")).to_be_visible()
                expect(page.locator("#workspace-panel")).to_be_hidden()
                button("Show panel").click()
                page.locator("#workspace-tab-Viewer").focus()
                page.keyboard.press("ArrowRight")
                expect(page.locator("#workspace-tab-Changes")).to_have_attribute("aria-selected","true")
                page.get_by_label("Find on board").fill("") if page.get_by_label("Find on board").is_visible() else None
            page.get_by_role("button",name="← Back",exact=True).click()
            expect(page.locator(".review-row").first).to_be_visible()
            for width in [1400,850,600]:
                page.set_viewport_size({"width":width,"height":800})
                assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"),(theme,width,"board list")
                page.screenshot(path=str(evidence_path/f"{theme}-{width}-board-list.png"))
            page.locator(".review-row").first.click()
            expect(page.locator("#workspace-tab-Viewer")).to_have_attribute("aria-selected","true")
            assert page.evaluate('window.lastPanelWarm')
        # Exercise the real MotorCtrl pair when the local reference files are present.
        motor=root.parent/"pcbs"
        if (motor/"MotorCtrl_RevA.kicad_pcb").exists() and (motor/"MotorCtrl_RevB.kicad_pcb").exists():
            tab("Files").click()
            page.get_by_text("Open or replace files",exact=True).click() if not page.locator(".file-manager").is_visible() else None
            tab("Upload").click()
            page.get_by_label("Upload PCB files").set_input_files([motor/"MotorCtrl_RevA.kicad_pcb",motor/"MotorCtrl_RevB.kicad_pcb"])
            button("Compare PCBs").click()
            open_new=page.get_by_role("button",name="Open as new board",exact=True)
            open_new.wait_for(state="visible",timeout=10000)
            open_new.click()
            expect(page.get_by_role("heading",name="MotorCtrl",exact=True)).to_be_visible(timeout=20000)
            expect(page.locator("#workspace-tab-Changes")).to_have_attribute("aria-selected","true")
            expect(page.locator(".finding-row")).to_have_count(8)
            page.get_by_label("Change category").select_option("Connection changed")
            expect(page.locator(".finding-row")).to_have_count(2)
            page.get_by_label("Change category").select_option("All changes")
            page.evaluate("window.scrollTo(0,0)")
            page.screenshot(path=str(evidence_path/"clean-motorctrl.png"))
            page.locator(".finding-row").filter(has_text="Pin 18").click()
            expect(page.locator(".context-details")).to_contain_text("TIM1_CH2")
            page.locator(".context-details").scroll_into_view_if_needed()
            page.screenshot(path=str(evidence_path/"clean-context.png"))
        page.reload()
        expect(page.locator('.review-row').first).to_be_visible()
        page.locator('.review-row').first.click()
        expect(page.locator('canvas')).to_be_visible()
        assert not page.evaluate('window.lastPanelWarm')
        # Exercise the issue-card refresh when a separate modal commits a Confluence import.
        modal_context=browser.new_context(viewport={'width':1400,'height':900})
        card=modal_context.new_page()
        card.add_init_script(bridge)
        card.goto(url+'/?card&issue=HW-22')
        card.get_by_role('button',name='Open PCB',exact=True).click()
        assert card.evaluate('window.fixtureModal.context')=={'workspace':True,'importing':True,'boardKey':'HW-22'}
        review=modal_context.new_page()
        review.add_init_script(bridge)
        review.goto(url+'/?modal&issue=HW-22')
        review.get_by_role('tab',name='Confluence files',exact=True).click()
        review.get_by_label('Before (.kicad_pcb)',exact=True).select_option('cf:71:att11:2')
        review.get_by_label('After (.kicad_pcb)',exact=True).select_option('cf:71:att12:2')
        review.get_by_role('button',name='Compare PCBs',exact=True).click()
        expect(review.locator('canvas')).to_be_visible()
        expect(card.get_by_role('button',name='View in GerberLens',exact=True)).to_be_visible()
        card.evaluate('window.fixtureModal.onClose()')
        card.get_by_role('button',name='View in GerberLens',exact=True).click()
        assert card.evaluate('window.fixtureModal.context.importing') is False
        review.get_by_role('button',name='HW-22 ↗',exact=True).click()
        assert review.evaluate('window.fixtureNavigation.url')=='/browse/HW-22'
        review.get_by_role('button',name='Ask about this board',exact=True).click()
        assert 'HW-22' in review.evaluate('window.rovoLaunch.prompt')
        review.get_by_role('button',name='Full workspace ↗',exact=True).click()
        assert review.evaluate('window.fixtureNavigation')=={'target':'module','moduleKey':'gerberlens-hub','projectKey':'HW','type':'same-tab'}
        card.goto(url+'/?card&issue=HW-1')
        expect(card.get_by_role('button',name='View in GerberLens',exact=True)).to_be_visible()
        card.get_by_role('button',name='Full workspace ↗',exact=True).click()
        assert card.evaluate('window.fixtureNavigation')=={'target':'module','moduleKey':'gerberlens-hub','projectKey':'HW','type':'same-tab'}
        card.get_by_role('button',name='View in GerberLens',exact=True).click()
        assert card.evaluate('window.fixtureModal.context.boardKey')=='HW-1'
        page.goto(url+'/?hub')
        page.locator('.review-row').filter(has_text='HW-22').click()
        expect(page.locator('canvas')).to_be_visible()
        button('HW-22 ↗').click()
        assert page.evaluate('window.fixtureNavigation.url')=='/browse/HW-22'
        tab('Files').click()
        expect(page.locator('.opened-files')).to_contain_text('PowerCtrl_RevA.kicad_pcb')
        page.get_by_role('button',name='Power release ↗',exact=True).first.click()
        page.wait_for_function("window.fixtureNavigation?.url==='https://jira.invalid/wiki/pages/viewpage.action?pageId=71'")
        assert page.evaluate('window.fixtureNavigation.url')=='https://jira.invalid/wiki/pages/viewpage.action?pageId=71'
        page.get_by_text('Open or replace files',exact=True).click() if not page.locator('.file-manager').is_visible() else None
        tab('Confluence files').click()
        page.get_by_label('Before (.kicad_pcb)',exact=True).select_option('cf:71:att11:2')
        page.get_by_label('After (.kicad_pcb)',exact=True).select_option('cf:71:att12:2')
        button('Compare PCBs').click()
        expect(page.locator('#workspace-tab-Changes')).to_have_attribute('aria-selected','true')
        modal_context.close()
        assert not page.evaluate("window.violations"),page.evaluate("window.violations")
        assert not errors,errors
        print("Passed viewer-first list and five tabs, single-file and comparison imports, comments/tasks, historical switching, responsive light/dark widths, keyboard navigation and CSP.")
        browser.close()
finally:
    host.terminate()
    host.wait(timeout=10)
    evidence.cleanup()

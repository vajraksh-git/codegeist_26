"""Permission-checked Jira/Confluence source selection and native navigation bridge."""
from pathlib import Path
import subprocess
from playwright.sync_api import sync_playwright, expect
from browser_bridge import bridge

root=Path(__file__).resolve().parents[1]
host=subprocess.Popen(["node","tests/browser-fixture.mjs",str(root/"samples"/"PowerCtrl_RevA.kicad_pcb")],cwd=root,stdout=subprocess.PIPE,text=True)
try:
    url="http://127.0.0.1:"+host.stdout.readline().strip()
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel="msedge",headless=True)
        page=browser.new_page(viewport={"width":1150,"height":850})
        page.set_default_timeout(12000)
        errors=[]
        page.on("pageerror",lambda e:errors.append(str(e)))
        page.add_init_script(bridge)
        page.goto(url)
        page.get_by_role("tab",name="Jira files").click()
        page.get_by_label("Older (.kicad_pcb)").select_option("42")
        page.get_by_role("button",name="Open PCB",exact=True).click()
        expect(page.locator("canvas")).to_be_visible()
        page.goto(url+"?modal&issue=HW-22")
        page.get_by_role("tab",name="Confluence files").click()
        page.get_by_label("Older (.kicad_pcb)").select_option("cf:71:att11:2")
        page.get_by_label("Newer (.kicad_pcb)").select_option("cf:71:att12:2")
        page.get_by_role("button",name="Compare PCBs",exact=True).click()
        expect(page.get_by_role("tab",name="PCB Compare")).to_have_attribute("aria-selected","true")
        page.get_by_role("button",name="Ask about this board").click()
        assert "HW-22" in page.evaluate("window.rovoLaunch.prompt")
        page.get_by_role("button",name="HW-22 ↗",exact=True).click()
        assert page.evaluate("window.fixtureNavigation.url")=="/browse/HW-22"
        page.get_by_role("tab",name="Sources").click()
        page.get_by_role("button",name="Power release ↗",exact=True).click()
        page.wait_for_function("window.fixtureNavigation?.url==='https://jira.invalid/wiki/pages/viewpage.action?pageId=71'")
        assert not page.evaluate("window.violations")
        page.goto(url+"?card&issue=HW-22")
        expect(page.get_by_role("button",name="View in GerberLens")).to_be_visible()
        page.get_by_role("button",name="View in GerberLens").click()
        assert page.evaluate("window.fixtureModal.context.boardKey")=="HW-22"
        assert not errors,errors
        browser.close()
    print("Jira/Confluence import and navigation browser regression passed")
finally:
    host.terminate()
    host.wait()

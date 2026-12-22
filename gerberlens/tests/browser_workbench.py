"""Phase 1 workbench smoke test against the built Forge UI and fixture resolvers."""
from pathlib import Path
import subprocess
from playwright.sync_api import sync_playwright, expect
from browser_bridge import bridge

root = Path(__file__).resolve().parents[1]
files = root / "samples"
host = subprocess.Popen(
    ["node", "tests/browser-fixture.mjs"], cwd=root, stdout=subprocess.PIPE, text=True
)

try:
    url = "http://127.0.0.1:" + host.stdout.readline().strip()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge", headless=True)
        page = browser.new_page(viewport={"width": 1100, "height": 820})
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.add_init_script(bridge)
        page.goto(url)
        expect(page.get_by_role("tab", name="Upload")).to_be_visible()
        expect(page.get_by_role("tab", name="PCB Compare")).to_have_count(0)
        page.locator("input[type=file]").set_input_files([
            files / "PowerCtrl_RevA.kicad_pcb", files / "PowerCtrl_RevB.kicad_pcb",
            files / "PowerCtrl_Profile.gko"
        ])
        page.get_by_role("button", name="Compare PCBs").click()
        expect(page.get_by_role("tab", name="PCB Compare")).to_have_attribute("aria-selected", "true")
        expect(page.locator("canvas")).to_be_visible()
        for width in (1400, 850, 600, 420):
            page.set_viewport_size({"width": width, "height": 820})
            for theme in ("light", "dark"):
                page.evaluate("(theme) => document.documentElement.dataset.colorMode = theme", theme)
                page.wait_for_timeout(150)
                assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
                box = page.locator("canvas").bounding_box()
                assert box["height"] > 180 and box["y"] + box["height"] < 820, box
                expect(page.get_by_role("button", name="Fullscreen")).to_be_visible()
        page.get_by_role("tab", name="PCB Viewer").click()
        page.get_by_role("tab", name="BOM").click()
        expect(page.locator(".component-table")).to_be_visible()
        page.get_by_role("button", name="Export BOM CSV").click()
        page.get_by_role("tab", name="Manufacturing").click()
        expect(page.locator(".layer-panel")).to_be_visible()
        page.get_by_role("tab", name="Sources").click()
        expect(page.get_by_text("Registered source files are locked", exact=False)).to_be_visible()
        expect(page.get_by_role("tab", name="Upload")).to_have_count(0)
        page.get_by_role("tab", name="Activity").click()
        page.get_by_role("textbox", name="Comment text").fill("Phase 1 browser fixture")
        page.get_by_role("button", name="Post comment").click()
        expect(page.locator(".comment-body").get_by_text("Phase 1 browser fixture", exact=True)).to_be_visible()
        page.get_by_role("button", name="Create Jira task").click()
        expect(page.get_by_role("dialog")).to_be_visible()
        assert not errors, errors
        browser.close()
        print("Phase 1 browser smoke passed")
finally:
    host.terminate()
    host.wait()

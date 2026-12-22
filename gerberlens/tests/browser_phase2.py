"""Phase 2 focused browser regression through the compiled Forge UI."""
from pathlib import Path
import subprocess
from playwright.sync_api import sync_playwright, expect
from browser_bridge import bridge

root = Path(__file__).resolve().parents[1]
samples = root / "samples"
fabrication = root / "tests" / "fixtures" / "fabrication"
host = subprocess.Popen(["node", "tests/browser-fixture.mjs"], cwd=root, stdout=subprocess.PIPE, text=True)
try:
    url = "http://127.0.0.1:" + host.stdout.readline().strip()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge", headless=True)
        page = browser.new_page(viewport={"width":1280,"height":900})
        page.set_default_timeout(10000)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.add_init_script(bridge)
        page.goto(url)
        source_files=[samples/"PowerCtrl_RevA.kicad_pcb",samples/"PowerCtrl_RevB.kicad_pcb",
                      fabrication/"top.gbr",fabrication/"bottom.gbr",fabrication/"board-PTH.drl"]
        payloads=[{"name":file.name,"mimeType":"application/octet-stream","buffer":file.read_bytes()} for file in source_files]
        shifted=(fabrication/"top.gbr").read_bytes().replace(b"X5000000",b"X6000000").replace(b"X35000000",b"X36000000")
        payloads.append({"name":"top-shift.gbr","mimeType":"application/octet-stream","buffer":shifted})
        page.locator("input[type=file]").set_input_files(payloads)
        page.get_by_role("button",name="Compare PCBs").click()
        expect(page.get_by_role("tab",name="PCB Compare")).to_have_attribute("aria-selected","true")
        page.get_by_role("button",name="Rotate view").click()
        expect(page.locator(".orientation-badge")).to_contain_text("90°")
        page.get_by_role("button",name="Bottom",exact=True).click()
        page.get_by_role("button",name="Reset view").click()
        page.get_by_role("button",name="Layers",exact=True).click()
        expect(page.get_by_role("button",name="Show all")).to_be_visible()
        page.get_by_label("Color Top copper",exact=True).fill("#44aaff")
        page.get_by_role("button",name="XOR",exact=True).click()
        expect(page.get_by_text("Raster XOR",exact=False)).to_be_visible(timeout=15000)
        page.get_by_label("Geometry layer").select_option("F.Cu")
        expect(page.get_by_text("Raster XOR",exact=False)).to_be_visible(timeout=15000)
        page.get_by_text("Align Older to Newer",exact=True).click()
        page.get_by_label("X (mm)",exact=True).fill("2")
        expect(page.get_by_text("Raster XOR",exact=False)).to_be_visible(timeout=15000)
        page.get_by_role("button",name="Reset alignment").click()
        page.get_by_text("Corresponding drill holes",exact=True).click()
        for label,index in (("Older hole 1","0"),("Older hole 2","1"),("Newer hole 1","0"),("Newer hole 2","1")):
            page.get_by_label(label,exact=True).select_option(index)
        page.get_by_role("button",name="Align drill centers").click()
        expect(page.get_by_text("Raster XOR",exact=False)).to_be_visible(timeout=15000)
        with page.expect_download() as csv:
            page.get_by_role("button",name="Export layer CSV").click()
        assert csv.value.suggested_filename.endswith(".csv")
        with page.expect_download() as report:
            page.get_by_role("button",name="Printable layer report").click()
        assert report.value.suggested_filename.endswith(".html")
        page.get_by_role("tab",name="Manufacturing").click()
        page.get_by_role("button",name="Compare Gerber layers").click()
        page.get_by_label("Older layer",exact=True).select_option("0")
        page.get_by_label("Newer layer",exact=True).select_option("3")
        page.get_by_role("button",name="XOR",exact=True).click()
        expect(page.get_by_text("Raster XOR",exact=False)).to_be_visible(timeout=15000)
        expect(page.get_by_text("Older only",exact=True)).to_be_visible()
        expect(page.locator(".geometry-results p")).not_to_contain_text("Older only 0 pixels · Newer only 0 pixels")
        page.get_by_role("button",name="Next area").click()
        page.get_by_text("Align Older to Newer",exact=True).click()
        page.get_by_label("X (mm)",exact=True).fill("1")
        expect(page.locator(".geometry-results p")).to_contain_text("Older only 0 pixels · Newer only 0 pixels",timeout=15000)
        with page.expect_download() as png:
            page.get_by_role("button",name="Save image").click()
        assert png.value.suggested_filename.endswith(".png")
        assert not errors,errors
        browser.close()
        print("Phase 2 browser smoke passed")
finally:
    host.terminate()
    host.wait()

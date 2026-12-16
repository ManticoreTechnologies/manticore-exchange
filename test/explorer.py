"""Read-only browser smoke test against public Evrmore nodes. No wallets or secrets."""
import functools
import http.server
import os
import re
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]


class Static(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def end_headers(self):
        for line in (ROOT / "dist/_headers").read_text().split("\n\n")[0].splitlines()[1:]:
            self.send_header(*line.strip().split(": ", 1))
        super().end_headers()


def run(host):
    errors = []
    requests = []
    with sync_playwright() as pw:
        engine = os.environ.get("ENGINE", "chromium")
        browser = getattr(pw, engine).launch(
            executable_path=os.environ.get("CHROMIUM") if engine == "chromium" else None
        )
        page = browser.new_page(viewport={"width": 1320, "height": 900})
        page.set_default_timeout(48000)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("request", lambda r: requests.append(r))

        def click(selector):
            page.locator(selector).first.click()

        def visible(selector):
            page.locator(selector).first.wait_for(state="visible")

        def text(value):
            page.get_by_text(value, exact=True).first.wait_for(state="visible")

        def search(value):
            bar = page.locator(".ex-search input")
            bar.fill(value)
            bar.press("Enter")

        def fits():
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), page.url

        try:
            page.goto(host, wait_until="domcontentloaded")
            visible(".directory")
            assert not any("/registry." in r.url for r in requests)
            click('nav button:has-text("Explorer")')
            visible(".ex-row .assetline")
            first = page.get_by_label("Asset type", exact=True)
            first.select_option("Subasset")
            assert page.locator(".ex-row .ex-type").first.inner_text() == "Subasset"
            with page.expect_download() as export:
                click('button[aria-label*="filtered assets"]')
            rows = export.value.path().read_text().splitlines()
            assert len(rows) > 1 and all('"Subasset"' in r for r in rows[1:])
            first.select_option("")
            search("manticore")
            visible(".ex-dist .ex-id")
            text("MANTICORE/VIP")
            text("Trace transfers")
            click('button:has-text("Trace transfers")')
            text("Transferred")
            fits()
            print("PASS  lazy registry, filtered export, named issuance, linked transfer")
            for width in (320, 390, 741, 1024, 360):
                page.set_viewport_size({"width": width, "height": 890})
                fits()
            click(".ex-dist .ex-id")
            visible('h2:has-text("Asset activity")')
            visible(".ex-item a[title]")
            visible('.ex-facts')
            fits()
            click(".ex-item a[title]")
            text("Raw transaction")
            fits()
            click(".ex-facts a")
            visible(".ex-item a[title]")
            fits()
            page.go_back()
            text("Raw transaction")
            print("PASS  address history, transaction, block, back navigation")
            page.set_viewport_size({"width": 1250, "height": 900})
            search("SATORI")
            text("33,177")
            text("1,000 loaded")
            click('button:has-text("Load more holders")')
            text("2,000 loaded")
            fits()
            search("$M_K")
            text("Globally frozen")
            text("Verifier")
            print("PASS  corrected height, 2,000 holders, transfer rules")
            click(".tools .status")
            click('dialog button:has-text("Testnet")')
            visible(".ex-row .assetline")
            assert page.url.endswith("#explorer/test")
            page.set_viewport_size({"width": 390, "height": 860})
            search("0068O2VDYK8")
            text("Transfer toll")
            text("This asset is available for viewing only.")
            fits()
            page.goto(host + "#explorer/test/asset/EVRLIGHT_DEMO%23EvrLight")
            text("Issued supply")
            visible(".ex-dist .ex-id")
            fits()
            click('nav button:has-text("Explorer")')
            visible(".ex-row .assetline")
            click('button:has-text("Check for new assets")')
            visible('.ex-grid aside [role="status"]')
            status = page.locator('.ex-grid aside [role="status"]').inner_text()
            assert "current" in status or "new names" in status, status
            assert page.evaluate("[localStorage.length, sessionStorage.length, document.cookie]") == [0, 0, ""]
            assert not any("sendrawtransaction" in (r.post_data or "") for r in requests)
            assert not any("ipfs.io" in r.url for r in requests)
            assert not errors, errors
            print("PASS  Testnet, tolls, unique names, live refresh, no signing or tracking storage")
        except Exception:
            print(page.url, errors, page.locator(".ex-status").all_inner_texts())
            raise
        finally:
            browser.close()


if __name__ == "__main__":
    if len(sys.argv) > 1:
        assert re.fullmatch(r"https://(?:[a-f0-9]{8}\.)?manticore-asset-exchange\.pages\.dev/", sys.argv[1])
        run(sys.argv[1])
    else:
        handler = functools.partial(Static, directory=str(ROOT / "dist"))
        with http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            try:
                run("http://127.0.0.1:" + str(server.server_port) + "/")
            finally:
                server.shutdown()

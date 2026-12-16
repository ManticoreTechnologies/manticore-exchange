"""Drive two browser contexts and a new, isolated Evrmore Core regtest node.
The browser's public testnet transport is intercepted. No public RPCs or relays.
"""
import functools
import http.server
import json
import os
from pathlib import Path
import secrets
import shlex
import subprocess
import tempfile
import threading
import time
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
BIN = Path(os.environ["EVR_BIN"])
class Static(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def end_headers(self):
        for line in (ROOT / "dist/_headers").read_text().split("\n\n")[0].splitlines()[1:]:
            self.send_header(*line.strip().split(": ", 1))
        super().end_headers()

def main(data):
    args = ["-datadir=" + data, "-regtest", "-rpcport=" + str(25000 + secrets.randbelow(20000))]
    node = subprocess.Popen([BIN / "evrmored", *args, "-listen=0", "-connect=0", "-discover=0", "-dnsseed=0",
                             "-addressindex=1", "-assetindex=1", "-txindex=1", "-keypool=16",
                             "-wallet=seller.dat", "-wallet=buyer.dat"], stdout=subprocess.DEVNULL)

    def call(*params, who="seller"):
        output = subprocess.check_output([BIN / "evrmore-cli", *args, "-rpcwallet=" + who + ".dat", *map(str,params)],
                                         timeout=30, text=True, stderr=subprocess.PIPE).strip()
        try:
            return json.loads(output)
        except ValueError:
            return output

    submitted = []
    paused = []
    pause_next = False
    lose_reply = False

    def handler(route):
        nonlocal pause_next,lose_reply
        if route.request.method == "OPTIONS":
            return route.fulfill(status=204, headers={"access-control-allow-origin":"*","access-control-allow-headers":"content-type"})
        body = route.request.post_data_json
        method = body["method"]
        assert method in {"getblockchaininfo","getblockhash","getaddressmempool","getaddressutxos","getaddresstxids","gettxout","getrawtransaction","sendrawtransaction","getassetdata"}
        params = [json.dumps(v) if not isinstance(v,str) else v for v in body["params"]]
        if method=="gettxout" and pause_next:
            pause_next=False
            paused.append(route)
            return
        result = call(method, *params)
        if method == "getblockchaininfo":
            result["chain"] = "test"
        if method == "getblockhash" and params == ["0"]:
            result = "00000044bc03f8460e64bc07b080f4929b1cb96fda46b8bd806e57bfb9db82f4"
        if method == "sendrawtransaction":
            submitted.append(result)
            call("generate", 1)
            if lose_reply:
                lose_reply=False
                return route.abort()
        route.fulfill(json={"result":result}, headers={"access-control-allow-origin":"*"})

    try:
        for _ in range(90):
            try:
                if call("getblockchaininfo")["chain"]=="regtest":
                    break
            except subprocess.CalledProcessError:
                time.sleep(.2)
        assert node.poll() is None and call("getblockchaininfo")["chain"]=="regtest"
        call("generate",int(os.environ.get("EVR_BLOCKS",1500)))
        seller = call("getnewaddress")
        buyer = call("getnewaddress",who="buyer")
        call("issue","MAPLE",300,seller,"",2)
        call("sendtoaddress",buyer,60)
        call("sendtoaddress",seller,5)
        call("generate",2)
        server = http.server.ThreadingHTTPServer(("127.0.0.1",0),functools.partial(Static,directory=str(ROOT/"dist")))
        threading.Thread(target=server.serve_forever,daemon=True).start()
        origin = "http://127.0.0.1:"+str(server.server_port)
        errors = []
        with sync_playwright() as pw:
            engine=os.environ.get("ENGINE","chromium")
            browser = getattr(pw,engine).launch(executable_path=os.environ.get("CHROMIUM") if engine=="chromium" else None)
            events = []
            def relay(ws):
                def read(data):
                    frame=json.loads(data)
                    if frame[0]=="REQ":
                        for event in events:
                            ws.send(json.dumps(["EVENT",frame[1],event]))
                        ws.send(json.dumps(["EOSE",frame[1]]))
                    if frame[0]=="EVENT":
                        events.append(frame[1])
                        ws.send(json.dumps(["OK",frame[1]["id"],True,""]))
                ws.on_message(read)
            def tab(width,link):
                page = browser.new_page(viewport={"width":width,"height":900})
                page.set_default_timeout(12000)
                page.on("pageerror",lambda e:errors.append(str(e)))
                page.route("**/*",lambda r:r.continue_() if r.request.url.startswith(origin+"/") else r.abort())
                page.route("https://evr-rpc-testnet.evrmorecoin.org/rpc",handler)
                page.route_web_socket("**/*",relay)
                page.goto(link)
                return page
            def click(text):
                page.get_by_text(text,exact=True).first.click()
            def login(who,address):
                page.get_by_label("Wallet address").fill(address)
                click("Create challenge")
                msg = page.get_by_label("Sign-in message").input_value()
                assert origin in msg and "Sign in only." in msg
                if who=="seller":
                    page.get_by_label("Signature",exact=True).fill(call("signmessage",buyer,msg,who="buyer"))
                    click("Verify and sign in")
                    page.get_by_text("Signature does not match",exact=False).first.wait_for()
                page.get_by_label("Signature",exact=True).fill(call("signmessage",address,msg,who=who))
                click("Verify and sign in")
            def sign(who, maker=False):
                click("Review transaction")
                unsigned=page.get_by_label("1. Decode in Core").input_value()
                assert unsigned.startswith("decoderawtransaction ")
                call("decoderawtransaction",unsigned.split(" ")[1],who=who)
                page.locator('dialog input[type="checkbox"]').check()
                command = shlex.split(page.get_by_label("2. Sign in Core").input_value())
                assert command[0]=="signrawtransaction"
                assert command[1]==unsigned.split(" ")[1]
                assert command[2:]==(["null","null","SINGLE|ANYONECANPAY"] if maker else [])
                result = call(*command,who=who)
                page.get_by_placeholder("Paste Core’s signing result or signed hex").fill(json.dumps(result))
            try:
                page = tab(1366,origin)
                click("Mainnet")
                click("Testnet")
                click("Create offer")
                login("seller",seller)
                page.locator("dialog select").select_option(index=1)
                page.get_by_placeholder("0.00").fill("25")
                sign("seller",True)
                click("Verify and create offer")
                link=page.get_by_label("Direct offer link").input_value()
                assert link.startswith(origin+"/#offer=test.")
                print("PASS  desktop seller signed a verified offer")
                click("Announce publicly")
                page.get_by_text("Relay accepted the last announcement.",exact=True).wait_for()
                assert events and events[0]["content"] == link.split("test.")[-1]
                page = tab(768,origin)
                click("Mainnet")
                click("Testnet")
                click("Connect to peers")
                click("Connect to relays")
                page.locator(".offerrow").first.wait_for()
                assert "MAPLE" in page.locator(".offerrow").first.inner_text()
                click("Disconnect")
                print("PASS  isolated Nostr relay publication, discovery, on-chain lookup and withdrawal from feed")
                page = tab(375,link)
                assert page.url == origin+"/#testnet"
                click("Verify offer")
                click("Sign in to buy")
                login("buyer",buyer)
                sign("buyer")
                click("Verify signed transaction")
                click("Broadcast on Testnet")
                page.get_by_text("The selected provider reports",exact=False).wait_for()
                assert call("listassetbalancesbyaddress",buyer)["MAPLE"]==300
                assert call("getaddressbalance",json.dumps({"addresses":[seller]}))["balance"]==3000000000
                print("PASS  mobile-width buyer filled link, full settlement and receipt")
                click_close = page.get_by_label("Close",exact=True)
                click_close.click()
                click("My wallet")
                page.locator(".holding").first.wait_for()
                click("Create offer")
                page.locator("dialog select").select_option(index=1)
                page.get_by_placeholder("0.00").fill("3")
                sign("buyer",True)
                click("Verify and create offer")
                cancel_link=page.get_by_label("Direct offer link").input_value()
                click("Cancel by reclaiming this output")
                sign("buyer")
                click("Verify signed transaction")
                pause_next=True
                click("Broadcast on Testnet")
                for _ in range(80):
                    if paused:
                        break
                    page.wait_for_timeout(50)
                assert paused
                click_close.click()
                handler(paused.pop())
                page.wait_for_timeout(600)
                assert len(submitted)==1
                print("PASS  closing review during input checks cancels submission")
                page.locator(".offerrow").filter(has_text="3 EVR").first.click()
                click("Cancel by reclaiming this output")
                sign("buyer")
                click("Verify signed transaction")
                lose_reply=True
                click("Broadcast on Testnet")
                page.get_by_text("The payment may have been sent",exact=False).wait_for()
                assert page.get_by_text("Broadcast on Testnet",exact=True).count()==0
                click("Check transaction status")
                page.get_by_text("The selected provider reports",exact=False).wait_for()
                click_close.click()
                assert len(submitted)==2
                stale=tab(390,cancel_link)
                stale.get_by_text("Verify offer",exact=True).click()
                stale.get_by_text("An input is spent",exact=False).wait_for()
                stale.close()
                print("PASS  reclaim, lost broadcast response, receipt recovery and stale offer rejection")
                for asset in [True,False]:
                    page.locator(".holding").first.wait_for()
                    page.locator(".holding button" if asset else ".balance .primary").first.click()
                    page.get_by_placeholder("Evrmore address").fill(seller)
                    page.get_by_placeholder("0.00").fill("125.25" if asset else "1")
                    sign("buyer")
                    click("Verify signed transaction")
                    click("Broadcast on Testnet")
                    page.get_by_text("The selected provider reports",exact=False).wait_for()
                    click_close.click()
                assert len(submitted)==4 and len(set(submitted))==4
                assert call("listassetbalancesbyaddress",seller)["MAPLE"]==125.25
                assert call("listassetbalancesbyaddress",buyer)["MAPLE"]==174.75
                assert call("getaddressbalance",json.dumps({"addresses":[seller]}))["balance"]==3100000000
                print("PASS  browser sends EVR and fractional asset with exact change")
                click("Receive")
                page.locator("dialog .qr").wait_for()
                click_close.click()
                click("Load activity")
                page.locator(".row").first.wait_for()
                assert page.evaluate("localStorage.length + sessionStorage.length")==0
                assert not page.context.cookies()
                click("Sign out")
                page.get_by_text("Sign in",exact=True).wait_for()
                assert not errors,errors
                print("PASS  receive, activity, session cleanup and no cookies or web storage")
                # Reproduce the failed public balance lookup, recover on the index,
                # then switch to a disconnected local bridge. No real provider is contacted.
                page = tab(390,origin)
                public_calls=[]
                index_calls=[]
                local_calls=[]
                connected=False
                def unavailable(route):
                    public_calls.append(route.request.method)
                    route.abort()
                def read_only(route):
                    if route.request.method == "POST":
                        name=route.request.post_data_json["method"]
                        assert name != "sendrawtransaction"
                        calls=local_calls if route.request.url.startswith("http://127.0.0.1:39751/") else index_calls
                        calls.append(name)
                    if connected:
                        handler(route)
                    else:
                        route.abort()
                page.route("https://evr-rpc-testnet.evrmorecoin.org/rpc",unavailable)
                page.route("https://mae-index.manticoreassetengine.workers.dev/rpc/test",read_only)
                click("Mainnet")
                click("Testnet")
                click("Sign in")
                login("buyer",buyer)
                page.get_by_text("Retry balance",exact=True).wait_for()
                assert "—" in page.locator(".balance .big").inner_text()
                connected=True
                click("Retry balance")
                page.locator(".balance .provider-link").filter(has_text="Manticore").wait_for()
                assert "tEVR" in page.locator(".balance .big").inner_text()
                assert "174.75" in page.locator(".holding").first.inner_text()
                page.locator(".balance .provider-link").click()
                page.get_by_text("Active",exact=True).wait_for()
                click("Check now")
                page.get_by_text("Active",exact=True).wait_for()
                assert page.evaluate("document.querySelector('dialog').scrollWidth <= document.querySelector('dialog').clientWidth")
                click_close=page.get_by_label("Close",exact=True)
                click_close.click()
                page.locator(".balance .primary").click()
                page.get_by_placeholder("Evrmore address").fill(seller)
                page.get_by_placeholder("0.00").fill("1")
                sign("buyer")
                click("Verify signed transaction")
                assert page.get_by_label("Use only once",exact=True).input_value().startswith("sendrawtransaction ")
                assert not page.get_by_text("Broadcast on Testnet",exact=True).count()
                assert len(submitted)==4
                click_close.click()
                print("PASS  unavailable balance, explicit retry, fallback source, exact lot and Core-only broadcast")
                page.locator(".balance .provider-link").click()
                click("Use Local Core only")
                page.get_by_text("Retry balance",exact=True).wait_for()
                before=(len(public_calls),len(index_calls))
                page.route("http://127.0.0.1:39751/rpc/test",read_only)
                click("Retry balance")
                page.locator(".balance .provider-link").filter(has_text="Local Core").wait_for()
                assert "174.75" in page.locator(".holding").first.inner_text()
                assert (len(public_calls),len(index_calls))==before
                assert local_calls.count("getaddressutxos")==2
                page.unroute("http://127.0.0.1:39751/rpc/test")
                before=(len(public_calls),len(index_calls))
                page.get_by_text("Explore this address",exact=False).first.click()
                page.locator(".ex-status").filter(has_text="Local Core").first.wait_for()
                page.reload()
                page.locator(".ex-status").filter(has_text="Local Core").first.wait_for()
                assert (len(public_calls),len(index_calls))==before
                page.locator(".tools .status").click()
                click("Return to public reads")
                page.locator(".ex-row").first.wait_for()
                assert page.url==origin+"/#explorer/test"
                assert not errors,errors
                print("PASS  Local Core, disconnect, private record reload and return to public registry")
                page.goto(origin+"/#explorer/main/asset/MANTICORE")
                page.get_by_text("Supply at snapshot",exact=True).wait_for()
                assert not page.get_by_text("Create sell offer",exact=True).count()
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
                print("PASS  offline Mainnet snapshot is labeled and has no sell action")
            except Exception:
                print("Browser errors", errors)
                print(page.locator("body").inner_text()[-1450:])
                raise
            finally:
                browser.close()
                server.shutdown()
    finally:
        node.terminate()
        node.wait(timeout=30)

if __name__=="__main__":
    with tempfile.TemporaryDirectory(prefix="mae-ui-") as data:
        main(data)

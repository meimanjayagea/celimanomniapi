"""End-to-end test for the local browser UI. Needs Playwright and Chromium."""
import http.server
import json
import os
import subprocess
import threading
import time
from pathlib import Path
from urllib import error, request

from playwright.sync_api import sync_playwright, expect

calls = []

class DemoHandler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        calls.append(self.path)
        if self.path == "/slow":
            time.sleep(4)
        payload = json.dumps({"path": self.path, "method": "GET", "auth_ok": self.headers.get("Authorization") == "Bearer demo-secret"}).encode()
        self.send_response(200)
        self.send_header("X-Demo", "ok")
        self.end_headers()
        try:
            self.wfile.write(payload)
        except BrokenPipeError:
            pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        data = json.dumps({"body": body, "auth_ok": self.headers.get("Authorization") == "Bearer demo-secret"}).encode()
        self.send_response(201)
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *_):
        pass

def run():
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), DemoHandler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    endpoint = f"http://127.0.0.1:{srv.server_port}"
    app = subprocess.Popen([os.environ.get("CELI_APP", "./CeliOmniAPI"), "-no-open", "-listen", "127.0.0.1:0"], stdout=subprocess.PIPE, text=True)
    try:
        url = app.stdout.readline().strip()
        assert url.startswith("http://127.0.0.1:"), url
        try:
            request.urlopen(request.Request(url+"/api/request",data=b"{}",headers={"Origin":"https://outside.invalid","Content-Type":"application/json"}))
            raise AssertionError("foreign request was accepted")
        except error.HTTPError as e:
            assert e.code == 403
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=os.getenv("CHROMIUM", "/usr/bin/chromium"),args=["--no-sandbox"])
            page = browser.new_page(viewport={"width":1440,"height":900},accept_downloads=True)
            errors = []
            page.on("pageerror",lambda e: errors.append(str(e)))
            page.goto(url)
            expect(page).to_have_title("CeliOmniAPI")
            page.locator("#name").fill("Demo GET")
            page.locator("#url").fill("{{host}}/echo?tag=awal")
            page.get_by_role("button",name="Vars",exact=True).click()
            page.locator("#env").fill("host="+endpoint)
            page.locator("#tabs").get_by_text("Params",exact=True).click()
            page.locator("#params").fill("tag=kedua\nempty=")
            page.locator("#save").click()
            page.locator("#send").click()
            expect(page.locator("#badge")).to_have_text("200 OK")
            expect(page.locator("#output")).to_contain_text("/echo?tag=awal&tag=kedua&empty=")
            page.locator("#headTab").click()
            expect(page.locator("#output")).to_contain_text("X-Demo: ok")
            page.reload()
            expect(page.locator("#name")).to_have_value("Demo GET")
            page.locator("#new").click()
            page.locator("#name").fill("Demo POST")
            page.locator("#method").select_option("POST")
            page.locator("#url").fill(endpoint+"/echo")
            page.locator("#tabs [data-pane=body]").click()
            page.locator("#body").fill('{"demo":true}')
            page.locator("#tabs [data-pane=auth]").click()
            page.locator("#auth").select_option("bearer")
            page.locator("#secret").fill("demo-secret")
            page.locator("#save").click()
            page.locator("#bodyTab").click()
            page.locator("#send").click()
            expect(page.locator("#badge")).to_contain_text("201")
            expect(page.locator("#output")).to_contain_text('"auth_ok": true')
            assert "demo-secret" not in page.evaluate("JSON.stringify(localStorage)")
            with page.expect_download() as event:
                page.locator("#export").click()
            exported=Path(event.value.path()).read_text()
            assert len(json.loads(exported)["requests"]) == 2 and "demo-secret" not in exported
            safe=b"meta {\n  name: Bruno sample\n  type: http\n}\nget {\n  url: http://127.0.0.1/example\n  body: none\n  auth: none\n}\n"
            page.locator("#pick").set_input_files({"name":"example.bru","mimeType":"text/plain","buffer":safe})
            expect(page.locator("#name")).to_have_value("Bruno sample")
            page.locator("#pick").set_input_files({"name":"unsupported.bru","mimeType":"text/plain","buffer":safe+b"script:pre-request {\n  anything\n}\n"})
            expect(page.locator("#notice")).to_contain_text("belum didukung")
            assert len(json.loads(page.evaluate("localStorage.getItem('celi-omniapi.workspace.v2')"))["requests"])==3
            pm={"info":{"name":"Fixtures","schema":"https://schema.getpostman.com/json/collection/v2.1.0/collection.json"},
                "variable":[{"key":"host","value":endpoint},{"key":"loginValue","value":"do-not-import-this-value"}], "item":[
                {"name":"Folder","item":[{"name":"Echo","request":{"method":"GET","url":{"raw":"{{host}}/echo?tag=a&tag=b&empty="}}}]},
                {"name":"Scripted","event":[{"listen":"test","script":{"exec":["ignored"]}}],"request":{"method":"GET","url":endpoint+"/scripted"}},
                {"name":"Bearer folder","auth":{"type":"bearer","bearer":[{"key":"token","value":"{{loginValue}}"}]},"item":[{"name":"Secret","request":{"method":"GET","url":endpoint+"/secret"}}]},
                {"name":"Disabled query","request":{"method":"GET","url":{"raw":endpoint+"/echo?disabled=1","query":[{"key":"disabled","value":"1","disabled":True}]}}}]}
            pm_file={"name":"postman_collection.json","mimeType":"application/json","buffer":json.dumps(pm).encode()}
            page.locator("#pick").set_input_files(pm_file)
            page.locator("#cancelImport").click()
            expect(page.locator("#notice")).to_have_text("Impor dibatalkan.")
            before_import=len(calls)
            page.locator("#pick").set_input_files(pm_file)
            page.locator("#applyImport").click()
            expect(page.locator("#name")).to_have_value("Echo")
            expect(page.locator("#notice")).to_contain_text("Dilewati 2")
            assert len(calls)==before_import
            assert "do-not-import-this-value" not in page.evaluate("JSON.stringify(localStorage)")
            page.locator("#send").click()
            expect(page.locator("#output")).to_contain_text("/echo?tag=a&tag=b&empty=")
            page.locator("#collection").get_by_role("button",name="GET Secret").click()
            before_secret=len(calls)
            page.locator("#send").click()
            expect(page.locator("#notice")).to_contain_text("Isi Bearer token untuk Bearer folder")
            assert len(calls)==before_secret
            page.locator("#tabs [data-pane=auth]").click()
            expect(page.locator("#authSource")).to_contain_text("folder Bearer folder")
            page.locator("#secret").fill("demo-secret")
            page.locator("#send").click()
            expect(page.locator("#output")).to_contain_text('"auth_ok": true')
            assert "demo-secret" not in page.evaluate("JSON.stringify(localStorage)")
            page.locator("#new").click()
            page.locator("#url").fill(endpoint+"/slow")
            page.locator("#send").click()
            expect(page.locator("#send")).to_have_text("Batalkan")
            page.locator("#send").click()
            expect(page.locator("#notice")).to_have_text("Request dibatalkan.")
            page.locator("#timeout").fill("1")
            page.locator("#send").click()
            expect(page.locator("#notice")).to_contain_text("batas waktu")

            page.locator("#new").click()
            page.locator("#name").fill("HTTP fixture")
            page.locator("#folder").fill("Fixtures / HTTP")
            page.locator("#manageEnv").click()
            page.locator("#envName").fill("Lokal")
            page.locator("#envVars").fill("host="+endpoint+"\ntag=profile")
            page.locator("#saveEnv").click()
            page.locator("#url").fill("{{host}}/echo?tag={{tag}}")
            expect(page.locator("#urlVariables")).to_contain_text("{{host}} terisi")
            page.locator("#tabs [data-pane=env]").click()
            page.locator("#env").fill("tag=request")
            page.locator("#tabs [data-pane=assertions]").click()
            page.locator("#assertions").fill('status == 200\nbody.path == "/echo?tag=request"\nbody.missing isDefined')
            page.locator("#save").click()
            expect(page.locator("#collection")).to_contain_text("Fixtures")
            page.locator("#send").click()
            expect(page.locator("#assertTab")).to_have_text("Assert 2/3")
            page.locator("#assertTab").click()
            expect(page.locator("#responseDetails")).to_contain_text("Gagal")
            page.locator("#timelineTab").click()
            expect(page.locator("#responseDetails")).to_contain_text("Byte respons pertama")
            expect(page.locator("#responseDetails")).to_contain_text("Respons selesai")
            page.locator("#tabs [data-pane=raw]").click()
            with page.expect_download() as event:
                page.locator("#downloadHTTP").click()
            snippet = Path(event.value.path()).read_text()
            assert "@tag = request" in snippet and "GET {{host}}/echo?tag={{tag}}" in snippet
            assert "Authorization" not in snippet and endpoint not in snippet
            multi = (snippet+"\n\n### Response headers\nHEAD {{host}}/echo HTTP/1.1").encode()
            page.locator("#pick").set_input_files({"name":"sample.http","mimeType":"text/plain","buffer":multi})
            expect(page.locator("#notice")).to_contain_text("2 request diimpor")
            expect(page.locator("#collection")).to_contain_text("Response headers")
            page.locator("#theme").select_option("light")
            page.reload()
            expect(page.locator("html")).to_have_attribute("data-theme", "light")
            expect(page.locator("#environment option:checked")).to_have_text("Lokal")
            page.set_viewport_size({"width":390,"height":844})
            assert page.evaluate("document.documentElement.scrollWidth <= 390")
            assert not errors, errors
            browser.close()
        print("LULUS: GET, POST/Auth, query duplikat, header respons, simpan/buka ulang, ekspor tanpa token, impor .bru/Postman, tolak skrip, cancel, timeout, origin, dan layout 390px.")
    finally:
        app.terminate()
        app.wait(timeout=5)
        srv.shutdown()
if __name__=="__main__":
    run()

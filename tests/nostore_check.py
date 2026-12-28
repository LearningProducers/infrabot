#!/usr/bin/env python3
"""nostore_check.py: every response serve.py sends carries
Cache-Control: no-store (infrabot v0.5.3) and the two frame headers,
X-Frame-Options: DENY and Content-Security-Policy: frame-ancestors 'none'
(v0.23.16).

Starts the REAL serve.py handler (imported, never re-implemented) on an
ephemeral loopback port with LPI_STATE_DIR and LPI_EXPORT_DIR pointed at a
throwaway temp directory, so nothing here reads or writes the real
state, exports or heartbeat. Asks for every kind of answer the server has
(the static file, whole, unchanged and headers only; the JSON paths, read,
saved, behind and damaged; the exports; the heartbeat; each refusal; a
method it does not know; a request it cannot take in) and fails on any of them
arriving without one of the headers, or with one twice. Stdlib only; the
repo is public and the check carries no names.

Run from the repo root:   python3 tests/nostore_check.py
Optional first argument: a path to a different serve.py to measure.
Exit 0 on pass, 1 on any failure.
"""
import http.client
import importlib.util
import json
import os
import pathlib
import sys
import tempfile
import threading

here = pathlib.Path(__file__).resolve().parent
serve_path = pathlib.Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else here.parent / "serve.py"
tmp = tempfile.mkdtemp(prefix="infrabot-nostore-")
os.environ["LPI_STATE_DIR"] = os.path.join(tmp, "state")
os.environ["LPI_EXPORT_DIR"] = os.path.join(tmp, "exports")

spec = importlib.util.spec_from_file_location("serve_under_test", str(serve_path))
serve = importlib.util.module_from_spec(spec)
spec.loader.exec_module(serve)
# Quiet the handler's per-request log line: the verdict lines below are the output.
serve.InfrabotHandler.log_message = lambda *args, **kwargs: None

httpd = serve.LoopbackOnlyServer(("127.0.0.1", 0), serve.InfrabotHandler)
port = httpd.server_address[1]
threading.Thread(target=httpd.serve_forever, daemon=True).start()

failures = []
HEADERS = [("Cache-Control", "no-store"), ("X-Frame-Options", "DENY"), ("Content-Security-Policy", "frame-ancestors 'none'")]
HERE = "127.0.0.1:%d" % port
JSON = {"Content-Type": "application/json"}

def fetch(method, path, headers, body):
    c = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
    try:
        c.putrequest(method, path, skip_host=True)
        c.putheader("Host", headers.get("Host", HERE))
        for k, v in headers.items():
            if k != "Host":
                c.putheader(k, v)
        if body is not None:
            c.putheader("Content-Length", str(len(body)))
        c.endheaders(body)
        r = c.getresponse()
        r.read()  # drain the body so the server never sees a broken pipe
        return r.status, r.headers
    finally:
        c.close()

def expect(label, path, want_status, method="GET", headers=None, body=None):
    status, got = fetch(method, path, headers or {}, body)
    missing = ["%s: %s" % (k, got.get_all(k)) for k, v in HEADERS if got.get_all(k) != [v]]
    ok = status == want_status and not missing
    print("%s %s: HTTP %d%s" % ("PASS" if ok else "FAIL", label, status, "" if not missing else ", " + ", ".join(missing)))
    if not ok:
        failures.append(label)
    return got

STATE, EXPORT, BEAT = serve.STATE_ENDPOINT_PATH, "/export", serve.HEARTBEAT_ENDPOINT_PATH
def save(rev):
    return json.dumps({"baseRev": rev, "state": {"comms": [], "network": []}}).encode()

page = expect("static file (infrabot.html)", "/infrabot.html", 200)
expect("static file, headers only", "/infrabot.html", 200, "HEAD")
expect("static file, unchanged", "/infrabot.html", 304, headers={"If-Modified-Since": page["Last-Modified"]})
expect("JSON path (/state with no file)", STATE, 404)
expect("a save", STATE, 200, "POST", JSON, save(0))
expect("a save on a stale base", STATE, 409, "POST", JSON, save(0))
expect("a save that is not JSON", STATE, 415, "POST", {"Content-Type": "text/plain"}, save(1))
expect("a save the server cannot read", STATE, 400, "POST", JSON, b"{")
expect("the state file", STATE, 200)
expect("the state file, headers only", STATE, 200, "HEAD")
expect("an export", EXPORT, 200, "POST", JSON, save(0)[len('{"baseRev": 0, "state": '):-1])
expect("the heartbeat", BEAT, 200, "POST")
expect("another host name", "/infrabot.html", 403, headers={"Host": "other.invalid"})
expect("a post from another page", STATE, 403, "POST", dict(JSON, Origin="http://other.invalid"), save(1))
expect("a post to no path", "/no-such-path", 404, "POST", JSON, b"{}")
expect("a method it does not know", STATE, 501, "PUT", JSON, b"{}")
expect("404 path", "/no-such-file-%d.txt" % port, 404)
expect("a request it cannot take in", "/infrabot.html", 431, headers={"X-Row-%d" % i: "x" for i in range(120)})
(pathlib.Path(os.environ["LPI_STATE_DIR"]) / "infrabot_state.json").write_text("{ not whole", encoding="utf-8")
expect("a damaged state file, read", STATE, 500)
expect("a damaged state file, saved to", STATE, 500, "POST", JSON, save(1))
httpd.shutdown()

if failures:
    print("nostore_check: FAIL (%d failure(s))" % len(failures))
    sys.exit(1)
print("nostore_check: PASS (%s)" % serve_path)

#!/usr/bin/env python3
"""files_check.py: serve.py hands out the page, the dossier and the state.

Runs a copy of the REAL serve.py from a fixture folder laid out like a used
clone (an invented page, a dossier, a tracker, a state folder, exports, tests
and a git folder), each file carrying its own marker, on a spare loopback port.

What it pins: the page, with or without a query; the dossier when it is there
and a 404 when it is not; the state at /state; HEAD with no body; and one same
404 for every other path, whether a file sits there or not.

Run from the repo root:   python3 tests/files_check.py
Optional first argument: a path to a different serve.py to measure.
Exit 0 on pass, 1 on any failure.
"""
import http.client
import importlib.util
import json
import os
import pathlib
import shutil
import sys
import tempfile
import threading

here = pathlib.Path(__file__).resolve().parent
serve_path = pathlib.Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else here.parent / "serve.py"
root = pathlib.Path(tempfile.mkdtemp(prefix="infrabot-files-"))
STATE = json.dumps({"rev": 7, "comms": [], "network": [], "note": "marker-state"})
FILES = {"infrabot.html": "<!DOCTYPE html><title>marker-page</title>", "dossier.txt": "marker-dossier", "tracker.csv": "marker-tracker",
         "state/infrabot_state.json": STATE, "state/heartbeat": "marker-heartbeat", "state/backups/one.json": "marker-backup",
         "exports/infrabot_state_2026-01-02.json": "marker-export", "tests/a_check.js": "marker-test", ".git/config": "marker-git"}
for name, text in FILES.items():
    (root / name).parent.mkdir(parents=True, exist_ok=True)
    (root / name).write_text(text)
shutil.copy(str(serve_path), str(root / "serve.py"))
os.environ.pop("LPI_STATE_DIR", None)
os.environ.pop("LPI_EXPORT_DIR", None)
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("serve_under_test", str(root / "serve.py"))
serve = importlib.util.module_from_spec(spec)
spec.loader.exec_module(serve)
serve.InfrabotHandler.log_message = lambda *args, **kwargs: None
httpd = serve.LoopbackOnlyServer(("127.0.0.1", 0), serve.InfrabotHandler)
PORT = httpd.server_address[1]
threading.Thread(target=httpd.serve_forever, daemon=True).start()
checks = 0
failures = []


def check(name, ok, detail=""):
    global checks
    checks += 1
    print("%s  %s%s" % ("PASS" if ok else "FAIL", name, "" if ok else "  [%s]" % str(detail)[:240]))
    if not ok:
        failures.append(name)


def ask(method, path):
    c = http.client.HTTPConnection("127.0.0.1", PORT, timeout=10)
    try:
        c.request(method, path)
        r = c.getresponse()
        return r.status, r.headers, r.read()
    finally:
        c.close()


absent = ask("GET", "/no-such-file.txt")
check("N1 a path with nothing there is a 404", absent[0] == 404, absent[0])


def same_404(name, path):
    got = ask("GET", path)
    drop = lambda h: sorted((k, v) for k, v in h.items() if k != "Date")
    check(name + " " + path, got[0] == 404 and got[2] == absent[2] and drop(got[1]) == drop(absent[1]) and b"marker" not in got[2], (got[0], got[2][:120]))
    head = ask("HEAD", path)
    check(name + " " + path + ", HEAD", head[0] == 404 and head[2] == b"", head[0])


for path in ("/", "/state/", "/state/infrabot_state.json", "/state/heartbeat", "/state/backups/", "/state/backups/one.json", "/exports/",
             "/exports/infrabot_state_2026-01-02.json", "/tracker.csv", "/serve.py", "/tests", "/tests/", "/tests/a_check.js", "/.git/config", "//serve.py", "//tests/a_check.js"):
    same_404("N2 the one 404:", path)
for path in ("/INFRABOT.HTML", "/./infrabot.html", "/tests/../infrabot.html", "/%69nfrabot.html", "/infrabot.html/", "infrabot.html", "/Dossier.txt"):
    same_404("N3 another spelling is not the page:", path)

for path in ("/infrabot.html", "/infrabot.html?v=1", "/infrabot.html#top"):
    status, headers, body = ask("GET", path)
    check("Y1 the page at " + path, status == 200 and body.decode() == FILES["infrabot.html"] and headers.get("Content-Type", "").startswith("text/html"), (status, body[:80]))
status, headers, body = ask("HEAD", "/infrabot.html")
check("Y2 HEAD on the page: its size, no body", status == 200 and body == b"" and headers.get("Content-Length") == str(len(FILES["infrabot.html"])), (status, dict(headers)))
status, _, body = ask("GET", "/dossier.txt")
check("Y3 the dossier when it is there", status == 200 and body == b"marker-dossier", (status, body[:80]))
status, _, body = ask("GET", "/state")
check("Y4 the state, not the folder of that name", status == 200 and body.decode() == STATE, (status, body[:80]))
(root / "dossier.txt").unlink()
same_404("Y5 the dossier when it is not there:", "/dossier.txt")

httpd.shutdown()
httpd.server_close()
shutil.rmtree(root, ignore_errors=True)
print("files_check: %s (%d checks, %d failure(s))" % ("FAIL" if failures else "PASS", checks, len(failures)))
sys.exit(1 if failures else 0)

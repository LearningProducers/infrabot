#!/usr/bin/env python3
"""state_file_check.py: a state file that cannot be read is kept, and said.

Starts the REAL serve.py handler (imported, never re-implemented) on a spare
loopback port with LPI_STATE_DIR in a throwaway directory, and puts one state
file after another in it. Invented records only.

What it pins: a file that is not a whole state answers 500 and says why, to a
read and to a save; the file stays byte for byte; one copy of it is kept under
backups/, named by its content, however often it is asked for; a file this
server may not open is not replaced. No file at all is a 404 and the first
save starts revision 1, and a whole file with no rev still reads and saves.

Run from the repo root:   python3 tests/state_file_check.py
Optional first argument: a path to a different serve.py to measure.
Exit 0 on pass, 1 on any failure.
"""
import hashlib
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
tmp = pathlib.Path(tempfile.mkdtemp(prefix="infrabot-state-file-"))
os.environ["LPI_STATE_DIR"] = str(tmp / "state")
os.environ["LPI_EXPORT_DIR"] = str(tmp / "exports")
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("serve_under_test", str(serve_path))
serve = importlib.util.module_from_spec(spec)
spec.loader.exec_module(serve)
said = []
serve.InfrabotHandler.log_message = lambda self, fmt, *args: said.append(fmt % args)
httpd = serve.LoopbackOnlyServer(("127.0.0.1", 0), serve.InfrabotHandler)
httpd.handle_error = lambda *args: None  # a dropped connection is read as no answer below
PORT = httpd.server_address[1]
threading.Thread(target=httpd.serve_forever, daemon=True).start()

STATE = tmp / "state" / "infrabot_state.json"
BACKUPS = tmp / "state" / "backups"
checks = 0
failures = []


def check(name, ok, detail=""):
    global checks
    checks += 1
    print("%s  %s%s" % ("PASS" if ok else "FAIL", name, "" if ok else "  [%s]" % str(detail)[:240]))
    if not ok:
        failures.append(name)


def ask(method, body=None):
    c = http.client.HTTPConnection("127.0.0.1", PORT, timeout=10)
    try:
        c.request(method, "/state", body, {"Content-Type": "application/json"} if body else {})
        r = c.getresponse()
        text = r.read()
        try:
            return r.status, json.loads(text)
        except ValueError:
            return r.status, {}
    except (OSError, http.client.HTTPException) as e:
        return None, {"error": repr(e)}
    finally:
        c.close()


def save(base):
    return ask("POST", json.dumps({"baseRev": base, "state": {"comms": [], "network": [{"id": "p1", "name": "Fixture Sample"}]}}).encode())


def copies():
    return {p.name: p.read_bytes() for p in BACKUPS.glob("*damaged*")} if BACKUPS.is_dir() else {}


status, body = ask("GET")
check("N1 no file: 404 with rev 0", status == 404 and body.get("rev") == 0, (status, body))
status, body = save(0)
check("N2 then a save on base 0 starts revision 1, with no backup", status == 200 and body == {"rev": 1} and not BACKUPS.exists(), (status, body))
whole = STATE.read_bytes()

SHAPES = [("half a file", whole[:len(whole) // 2]), ("an empty file", b""), ("a list", b"[]"), ("a number", b"5"), ("a word", b'"word"'), ("null", b"null"),
          ("an empty object", b"{}"), ("no network list", b'{"rev": 3, "comms": [], "network": 7}'), ("no comms list", b'{"rev": 3, "network": []}'),
          ("bytes that are not text", b"\xff\xfe\x00{"), ("lists too deep to read", b"[" * 200000)]
for n, (label, raw) in enumerate(SHAPES, 1):
    STATE.write_bytes(raw)
    name = "infrabot_state.damaged-" + hashlib.sha256(raw).hexdigest()[:12]
    status, body = ask("GET")
    check("D1 %s: a read answers 500 and says why" % label, status == 500 and body.get("damaged") is True and body.get("why") and body.get("kept") == name, (status, body))
    status, body = save(0)
    check("D2 %s: a save answers 500 and the file is as it was" % label, status == 500 and body.get("damaged") is True and STATE.read_bytes() == raw, (status, body))
    ask("GET")
    save(0)
    kept = copies()
    check("D3 %s: one copy is kept, equal to the file" % label, len(kept) == n and kept.get(name) == raw, sorted(kept))
check("D4 the log names each one once", len([s for s in said if "damaged-" in s]) == len(SHAPES), len(said))

STATE.write_bytes(whole)
if os.geteuid() != 0:
    STATE.chmod(0)
    got = [ask("GET"), save(0), save(1)]
    STATE.chmod(0o600)
    check("U1 a file this server may not open: 500 each time, and it is not replaced", [s for s, _ in got] == [500] * 3 and STATE.read_bytes() == whole, got)

for label, rev in (("no rev", None), ("a rev that is true", True), ("a rev below zero", -4)):
    book = {"comms": [], "network": [], "note": label}
    if rev is not None:
        book["rev"] = rev
    raw = json.dumps(book).encode()
    STATE.write_bytes(raw)
    before = len(list(BACKUPS.glob("*.json")))
    status, body = ask("GET")
    check("G1 a whole file with %s reads" % label, status == 200 and body == book, (status, body))
    status, body = save(0)
    check("G2 a whole file with %s: a save on base 0 lands, with a backup" % label, status == 200 and body == {"rev": 1} and len(list(BACKUPS.glob("*.json"))) == before + 1, (status, body))

httpd.shutdown()
httpd.server_close()
shutil.rmtree(tmp, ignore_errors=True)
print("state_file_check: %s (%d checks, %d failure(s))" % ("FAIL" if failures else "PASS", checks, len(failures)))
sys.exit(1 if failures else 0)

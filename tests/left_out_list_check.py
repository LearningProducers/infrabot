#!/usr/bin/env python3
"""left_out_list_check.py: a list a save leaves out stays as the file has it.

Starts the REAL serve.py handler (imported, never re-implemented) on a spare
loopback port with LPI_STATE_DIR in a throwaway directory. Invented records
only; the real state is never touched.

What it pins: a save that does not carry the rooms, the artifacts, the calls
or the blocked hosts leaves each as the file has it, and takes everything else
it carries; a list that is there and empty means empty; a list the file has
never had is not made up; the backup still holds the bytes from before; and a
host one page blocked is there after a program and another page have saved.

Run from the repo root:   python3 tests/left_out_list_check.py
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
tmp = pathlib.Path(tempfile.mkdtemp(prefix="infrabot-left-out-"))
os.environ["LPI_STATE_DIR"] = str(tmp / "state")
os.environ["LPI_EXPORT_DIR"] = str(tmp / "exports")
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("serve_under_test", str(serve_path))
serve = importlib.util.module_from_spec(spec)
spec.loader.exec_module(serve)
serve.InfrabotHandler.log_message = lambda *args, **kwargs: None
httpd = serve.LoopbackOnlyServer(("127.0.0.1", 0), serve.InfrabotHandler)
PORT = httpd.server_address[1]
threading.Thread(target=httpd.serve_forever, daemon=True).start()
STATE = tmp / "state" / "infrabot_state.json"
checks = 0
failures = []


def check(name, ok, detail=""):
    global checks
    checks += 1
    print("%s  %s%s" % ("PASS" if ok else "FAIL", name, "" if ok else "  [%s]" % str(detail)[:240]))
    if not ok:
        failures.append(name)


def ask(method, obj=None):
    c = http.client.HTTPConnection("127.0.0.1", PORT, timeout=10)
    try:
        c.request(method, "/state", None if obj is None else json.dumps(obj).encode(), {} if obj is None else {"Content-Type": "application/json"})
        r = c.getresponse()
        return r.status, json.loads(r.read())
    finally:
        c.close()


def save(state):
    """The state, saved on the file's own revision; -> the file after it."""
    status, now = ask("GET")
    status, body = ask("POST", {"baseRev": now["rev"], "state": state})
    if status != 200:
        raise SystemExit("left_out_list_check: a save was told %s %s" % (status, body))
    return json.loads(STATE.read_text())


LISTS = ("events", "artifacts", "calls", "blockedHosts")


def full():
    return dict({"schemaVersion": 3, "comms": [{"id": "k1"}], "network": [{"id": "p1"}]}, **{name: [{"id": name + "1"}, {"id": name + "2"}] for name in LISTS})


for name in LISTS:
    save(full())
    before = STATE.read_bytes()
    kept = {p.name for p in (tmp / "state" / "backups").glob("*")}
    state = full()
    del state[name]
    state["comms"] = [{"id": "k1", "title": "new"}]
    now = save(state)
    new = [p.read_bytes() for p in (tmp / "state" / "backups").glob("*") if p.name not in kept]
    check("K1 %s left out: they stay, the rest is as sent, and the backup holds what was there" % name,
          now.get(name) == full()[name] and now["comms"] == state["comms"] and all(now[o] == state[o] for o in LISTS if o != name) and new == [before], now.get(name))
    save(full())
    state = full()
    state[name] = None
    check("K2 %s sent as null: they stay" % name, save(state).get(name) == full()[name], json.loads(STATE.read_text()).get(name))
    save(full())
    state = full()
    state[name] = []
    check("K3 %s there and empty: they are emptied" % name, save(state)[name] == [])
    state = full()
    state[name] = [{"id": "other"}]
    check("K4 %s there with other rows: the rows sent" % name, save(state)[name] == [{"id": "other"}])

STATE.unlink()
now = save({"comms": [], "network": []})
check("N1 a list the file never had is not made up", now == {"comms": [], "network": [], "rev": 1}, now)
now = save({"comms": [], "network": [], "note": "x"})
now = save({"comms": [], "network": []})
check("N2 a word or a number left out is left out", "note" not in now, now)

# One page blocks a host; a program saves without that list; another page, whose book is older, saves what it reads.
save(dict(full(), blockedHosts=[]))
older = full()
older["blockedHosts"] = []
save(dict(full(), blockedHosts=[{"id": "b9", "name": "Blocked Collective"}]))
program = full()
del program["blockedHosts"]
save(program)
_, read = ask("GET")
read.pop("rev")
hosts = {b["id"]: b for b in older["blockedHosts"] + read.get("blockedHosts", [])}
now = save(dict(older, blockedHosts=list(hosts.values())))
check("P1 the host one page blocked is there after a program and an older page have saved", [b["id"] for b in now["blockedHosts"]] == ["b9"], now["blockedHosts"])

httpd.shutdown()
httpd.server_close()
shutil.rmtree(tmp, ignore_errors=True)
print("left_out_list_check: %s (%d checks, %d failure(s))" % ("FAIL" if failures else "PASS", checks, len(failures)))
sys.exit(1 if failures else 0)

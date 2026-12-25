#!/usr/bin/env python3
"""one_save_check.py: serve.py takes one save at a time, whole.

Starts the REAL serve.py handler (imported, never re-implemented) on a spare
loopback port with LPI_STATE_DIR and LPI_EXPORT_DIR in a throwaway directory.
Invented records only; the real state and exports are never touched.

What it pins: two saves on one base, let go together, fifty times: one lands,
the other is told the current revision, the file is the winner's, and one
backup holds the bytes that were there before; the lock file every writer on
this machine takes (infrabot_state.lock, flock) makes a save wait, and a save
that waited too long is told so and writes nothing; a file at another writer's
temporary name is left alone; a save that cannot finish leaves the state as it
was and no temporary file; two exports at once leave one of them, whole; and
one server still takes one save at a time where Python has no flock.

Run from the repo root:   python3 tests/one_save_check.py
Optional first argument: a path to a different serve.py to measure.
Exit 0 on pass, 1 on any failure.
"""
import http.client
import importlib.util
import json
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile
import threading
import time

here = pathlib.Path(__file__).resolve().parent
serve_path = pathlib.Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else here.parent / "serve.py"
tmp = pathlib.Path(tempfile.mkdtemp(prefix="infrabot-one-save-"))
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
BACKUPS = tmp / "state" / "backups"
ROUNDS = 50
checks = 0
failures = []


def check(name, ok, detail=""):
    global checks
    checks += 1
    print("%s  %s%s" % ("PASS" if ok else "FAIL", name, "" if ok else "  [%s]" % str(detail)[:240]))
    if not ok:
        failures.append(name)


def post(path, obj):
    c = http.client.HTTPConnection("127.0.0.1", PORT, timeout=20)
    try:
        c.request("POST", path, json.dumps(obj).encode(), {"Content-Type": "application/json"})
        r = c.getresponse()
        body = r.read()
        try:
            return r.status, json.loads(body)
        except ValueError:
            return r.status, {}
    except (OSError, http.client.HTTPException) as e:
        return None, {"error": repr(e)}
    finally:
        c.close()


def save(base, note):
    return post("/state", {"baseRev": base, "state": {"comms": [{"id": "k1", "title": note}], "network": [], "pad": note * 400}})


def together(*calls):
    """Every call let go at one moment; their answers, in order."""
    gate = threading.Barrier(len(calls))
    out = [None] * len(calls)

    def go(i, call):
        gate.wait()
        out[i] = call()
    threads = [threading.Thread(target=go, args=(i, c)) for i, c in enumerate(calls)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    return out


def backups():
    return {p.name: p.read_bytes() for p in BACKUPS.glob("*")} if BACKUPS.is_dir() else {}


def strays():
    return sorted(p.name for p in tmp.rglob("*.tmp"))


def whole():
    """The state file as an object, or None when it is not one."""
    try:
        return json.loads(STATE.read_bytes())
    except ValueError:
        return None


def rounds(label, count):
    bad = []
    for n in range(count):
        if whole() is None:  # a round that broke the file does not end the rounds
            STATE.write_text(json.dumps({"rev": 1, "comms": [], "network": []}))
        before, kept = STATE.read_bytes(), backups()
        base = json.loads(before)["rev"]
        notes = ["%s %d left " % (label, n), "%s %d right " % (label, n)]
        got = together(lambda: save(base, notes[0]), lambda: save(base, notes[1]))
        why = []
        if sorted(str(s) for s, _ in got) != ["200", "409"]:
            why.append("answers %s" % [s for s, _ in got])
        else:
            winner = notes[[s for s, _ in got].index(200)]
            told = [b.get("rev") for s, b in got if s == 409][0]
            now = whole() or {"comms": [{"title": "not whole"}], "rev": None}
            new = [v for k, v in backups().items() if k not in kept]
            if now["comms"][0]["title"] != winner or now["rev"] != base + 1:
                why.append("the file is not the winner's")
            if told != base + 1:
                why.append("the other was told %s" % told)
            if new != [before]:
                why.append("%d new backups" % len(new))
        if strays():
            why.append("left %s" % strays())
        if why:
            bad.append("round %d: %s" % (n, "; ".join(why)))
    return bad


check("S0 the first save starts revision 1", save(0, "first")[0] == 200)
bad = rounds("Race", ROUNDS)
check("S1 two saves on one base, %d rounds: one lands, one is told, one backup" % ROUNDS, not bad, "%d of %d: %s" % (len(bad), ROUNDS, bad[:1]))

if whole() is None:
    STATE.write_text(json.dumps({"rev": 1, "comms": [], "network": []}))

# The lock as every other writer on this machine takes it.
HOLD = "import fcntl,os,sys\nfd=os.open(sys.argv[1],os.O_RDWR|os.O_CREAT,0o600)\nfcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)\nprint('held',flush=True)\nsys.stdin.readline()\n"


def hold():
    p = subprocess.Popen([sys.executable, "-c", HOLD, str(tmp / "state" / "infrabot_state.lock")], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
    if p.stdout.readline().strip() != "held":
        raise SystemExit("one_save_check: the lock could not be taken by a second program")
    return p


def release(p):
    p.communicate("\n", timeout=10)


rev = json.loads(STATE.read_text())["rev"]
before = STATE.read_bytes()
holder = hold()
got = []
waiting = threading.Thread(target=lambda: got.append(save(rev, "waited")))
waiting.start()
time.sleep(0.5)
check("L1 while another program holds the lock, a save waits and the file is as it was", waiting.is_alive() and STATE.read_bytes() == before, got)
release(holder)
waiting.join(10)
check("L2 the lock let go, the save lands", got and got[0][0] == 200 and json.loads(STATE.read_text())["comms"][0]["title"] == "waited", got)

rev = json.loads(STATE.read_text())["rev"]
before, kept = STATE.read_bytes(), backups()
usual = getattr(serve, "STATE_LOCK_WAIT_S", None)
serve.STATE_LOCK_WAIT_S = 0.3
holder = hold()
status, body = save(rev, "too late")
check("L3 a save that waited too long is told so, with the revision, and writes nothing",
      status == 409 and body == {"error": "state busy", "rev": rev} and STATE.read_bytes() == before and backups() == kept and not strays(), (status, body))
release(holder)
serve.STATE_LOCK_WAIT_S = usual
check("L4 the usual wait is 5 seconds", usual == 5, usual)
check("L5 the next save on the same base lands", save(json.loads(STATE.read_text())["rev"], "after")[0] == 200)

other = STATE.with_name("infrabot_state.json.tmp")
other.write_text("another writer's file")
status, _ = save(json.loads(STATE.read_text())["rev"], "beside it")
check("W1 a file at another writer's temporary name is left as it was", status == 200 and other.exists() and other.read_text() == "another writer's file", status)
if other.exists():
    other.unlink()

real_replace = os.replace


def failing(src, dst, *a, **k):
    if pathlib.Path(dst) == STATE:
        raise OSError("no room")
    return real_replace(src, dst, *a, **k)


before = STATE.read_bytes()
serve.os.replace = failing
status, _ = save(json.loads(before)["rev"], "cannot finish")
serve.os.replace = real_replace
check("W2 a save that cannot finish answers 500, the state is as it was, no temporary file stays", status == 500 and STATE.read_bytes() == before and not strays(), (status, strays()))
for p in tmp.rglob("*.tmp"):
    p.unlink()

bad = []
for n in range(ROUNDS):
    books = [{"comms": [], "network": [], "note": side * size} for side, size in (("a", 900000), ("b", 300000))]
    got = together(lambda: post("/export", books[0]), lambda: post("/export", books[1]))
    text = next((tmp / "exports").glob("infrabot_state_*.json")).read_bytes()
    if [s for s, _ in got] != [200, 200] or text not in [json.dumps(b).encode() for b in books] or strays():
        bad.append("round %d: %s, %d bytes, left %s" % (n, [s for s, _ in got], len(text), strays()))
check("E1 two exports at once, %d rounds: both answered, the file is one of them, whole" % ROUNDS, not bad, "%d of %d: %s" % (len(bad), ROUNDS, bad[:1]))

had = getattr(serve, "fcntl", None)
serve.fcntl = None
bad = rounds("No flock", 10)
serve.fcntl = had
check("S2 where Python has no flock, one server still takes one save at a time, 10 rounds", not bad, "%d of 10: %s" % (len(bad), bad[:1]))

httpd.shutdown()
httpd.server_close()
shutil.rmtree(tmp, ignore_errors=True)
print("one_save_check: %s (%d checks, %d failure(s))" % ("FAIL" if failures else "PASS", checks, len(failures)))
sys.exit(1 if failures else 0)

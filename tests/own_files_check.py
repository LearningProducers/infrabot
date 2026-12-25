#!/usr/bin/env python3
"""own_files_check.py: each file the server keeps is its own.

Imports the REAL serve.py (never re-implemented) with LPI_STATE_DIR in a
throwaway folder and runs its handler on a spare loopback port. The PID and the
log are written through their functions; no detached server is started.

What it pins: the heartbeat, the PID, the log, the lock, the state and the
backups are the server's own. The heartbeat and the PID are written whole, as
the state is; anything else at one of the names is refused by name and left as
it was. The state folder is settled once at the start. A plain folder with
files from before works as it did, and each beat renews the heartbeat's time.

Run from the repo root:   python3 tests/own_files_check.py
Optional first argument: a path to a different serve.py to measure.
Exit 0 on pass, 1 on any failure.
"""
import contextlib
import http.client
import importlib.util
import io
import json
import os
import pathlib
import shutil
import sys
import tempfile
import threading
import time

here = pathlib.Path(__file__).resolve().parent
serve_path = pathlib.Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else here.parent / "serve.py"
tmp = pathlib.Path(tempfile.mkdtemp(prefix="infrabot-own-files-")).resolve()
sys.dont_write_bytecode = True
checks = 0
failures = []
servers = []


def check(name, ok, detail=""):
    global checks
    checks += 1
    print("%s  %s%s" % ("PASS" if ok else "FAIL", name, "" if ok else "  [%s]" % str(detail)[:260]))
    if not ok:
        failures.append(name)


class Case:
    """One server of its own, its state folder, and a folder beside it."""
    def __init__(self, name, state=None):
        self.dir = tmp / name
        self.away = self.dir / "elsewhere"
        self.away.mkdir(parents=True)
        self.state = state or self.dir / "state"
        if state is None:
            self.state.mkdir()
        os.environ["LPI_STATE_DIR"] = str(self.state)
        os.environ["LPI_EXPORT_DIR"] = str(self.dir / "exports")
        spec = importlib.util.spec_from_file_location("serve_" + name, str(serve_path))
        self.serve = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.serve)
        self.serve.InfrabotHandler.log_message = lambda *a, **k: None
        self.serve.STATE_LOCK_WAIT_S = 0.3

    def start(self):
        httpd = self.serve.LoopbackOnlyServer(("127.0.0.1", 0), self.serve.InfrabotHandler)
        httpd.handle_error = lambda *a: None
        self.port = httpd.server_address[1]
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        servers.append(httpd)
        return self

    def point(self, name, text="someone else's words"):
        """NAME in the state folder is not the server's own; -> the file it stands for."""
        there = self.away / name
        if text is not None:
            there.write_text(text)
        (self.state / name).symlink_to(there)
        return there

    def ask(self, method, path, obj=None):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        try:
            c.request(method, path, None if obj is None else json.dumps(obj).encode(), {} if obj is None else {"Content-Type": "application/json"})
            r = c.getresponse()
            return r.status, r.read()
        except (OSError, http.client.HTTPException) as e:
            return None, repr(e).encode()
        finally:
            c.close()

    def save(self, base):
        return self.ask("POST", "/state", {"baseRev": base, "state": {"comms": [], "network": [], "note": "base %d" % base}})

    def files(self):
        return {str(p.relative_to(self.dir)): p.read_bytes() for p in sorted(self.dir.rglob("*")) if p.is_file() and not p.is_symlink()}


# --- the heartbeat -------------------------------------------------------------
c = Case("heartbeat").start()
there = c.point("heartbeat")
status, _ = c.ask("POST", "/heartbeat")
beat = c.state / "heartbeat"
check("B1 the beat is the server's own file",
      status == 200 and there.read_text() == "someone else's words" and beat.is_file() and not beat.is_symlink(), (status, there.read_text()[:60]))
os.utime(str(beat), (1, 1))
status, _ = c.ask("POST", "/heartbeat")
check("B2 each beat renews the file's time, and leaves nothing beside it", status == 200 and abs(beat.stat().st_mtime - time.time()) < 30 and [p.name for p in c.state.iterdir()] == ["heartbeat"],
      (beat.stat().st_mtime, [p.name for p in c.state.iterdir()]))

# --- the PID -------------------------------------------------------------------
c = Case("pid")
there = c.point("serve.pid")
write = getattr(c.serve, "write_pid_file", None)
if write:
    write(4321)
else:
    c.serve.SERVE_PID_FILE.write_text("4321\n", encoding="utf-8")  # what the server did before it had the function
check("P1 the PID is the server's own file, and reads back", there.read_text() == "someone else's words" and not (c.state / "serve.pid").is_symlink() and c.serve.read_pid_file() == 4321, there.read_text())

# --- the log --------------------------------------------------------------------
c = Case("log")
there = c.point("serve.log")


def open_log(serve):
    if hasattr(serve, "open_log"):
        return serve.open_log()
    return os.open(str(serve.SERVE_LOG_FILE), os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o644)


try:
    fd = open_log(c.serve)
    os.write(fd, b"a line\n")
    os.close(fd)
    said = "opened"
except OSError as e:
    said = str(e)
check("L1 a log that is not the server's own is refused by name", "serve.log" in said and there.read_text() == "someone else's words", (said, there.read_text()))
if hasattr(c.serve, "open_log"):  # only a server that refuses is asked to start here
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        code = c.serve.detach()
    check("L2 and the start says so and starts nothing", code == 1 and "serve.log" in out.getvalue() and not (c.state / "serve.pid").exists(), (code, out.getvalue()))
else:
    check("L2 and the start says so and starts nothing", False, "no function to ask")

# --- the lock ---------------------------------------------------------------------
for label, text in (("a file", "someone else's words"), ("nothing yet", None)):
    c = Case("lock_" + label.replace(" ", "_")).start()
    check("K0 a first save", c.save(0)[0] == 200)
    (c.state / "infrabot_state.lock").unlink() if (c.state / "infrabot_state.lock").exists() else None
    there = c.point("infrabot_state.lock", text)
    before = c.files()
    status, body = c.save(1)
    check("K1 a lock that is not the server's own, %s there: the save is refused by name, nothing written" % label, status == 500 and b"infrabot_state.lock" in body and c.files() == before, (status, body[-200:], sorted(set(c.files()) ^ set(before))))

# --- the backups folder --------------------------------------------------------------
c = Case("backups").start()
c.save(0)
(c.state / "backups").symlink_to(c.away, target_is_directory=True)
before = c.files()
status, body = c.save(1)
check("F1 a backups folder that is not the server's own: the save is refused by name, nothing written", status == 500 and b"backups" in body and c.files() == before, (status, sorted(set(c.files()) ^ set(before))))
(c.state / "infrabot_state.json").write_text("half a fi")
before = c.files()
status, body = c.ask("GET", "/state")
check("F2 no copy is kept there either", status == 500 and json.loads(body).get("kept") is None and c.files() == before, (status, body[:200]))
c = Case("backups_first").start()
(c.state / "backups").symlink_to(c.away, target_is_directory=True)
status, _ = c.save(0)
check("F3 the same for the first save of all", status == 500 and not (c.state / "infrabot_state.json").exists(), status)

# --- the state file ----------------------------------------------------------------------
c = Case("state").start()
there = c.point("infrabot_state.json", "words that are not a state")
before = c.files()
status, body = c.ask("GET", "/state")
check("S1 a state file that is not the server's own is refused by name", status == 500 and json.loads(body).get("kept") is None and b"link" in body and c.files() == before, (status, body[:200], sorted(set(c.files()) ^ set(before))))
status, _ = c.save(0)
after = c.files()
after.pop("state/infrabot_state.lock", None)  # the lock is taken before the file is judged
check("S2 nor replaced", status == 500 and after == before and (c.state / "infrabot_state.json").is_symlink(), status)

# --- the state folder itself ----------------------------------------------------------------
real, other = tmp / "folder_real", tmp / "folder_other"
real.mkdir()
other.mkdir()
(tmp / "folder_name").symlink_to(real, target_is_directory=True)
c = Case("folder", tmp / "folder_name")
out = io.StringIO()
with contextlib.redirect_stdout(out):
    settle = getattr(c.serve, "settle_state_dir", None)
    if settle:
        settle()
        settle()
c.start()
status, _ = c.save(0)
check("D1 the state folder is settled and named once at the start, and works", status == 200 and out.getvalue().count(str(real)) == 1 and (real / "infrabot_state.json").is_file(), (status, out.getvalue()))
(tmp / "folder_name").unlink()
(tmp / "folder_name").symlink_to(other, target_is_directory=True)
status, _ = c.save(1)
c.ask("POST", "/heartbeat")
check("D2 it stays the folder it was at the start", status == 200 and json.loads((real / "infrabot_state.json").read_text())["rev"] == 2 and not list(other.iterdir()), (status, [p.name for p in other.iterdir()]))

# --- a plain folder from before --------------------------------------------------------------
c = Case("before")
for name, text in (("infrabot_state.json", json.dumps({"rev": 7, "comms": [], "network": []})), ("infrabot_state.lock", ""), ("serve.log", "an old line\n"), ("serve.pid", "99\n"), ("heartbeat", "an old beat")):
    (c.state / name).write_text(text)
(c.state / "backups").mkdir()
(c.state / "backups" / "infrabot_state_old.json").write_text("{}")
c.start()
status, body = c.save(7)
fd = open_log(c.serve)
os.write(fd, b"a new line\n")
os.close(fd)
check("O1 a folder with files from before: saves, beats, and adds to its log", status == 200 and json.loads(body)["rev"] == 8 and len(list((c.state / "backups").iterdir())) == 2
      and c.ask("POST", "/heartbeat")[0] == 200 and (c.state / "serve.log").read_text() == "an old line\na new line\n" and c.serve.read_pid_file() == 99, (status, body))
out = io.StringIO()
with contextlib.redirect_stdout(out):
    if getattr(c.serve, "settle_state_dir", None):
        c.serve.settle_state_dir()
check("O2 and nothing is said about a plain folder", out.getvalue() == "", out.getvalue())

for httpd in servers:
    httpd.shutdown()
    httpd.server_close()
shutil.rmtree(tmp, ignore_errors=True)
print("own_files_check: %s (%d checks, %d failure(s))" % ("FAIL" if failures else "PASS", checks, len(failures)))
sys.exit(1 if failures else 0)

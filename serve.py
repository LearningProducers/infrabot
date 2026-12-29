#!/usr/bin/env python3
"""infrabot launcher (born v0.4.0; export destination seam added in
v0.4.6; detached start and stop added in v0.7.0): serves the app AND owns
the export write.

v0.7.0 DETACHED SERVE. `serve.py --detach` starts the server as its own
session with stdout and stderr in STATE_DIR/serve.log and its PID in
STATE_DIR/serve.pid, prints the door, the log path and the PID, and returns
once the door answers; no terminal has to stay open, and closing the window
that started it does not stop it. `serve.py --stop` reads the PID file (or,
with no file, the listener on the port) and stops the process if it is this
script, then removes the file. `serve.py --detach` with the door already
answering starts nothing and says so. Plain `serve.py` still serves in the
foreground, Ctrl-C to stop, exactly as before.

Replaces the bare `python3 -m http.server 8119 --bind 127.0.0.1` line in the
Desktop launcher (~/Desktop/open-infrabot.command, installed by hand). Two jobs:

  1. SERVE: the page at the door the app has opened at since the OPERATING
     ERA, http://127.0.0.1:8119/infrabot.html, and the dossier beside it
     (SERVED_FILES names every file this server hands out, from this
     script's own directory; the state has its own path, /state).
     Every response carries Cache-Control: no-store (v0.5.3), so a plain
     reload shows the newest build; tests/nostore_check.py pins it.
  2. EXPORT: POST /export receives the app's boot auto-export payload (the
     existing names-only buildStateExport JSON, serializer untouched) and
     writes it to EXPORTS_DIR as infrabot_state_YYYY-MM-DD.json. Same-day
     re-boot OVERWRITES the file (the same-day overwrite rule), which
     keeps the exports/ handoff compatible with crm_reconcile.py's
     newest-by-mtime glob: one dated file per day, mtime always the latest
     write. The write is atomic (temp file + os.replace), so the reconcile
     can never read a half-written export.

Loopback is structural, twice over: the socket binds 127.0.0.1 ONLY, and
verify_request()/the POST handler both refuse any non-loopback peer address.
No network-facing door exists. The callers are the page this server serves
and programs on this machine: every request names this server's own address
as its Host, a POST with an Origin comes from this server's own page, and a
state or an export is sent as application/json (tests/callers_check.py).

Stdlib only, zero dependencies, by law (the app repo ships no build step and
no requirements file, and this launcher inherits that).

CONFIG (named constants so a future multi-machine sync build extends these
instead of hunting literals; sync itself is out of scope for this
seam):
  BIND_HOST / PORT           the one door (127.0.0.1:8119)
  EXPORT_ENDPOINT_PATH       must match the app's EXPORT_ENDPOINT_PATH const
  EXPORTS_DIR                the write target, resolved by the destination
                             seam: LPI_EXPORT_DIR when set,
                             else repo-local exports/ beside this script

If the app is served any other way (plain http.server, a fresh public-repo
clone with no launcher), POST /export simply fails and the app falls back to
its browser-download path unchanged. Nothing here is load-bearing for a
stranger's clone.
"""
import contextlib
import datetime
import errno
import hashlib
import json
import os
import pathlib
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from socketserver import TCPServer

try:
    import fcntl
except ImportError:  # Windows has none; state_lock says what stands in for it
    fcntl = None

BIND_HOST = "127.0.0.1"
# INFRABOT_PORT is a harness seam (v0.7.0): a check binds a free port beside
# a live server instead of asking for the one door. Unset, the door is 8119.
PORT = int(os.environ.get("INFRABOT_PORT") or 8119)
EXPORT_ENDPOINT_PATH = "/export"
EXPORT_FILENAME = "infrabot_state_%s.json"  # %s = YYYY-MM-DD, local date
MAX_PAYLOAD_BYTES = 10 * 1024 * 1024  # a state export is ~KBs; 10 MB is a sanity wall, not a quota
APP_ROOT = pathlib.Path(__file__).resolve().parent
# Every file this server hands out: the request path, exactly as written, and
# the file beside this script. Any other path is the same 404.
SERVED_FILES = {"/infrabot.html": "infrabot.html", "/dossier.txt": "dossier.txt"}
DRAIN_WAIT_S = 2  # how long a refused request's unread body is waited for

# ---------------------------------------------------------------------------
# FILE-BACKED NARROW STATE (v0.5.0).
# The comms+network slice (exactly the buildStateExport schema, never
# profile/models/groqKey) lives in ONE server-authoritative file so an
# external writer (the post-send close tool) can flip a card to sent and
# the page trues itself on next load. PRIVATE ARTIFACT: real prospect names,
# so STATE_DIR is gitignored and never tracked in this public repo.
# Three fences ride every write (all three shipped in one build):
#   C  WRITER FENCING : the page heartbeats STATE_HEARTBEAT_FILE while open;
#      an external writer refuses while the beat is fresh.
#   A  REV REFUSAL    : the file carries a monotonic "rev"; a POST whose
#      baseRev does not match draws 409 + the current rev, never a write.
#   B  DATED SNAPSHOT : every accepted write snapshots the prior file into
#      STATE_BACKUPS_DIR first, so a lost race is recoverable, never gone.
# Two more hold them together. ONE SAVE AT A TIME: a write reads, compares,
# snapshots and replaces under one lock (state_lock), which every program that
# writes this file takes. A FILE THAT CANNOT BE READ IS KEPT: it is never
# replaced; a copy goes to STATE_BACKUPS_DIR and the answer says so.
# ---------------------------------------------------------------------------
STATE_ENDPOINT_PATH = "/state"
HEARTBEAT_ENDPOINT_PATH = "/heartbeat"


def resolve_state_dir():
    """Same destination seam shape as exports: LPI_STATE_DIR
    wins when set; unset falls back to a repo-local state/ beside this
    script, gitignored, so a fresh clone works with no private path literal
    in the tracked tree."""
    env = os.environ.get("LPI_STATE_DIR")
    if env:
        return pathlib.Path(env).expanduser()
    return APP_ROOT / "state"


def use_state_dir(folder):
    """Name every file the server keeps, in FOLDER. Each is a file, or for the
    backups a folder, of the server's own: open_own and write_whole hold it so."""
    global STATE_DIR, STATE_FILE, STATE_BACKUPS_DIR, STATE_HEARTBEAT_FILE
    global STATE_LOCK_FILE, SERVE_LOG_FILE, SERVE_PID_FILE
    STATE_DIR = folder
    STATE_FILE = STATE_DIR / "infrabot_state.json"
    STATE_BACKUPS_DIR = STATE_DIR / "backups"
    STATE_HEARTBEAT_FILE = STATE_DIR / "heartbeat"
    STATE_LOCK_FILE = STATE_DIR / "infrabot_state.lock"  # never deleted, never written to
    # v0.7.0: the detached server's log and PID, beside the state (gitignored).
    SERVE_LOG_FILE = STATE_DIR / "serve.log"
    SERVE_PID_FILE = STATE_DIR / "serve.pid"


use_state_dir(resolve_state_dir())
STATE_LOCK_WAIT_S = 5
SERVE_START_WAIT_S = 10
SERVE_STOP_WAIT_S = 10


def settle_state_dir():
    """The state folder, settled once at the start for as long as this server
    runs, and named when it is not the one that was asked for."""
    if STATE_DIR.is_symlink():
        led = STATE_DIR.resolve()
        print("infrabot: the state folder %s is a link; this server uses %s" % (STATE_DIR, led), flush=True)
        use_state_dir(led)


def open_own(path, flags, mode=0o600):
    """os.open for one of the server's own files; anything else is refused by name."""
    try:
        return os.open(str(path), flags | getattr(os, "O_NOFOLLOW", 0), mode)
    except OSError as e:
        if e.errno == errno.ELOOP:
            raise OSError(errno.ELOOP, "%s is a link; the server keeps a file of its own there" % path.name)
        raise


def own_backups_dir():
    """-> the backups folder, the server's own, made when it is not there."""
    if STATE_BACKUPS_DIR.is_symlink():
        raise OSError(errno.ELOOP, "%s is a link; the server keeps a folder of its own there" % STATE_BACKUPS_DIR.name)
    STATE_BACKUPS_DIR.mkdir(parents=True, exist_ok=True)
    return STATE_BACKUPS_DIR


def read_state_file():
    """-> (rev, raw bytes, why) of the current state file. No file: (0, None,
    None). A whole one, an object with its comms and network lists: its rev (0
    when it has none), its bytes, None. Anything else: why it cannot be used,
    in words, with the bytes when they could be read."""
    try:
        with os.fdopen(open_own(STATE_FILE, os.O_RDONLY), "rb") as f:
            raw = f.read()
    except FileNotFoundError:
        return 0, None, None
    except OSError as e:
        return 0, None, "it cannot be opened: %s" % e.strerror
    try:
        book = json.loads(raw)
    except (ValueError, RecursionError):
        return 0, raw, "it is not whole JSON"
    if not isinstance(book, dict):
        return 0, raw, "it is not an object"
    for name in ("comms", "network"):
        if not isinstance(book.get(name), list):
            return 0, raw, "it has no %s list" % name
    rev = book.get("rev", 0)
    return (rev if type(rev) is int and rev >= 0 else 0), raw, None


def write_whole(target, data):
    """Put DATA at TARGET in one step: a temporary file of this write's own
    beside it, then os.replace. On any failure the temporary file is removed
    and TARGET is as it was."""
    fd, tmp = tempfile.mkstemp(dir=str(target.parent), prefix=target.name + ".", suffix=".tmp")
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, str(target))
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


class StateBusy(Exception):
    """Another writer held the state lock for the whole wait."""


_ONE_SAVE = threading.Lock()


@contextlib.contextmanager
def state_lock():
    """Held while the state file is read, compared, snapshotted and replaced.
    An flock on STATE_LOCK_FILE, not on the state file, which os.replace swaps
    away: it shuts out this server's other threads and every other program
    that takes it, and a program that ends lets go by itself. Where Python has
    no flock, this server's own saves still go one at a time."""
    if fcntl is None:
        if not _ONE_SAVE.acquire(timeout=STATE_LOCK_WAIT_S):
            raise StateBusy()
        try:
            yield
        finally:
            _ONE_SAVE.release()
        return
    fd = open_own(STATE_LOCK_FILE, os.O_RDWR | os.O_CREAT)
    try:
        end = time.monotonic() + STATE_LOCK_WAIT_S
        while True:
            try:
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except BlockingIOError:
                if time.monotonic() >= end:
                    raise StateBusy()
                time.sleep(0.02)
        yield
    finally:
        os.close(fd)


def resolve_exports_dir():
    """The destination seam: LPI_EXPORT_DIR wins when set (the
    launcher sources ~/lpi/infrabot.local.env when present, which is where a
    machine points exports at a private handoff dir outside this tree);
    unset falls back to a repo-local exports/ beside this script, gitignored,
    so a fresh clone works with no private path literal anywhere in the
    tracked tree."""
    env = os.environ.get("LPI_EXPORT_DIR")
    if env:
        return pathlib.Path(env).expanduser()
    return APP_ROOT / "exports"


EXPORTS_DIR = resolve_exports_dir()


def ensure_exports_dir():
    """Startup half of the seam: the resolved dir exists before the first
    POST, so a fresh clone's first boot cannot fail on a missing default."""
    EXPORTS_DIR.mkdir(parents=True, exist_ok=True)
    return EXPORTS_DIR


def is_loopback(host):
    """True only for a loopback peer address. The bind already guarantees
    this; the guard exists so the guarantee is asserted where the write
    happens, not only where the socket was opened."""
    return host in ("127.0.0.1", "::1")


class LoopbackOnlyServer(ThreadingHTTPServer):
    def server_bind(self):
        # HTTPServer.server_bind resolves the bound address back to a name with
        # socket.getfqdn() between bind() and listen(), a reverse lookup of
        # 127.0.0.1 this server never reads. Where the resolver is slow the
        # door stays shut while it waits: measured 35 s on GitHub's hosted
        # macOS runners (infrabot PR #52, 2026-11-09), past the launcher's
        # SERVE_START_WAIT_S. The address is known before the bind; use it.
        TCPServer.server_bind(self)
        self.server_name = BIND_HOST
        self.server_port = self.socket.getsockname()[1]

    def verify_request(self, request, client_address):
        return is_loopback(client_address[0])


class InfrabotHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(APP_ROOT), **kwargs)

    def end_headers(self):
        # v0.5.3 NO-STORE: every response this launcher sends carries
        # Cache-Control: no-store, so a plain reload always fetches the
        # newest build and the cache-empty ritual on every bump dies.
        # Measured: the served file read v0.5.2 while the browser's tab
        # read v0.5.1, because SimpleHTTP sends no Cache-Control at all
        # and the browser reused its copy. One override, one seam: the
        # static GET path, the JSON paths and the error paths all finish
        # through end_headers, so nothing this server sends escapes it.
        self.send_header("Cache-Control", "no-store")
        # v0.23.16: sends frame headers.
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Content-Security-Policy", "frame-ancestors 'none'")
        super().end_headers()

    def log_message(self, fmt, *args):
        # v0.7.0: the heartbeat lands every 30 s while a tab is open; in a
        # log file that is a line every half minute saying nothing. Every
        # other request logs as SimpleHTTP always has.
        if self.path == HEARTBEAT_ENDPOINT_PATH:
            return
        super().log_message(fmt, *args)

    def _send_json(self, code, obj):
        body = json.dumps(obj).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _refuse(self, code, why):
        # The answer goes out first, then the body nobody read is taken in and
        # dropped: a connection closed on unread bytes is reset, and the
        # caller may never see the answer.
        self.send_error(code, why)
        try:
            self.wfile.flush()
            end = time.monotonic() + DRAIN_WAIT_S
            left = min(int(self.headers.get("Content-Length") or 0), MAX_PAYLOAD_BYTES)
            while left > 0 and time.monotonic() < end:
                self.connection.settimeout(max(0.05, end - time.monotonic()))
                got = self.rfile.read1(min(left, 65536))
                if not got:
                    break
                left -= len(got)
        except (OSError, ValueError):
            pass

    def _own_host(self):
        # One Host header, naming this server at the port it is bound to.
        names = [h.strip().lower() for h in self.headers.get_all("Host", [])]
        port = self.server.server_port
        return len(names) == 1 and names[0] in ("127.0.0.1:%d" % port, "localhost:%d" % port)

    def _own_page(self):
        # A browser names the page a POST comes from; a program on this
        # machine sends neither header. When named, it is this server's page,
        # at the same address the request was sent to.
        origins = self.headers.get_all("Origin", [])
        sites = self.headers.get_all("Sec-Fetch-Site", [])
        own = "http://" + self.headers["Host"].strip().lower()
        return all(o.strip() == own for o in origins) and all(s.strip() == "same-origin" for s in sites)

    def _is_json(self):
        kind = self.headers.get("Content-Type") or ""
        return kind.split(";", 1)[0].strip().lower() == "application/json"

    def _not_found(self):
        # Written as the inherited file service writes its own, so every
        # path that is not served gets the same answer.
        self.send_error(HTTPStatus.NOT_FOUND, "File not found")

    def _served_name(self):
        return self.path.split("?", 1)[0].split("#", 1)[0]

    def translate_path(self, path):
        # The file's place comes from SERVED_FILES, never from the request.
        return str(APP_ROOT / SERVED_FILES[self._served_name()])

    def list_directory(self, path):
        self._not_found()
        return None

    def do_HEAD(self):
        if self._serve_own():
            super().do_HEAD()

    def do_GET(self):
        if self._serve_own():
            super().do_GET()

    def _serve_own(self):
        """The part GET and HEAD share. True when the inherited file service
        is to send one of SERVED_FILES; False when this has answered."""
        if not self._own_host():
            self._refuse(403, "the Host is not this server's address")
            return False
        # /state serves the authoritative narrow file; 404 as JSON so the
        # page's bootstrap path (absent file -> POST local state as rev 1)
        # can tell "no file yet" from "no server".
        if self._served_name() == STATE_ENDPOINT_PATH:
            rev, raw, why = read_state_file()
            if why:
                self._send_damaged(raw, why)
                return False
            if raw is None:
                self._send_json(404, {"error": "no state file", "rev": 0})
                return False
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(raw)
            return False
        if self._served_name() not in SERVED_FILES:
            self._not_found()
            return False
        return True

    def _handle_state_post(self, raw):
        try:
            payload = json.loads(raw)
        except ValueError:
            self.send_error(400, "payload is not JSON")
            return
        if (not isinstance(payload, dict)
                or not isinstance(payload.get("baseRev"), int)
                or not isinstance(payload.get("state"), dict)
                or not isinstance(payload["state"].get("comms"), list)
                or not isinstance(payload["state"].get("network"), list)):
            self.send_error(400, "not a state sync payload")
            return
        # The answer is sent once the lock is let go: a slow caller holds nothing.
        try:
            STATE_DIR.mkdir(parents=True, exist_ok=True)
            with state_lock():
                if STATE_BACKUPS_DIR.is_symlink():
                    own_backups_dir()  # says so, before anything is read or written
                current_rev, current_raw, why = read_state_file()
                saved = not why and payload["baseRev"] == current_rev
                if saved:
                    self._replace_state(payload["state"], current_rev + 1, current_raw)
        except StateBusy:
            # 409, the one refusal the page answers by reading again and
            # trying once more; nothing was written.
            self._send_json(409, {"error": "state busy", "rev": read_state_file()[0]})
            return
        except OSError as e:
            self.send_error(500, "state write failed: %s" % e)
            return
        if why:
            self._send_damaged(current_raw, why)
        elif saved:
            self._send_json(200, {"rev": current_rev + 1})
        else:
            # Fence A: a writer building on a stale base never writes. The
            # current rev rides back so the loser can refetch and re-merge.
            self._send_json(409, {"error": "stale baseRev", "rev": current_rev})

    def _replace_state(self, state, rev, prior):
        # Called under the state lock and nowhere else.
        if prior is not None:
            # Fence B: the prior truth is snapshotted before it is
            # replaced, UTC-stamped, so a lost race is recoverable.
            backups = own_backups_dir()
            stamp = datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%d-%H%M%S-%f")
            write_whole(backups / ("infrabot_state_%s.json" % stamp), prior)
        stored = dict(state)
        # A list this save leaves out says nothing about the records in it:
        # the file's own stays. One that is there and empty means empty.
        for name, held in (json.loads(prior) if prior is not None else {}).items():
            if isinstance(held, list) and not isinstance(stored.get(name), list):
                stored[name] = held
        stored["rev"] = rev
        write_whole(STATE_FILE, json.dumps(stored, indent=2, sort_keys=True).encode("utf-8"))

    def _send_damaged(self, raw, why):
        # The file stays where it is. Its copy is named by its content, so
        # asking again makes no second one.
        kept = None
        if raw is not None:
            kept = "infrabot_state.damaged-" + hashlib.sha256(raw).hexdigest()[:12]
            try:
                copy = own_backups_dir() / kept
                if not copy.exists():
                    write_whole(copy, raw)
                    self.log_message("%s", "state file cannot be used, %s; not replaced, a copy is kept: backups/%s" % (why, kept))
            except OSError:
                kept = None
        self._send_json(500, {"error": "state file damaged", "damaged": True, "why": why, "kept": kept})

    def _handle_heartbeat_post(self):
        # Fence C's beacon: the page beats while a tab is open; the external
        # writer reads this file's mtime and refuses while it is fresh.
        try:
            STATE_DIR.mkdir(parents=True, exist_ok=True)
            write_whole(STATE_HEARTBEAT_FILE, datetime.datetime.now(datetime.timezone.utc).isoformat().encode("utf-8"))
        except OSError as e:
            self.send_error(500, "heartbeat write failed: %s" % e)
            return
        self._send_json(200, {})

    def do_POST(self):
        if not is_loopback(self.client_address[0]):
            self.send_error(403, "loopback only")
            return
        if not self._own_host():
            self._refuse(403, "the Host is not this server's address")
            return
        if not self._own_page():
            self._refuse(403, "a POST comes from this server's own page or from a local program")
            return
        if self.path == HEARTBEAT_ENDPOINT_PATH:
            self._handle_heartbeat_post()
            return
        if self.path not in (EXPORT_ENDPOINT_PATH, STATE_ENDPOINT_PATH):
            self._refuse(404, "unknown endpoint")
            return
        if not self._is_json():
            self._refuse(415, "send this with Content-Type: application/json")
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self.send_error(400, "bad Content-Length")
            return
        if length <= 0 or length > MAX_PAYLOAD_BYTES:
            self._refuse(400, "payload length out of range")
            return
        raw = self.rfile.read(length)
        if self.path == STATE_ENDPOINT_PATH:
            self._handle_state_post(raw)
            return
        try:
            payload = json.loads(raw)
        except ValueError:
            self.send_error(400, "payload is not JSON")
            return
        # The same shape check the app's own importStateFile runs: a dict
        # carrying a comms list. Anything else is not an infrabot state
        # export and never touches the exports/ handoff.
        if not isinstance(payload, dict) or not isinstance(payload.get("comms"), list):
            self.send_error(400, "not an infrabot state export")
            return
        stamp = datetime.date.today().isoformat()
        target = EXPORTS_DIR / (EXPORT_FILENAME % stamp)
        try:
            EXPORTS_DIR.mkdir(parents=True, exist_ok=True)
            write_whole(target, raw)  # same-day overwrite by design
        except OSError as e:
            self.send_error(500, "export write failed: %s" % e)
            return
        body = json.dumps({"written": str(target)}).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


DOOR = "http://%s:%d/infrabot.html" % (BIND_HOST, PORT)


def door_answers():
    """True when something accepts a connection on the door."""
    try:
        with socket.create_connection((BIND_HOST, PORT), timeout=0.5):
            return True
    except OSError:
        return False


def read_pid_file():
    """-> the PID in SERVE_PID_FILE, or None when absent or not a number."""
    try:
        return int(SERVE_PID_FILE.read_text(encoding="utf-8").strip())
    except (OSError, ValueError):
        return None


def is_serve_process(pid):
    """True when PID is alive and its command line names this script. A
    PID file can outlive its process and the number can be reused, so the
    stop path never signals a PID it has not read back as serve.py."""
    if not pid or pid <= 0:
        return False
    try:
        os.kill(pid, 0)
    except OSError:
        return False
    try:
        out = subprocess.run(["ps", "-o", "command=", "-p", str(pid)],
                             capture_output=True, text=True, check=False).stdout
    except OSError:
        return False
    return "serve.py" in out


def port_listener_pid():
    """-> the PID listening on the door per lsof, or None. The fallback for
    a server started with no PID file (a foreground start, or an older
    launcher); lsof ships with macOS."""
    try:
        out = subprocess.run(["lsof", "-ti", "tcp:%d" % PORT, "-sTCP:LISTEN"],
                             capture_output=True, text=True, check=False).stdout
    except OSError:
        return None
    for line in out.split():
        if line.strip().isdigit():
            return int(line.strip())
    return None


def write_pid_file(pid):
    write_whole(SERVE_PID_FILE, ("%d\n" % pid).encode("utf-8"))


def open_log():
    """-> a descriptor that adds to the server's log."""
    return open_own(SERVE_LOG_FILE, os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o644)


def _clear_pid_file(pid=None):
    """Remove the PID file when it names PID (or unconditionally)."""
    if pid is None or read_pid_file() == pid:
        try:
            SERVE_PID_FILE.unlink()
        except OSError:
            pass


def serve():
    """Serve until Ctrl-C or SIGTERM (what --stop sends). Returns 0."""
    ensure_exports_dir()
    settle_state_dir()
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    httpd = LoopbackOnlyServer((BIND_HOST, PORT), InfrabotHandler)
    print("infrabot serving %s (pid %d)" % (DOOR, os.getpid()), flush=True)
    print("export endpoint POST %s -> %s (%s)" % (
        EXPORT_ENDPOINT_PATH, EXPORTS_DIR,
        "LPI_EXPORT_DIR" if os.environ.get("LPI_EXPORT_DIR") else "repo-local default"), flush=True)
    print("state endpoint GET/POST %s -> %s (%s); heartbeat POST %s" % (
        STATE_ENDPOINT_PATH, STATE_FILE,
        "LPI_STATE_DIR" if os.environ.get("LPI_STATE_DIR") else "repo-local default",
        HEARTBEAT_ENDPOINT_PATH), flush=True)

    def on_term(signum, frame):
        # SIGTERM lands where Ctrl-C does, so the stop path below runs once.
        raise KeyboardInterrupt
    signal.signal(signal.SIGTERM, on_term)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()
        _clear_pid_file(os.getpid())
        print("infrabot stopped (pid %d)" % os.getpid(), flush=True)
    return 0


def detach():
    """--detach: start the server as its own session, stdio to the log,
    PID to the PID file; print the door, the log and the PID once the door
    answers. Idempotent: a door already answering starts nothing."""
    if door_answers():
        pid = read_pid_file()
        who = ("pid %d" % pid) if is_serve_process(pid) else "pid not on record"
        print("infrabot already serving %s (%s); nothing started" % (DOOR, who), flush=True)
        return 0
    settle_state_dir()
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    try:
        log_fd = open_log()
    except OSError as e:
        print("infrabot did not start: %s" % e.strerror, flush=True)
        return 1
    child = os.fork()
    if child == 0:
        # The child: a new session (no controlling terminal, so a closed
        # window's hangup never reaches it), stdio into the log, the PID on
        # record, then the same serve() the foreground path runs.
        os.setsid()
        # A window's hangup never reaches a new session; an explicit
        # SIGHUP is ignored too, so only --stop, SIGTERM or SIGKILL ends it.
        signal.signal(signal.SIGHUP, signal.SIG_IGN)
        os.dup2(log_fd, 1)
        os.dup2(log_fd, 2)
        os.close(log_fd)
        sys.stdout.reconfigure(line_buffering=True)
        sys.stderr.reconfigure(line_buffering=True)
        devnull = os.open(os.devnull, os.O_RDONLY)
        os.dup2(devnull, 0)
        os.close(devnull)
        write_pid_file(os.getpid())
        print("infrabot detached start %s" % datetime.datetime.now().isoformat(timespec="seconds"), flush=True)
        try:
            code = serve()
        except Exception as e:  # the log is the only place a detached failure can land
            print("infrabot failed: %s" % e, flush=True)
            _clear_pid_file(os.getpid())
            code = 1
        os._exit(code)
    os.close(log_fd)
    # The parent: wait for the door or for the child to die, whichever first.
    end = time.time() + SERVE_START_WAIT_S
    while time.time() < end:
        done, status = os.waitpid(child, os.WNOHANG)
        if done:
            break
        if door_answers():
            print("infrabot serving %s detached: pid %d, log %s" % (DOOR, child, SERVE_LOG_FILE), flush=True)
            print("stop it with: python3 %s --stop  (or stop-infrabot.command)" % pathlib.Path(__file__).name, flush=True)
            return 0
        time.sleep(0.1)
    try:
        tail = SERVE_LOG_FILE.read_text(encoding="utf-8", errors="replace").splitlines()[-5:]
    except OSError:
        tail = []
    print("infrabot did not come up within %ds; log %s" % (SERVE_START_WAIT_S, SERVE_LOG_FILE), flush=True)
    for line in tail:
        print("  " + line, flush=True)
    return 1


def stop():
    """--stop: end the server named by the PID file, or the listener on the
    door when no file names one; wait for the door to close; clear the
    file. Not running is not an error."""
    pid = read_pid_file()
    if pid is not None and not is_serve_process(pid):
        _clear_pid_file()
        print("infrabot: stale pid file cleared (pid %d is not serve.py)" % pid, flush=True)
        pid = None
    if pid is None:
        pid = port_listener_pid()
        if pid is not None and not is_serve_process(pid):
            print("infrabot: something else listens on port %d (pid %d, not serve.py); not touched" % (PORT, pid), flush=True)
            return 1
    if pid is None:
        print("infrabot is not running", flush=True)
        return 0
    try:
        os.kill(pid, signal.SIGTERM)
    except OSError as e:
        print("infrabot: could not signal pid %d: %s" % (pid, e), flush=True)
        return 1
    end = time.time() + SERVE_STOP_WAIT_S
    while time.time() < end:
        if not is_serve_process(pid) and not door_answers():
            _clear_pid_file()
            print("infrabot stopped (pid %d)" % pid, flush=True)
            return 0
        time.sleep(0.1)
    print("infrabot: pid %d did not stop within %ds; not killed harder" % (pid, SERVE_STOP_WAIT_S), flush=True)
    return 1


def main(argv):
    if "--stop" in argv:
        return stop()
    if "--detach" in argv:
        return detach()
    return serve()


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

#!/usr/bin/env python3
"""callers_check.py: serve.py answers its own page and its local callers.

Starts the REAL serve.py handler (imported, never re-implemented) on a spare
loopback port with LPI_STATE_DIR and LPI_EXPORT_DIR in a throwaway directory,
and talks to it with every header under the check's own control. Invented
records only; the real state, exports and heartbeat are never touched.

What it pins. ANSWERED: a save as an agent sends it (JSON, no Origin); a save
and an export as the page sends them, opened at 127.0.0.1 or at localhost; the
page's heartbeat, which has no body and no type; a JSON type with a charset; a
stale base, told the current revision. NOT ANSWERED, and nothing written: a
request whose Host is not this server's address, or that has none or two; a
POST whose Origin is not this server's own page; a POST the browser marks as
coming from another site; a save or an export that is not sent as JSON. Every
answer carries Cache-Control: no-store, and one to a large body still arrives.
A caller slow to send the rest of a refused body is let go after 2 seconds.

Run from the repo root:   python3 tests/callers_check.py
Optional first argument: a path to a different serve.py to measure.
Exit 0 on pass, 1 on any failure.
"""
import http.client
import importlib.util
import json
import os
import pathlib
import shutil
import socket
import sys
import tempfile
import threading
import time

here = pathlib.Path(__file__).resolve().parent
serve_path = pathlib.Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else here.parent / "serve.py"
tmp = pathlib.Path(tempfile.mkdtemp(prefix="infrabot-callers-"))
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

HERE = "127.0.0.1:%d" % PORT
JSON = ("Content-Type", "application/json")
checks = 0
failures = []


def check(name, ok, detail=""):
    global checks
    checks += 1
    print("%s  %s%s" % ("PASS" if ok else "FAIL", name, "" if ok else "  [%s]" % str(detail)[:240]))
    if not ok:
        failures.append(name)


def ask(method, path, headers=(), body=None, host=HERE):
    """One request, only the headers named. host: one value, a list, or None.
    -> (status, headers, body); status None when no answer came back."""
    c = http.client.HTTPConnection("127.0.0.1", PORT, timeout=10)
    try:
        c.putrequest(method, path, skip_host=True, skip_accept_encoding=True)
        for h in [] if host is None else [host] if isinstance(host, str) else host:
            c.putheader("Host", h)
        for k, v in headers:
            c.putheader(k, v)
        if body is not None:
            c.putheader("Content-Length", str(len(body)))
        try:
            c.endheaders()
            if body:
                c.send(body)
        except (BrokenPipeError, ConnectionResetError):
            pass  # answered before the whole body went out; the answer is read below
        r = c.getresponse()
        return r.status, r.headers, r.read()
    except (OSError, http.client.HTTPException) as e:
        return None, {}, repr(e).encode()
    finally:
        c.close()


def book(note):
    return {"schemaVersion": 3, "comms": [{"id": "k1", "title": note}], "network": []}


def save(base, note="A card"):
    return json.dumps({"baseRev": base, "state": book(note)}).encode()


def files():
    """Everything on disk under the throwaway folder, by name and bytes."""
    return {str(p.relative_to(tmp)): p.read_bytes() for p in sorted(tmp.rglob("*")) if p.is_file()}


def rev():
    return json.loads((tmp / "state" / "infrabot_state.json").read_text())["rev"]


def refused(name, want, *request, **kw):
    before = files()
    status, headers, body = ask(*request, **kw)
    check(name + ": %d, nothing written" % want,
          status == want and files() == before and headers.get("Cache-Control") == "no-store"
          and headers.get("Access-Control-Allow-Origin") is None,
          (status, dict(headers), sorted(set(files()) ^ set(before)), body[:80]))


# --- the callers that are answered -------------------------------------------
status, _, body = ask("POST", "/state", [JSON], save(0))
check("A1 a save as an agent sends it, JSON and no Origin, starts revision 1", status == 200 and rev() == 1, (status, body))
for i, name in enumerate(("127.0.0.1", "localhost")):
    at = "%s:%d" % (name, PORT)
    page = [("Origin", "http://" + at), ("Sec-Fetch-Site", "same-origin")]
    status, _, body = ask("POST", "/state", [JSON] + page, save(1 + i), host=at)
    check("A2 a save from the page at %s lands" % name, status == 200 and rev() == 2 + i, (status, body))
    status, _, body = ask("POST", "/export", [JSON] + page, json.dumps(book("Export " + name)).encode(), host=at)
    got = [p.read_bytes() for p in (tmp / "exports").glob("infrabot_state_*.json")]
    check("A3 an export from the page at %s lands" % name, status == 200 and len(got) == 1 and b"Export " + name.encode() in got[0], (status, body))
    status, _, body = ask("GET", "/state", [("Sec-Fetch-Site", "same-origin")], host=at)
    check("A4 the page at %s reads the state" % name, status == 200 and json.loads(body)["rev"] == 2 + i, (status, body[:80]))
status, _, _ = ask("POST", "/heartbeat", [("Origin", "http://" + HERE)], b"")
check("A5 the page's heartbeat, no body and no type, is written", status == 200 and (tmp / "state" / "heartbeat").is_file(), status)
status, _, _ = ask("POST", "/state", [("Content-Type", "Application/JSON; charset=utf-8")], save(3))
check("A6 a JSON type with a charset, in any case, lands", status == 200 and rev() == 4, status)
status, _, body = ask("POST", "/state", [JSON], save(1))
check("A7 a save on a stale base is told the current revision", status == 409 and json.loads(body)["rev"] == 4, (status, body))
status, headers, body = ask("HEAD", "/state")
check("A8 HEAD on the state answers with its size and no body",
      status == 200 and body == b"" and headers.get("Content-Length") == str((tmp / "state" / "infrabot_state.json").stat().st_size), (status, dict(headers)))

# --- Host: this server's own address ------------------------------------------
OTHER = "other.invalid"
HOSTS = [("another name", OTHER), ("another name with this port", "%s:%d" % (OTHER, PORT)), ("another port", "127.0.0.1:%d" % (PORT + 1)),
         ("this address with more after it, and this port", "127.0.0.1.%s:%d" % (OTHER, PORT)),
         ("no port", "127.0.0.1"), ("none", None), ("two", [HERE, OTHER])]
for label, host in HOSTS:
    refused("H1 GET /state, Host: " + label, 403, "GET", "/state", host=host)
    refused("H2 GET the page, Host: " + label, 403, "GET", "/infrabot.html", host=host)
    refused("H3 HEAD /state, Host: " + label, 403, "HEAD", "/state", host=host)
    refused("H4 a save, Host: " + label, 403, "POST", "/state", [JSON], save(4), host=host)
    refused("H5 a heartbeat, Host: " + label, 403, "POST", "/heartbeat", [], b"", host=host)

# --- Origin and Sec-Fetch-Site: this server's own page -------------------------
export = json.dumps(book("From elsewhere")).encode()
ORIGINS = [("another site", [("Origin", "http://" + OTHER)]), ("null", [("Origin", "null")]), ("empty", [("Origin", "")]),
           ("another local port", [("Origin", "http://127.0.0.1:%d" % (PORT + 1))]), ("https", [("Origin", "https://" + HERE)]),
           ("the other local name", [("Origin", "http://localhost:%d" % PORT)]), ("two", [("Origin", "http://" + HERE), ("Origin", "http://" + OTHER)])]
SITES = [(s, [("Sec-Fetch-Site", s)]) for s in ("cross-site", "same-site", "none")]
for group, cases in (("O1 Origin: ", ORIGINS), ("O2 Sec-Fetch-Site: ", SITES)):
    for label, extra in cases:
        refused(group + label + ", a save", 403, "POST", "/state", [JSON] + extra, save(4))
        refused(group + label + ", an export", 403, "POST", "/export", [JSON] + extra, export)
        refused(group + label + ", a heartbeat", 403, "POST", "/heartbeat", extra, b"")

# --- the content type ----------------------------------------------------------
TYPES = [("plain text", [("Content-Type", "text/plain")]), ("a form", [("Content-Type", "application/x-www-form-urlencoded")]), ("none", []),
         ("JSON named after another type", [("Content-Type", "text/plain; application/json")])]
for label, extra in TYPES:
    refused("T1 a save, type: " + label, 415, "POST", "/state", extra, save(4))
    refused("T2 an export, type: " + label, 415, "POST", "/export", extra, export)
_, _, body = ask("POST", "/state", [], save(4))
check("T3 the answer says which type to send", b"Content-Type: application/json" in body, body[-300:])

# --- the rest --------------------------------------------------------------------
status, headers, _ = ask("OPTIONS", "/state", [("Origin", "http://" + OTHER), ("Access-Control-Request-Method", "POST")])
check("P1 OPTIONS is not a success and allows nothing", status == 501 and not [k for k in headers if k.lower().startswith("access-control")], (status, dict(headers)))
big = json.dumps({"baseRev": 4, "state": dict(book("Large"), pad="x" * 3000000)}).encode()
seen = [ask("POST", "/state", [("Content-Type", "text/plain")], big)[0] for _ in range(20)]
check("P2 the answer to a large body arrives, twenty times of twenty", seen == [415] * 20, seen)
with socket.create_connection(("127.0.0.1", PORT), timeout=10) as slow:
    slow.sendall(("POST /state HTTP/1.1\r\nHost: %s\r\nContent-Type: text/plain\r\nContent-Length: 100\r\n\r\n" % HERE).encode())
    first = slow.recv(65536)
    began = time.monotonic()
    late = threading.Timer(1.9, lambda: slow.sendall(b"x"))
    late.start()
    try:
        while slow.recv(65536):
            pass
    except OSError:
        pass
    held = time.monotonic() - began
    late.join()
check("P4 a slow caller has its answer at once and is let go after about 2 seconds, one late byte or not", b" 415 " in first and 1.5 < held < 2.6, "%.2f s" % held)
status, _, _ = ask("POST", "/state", [JSON], save(4))
check("P3 after all of it, the next save still lands on the same base", status == 200 and rev() == 5, status)

httpd.shutdown()
httpd.server_close()
shutil.rmtree(tmp, ignore_errors=True)
print("callers_check: %s (%d checks, %d failure(s))" % ("FAIL" if failures else "PASS", checks, len(failures)))
sys.exit(1 if failures else 0)

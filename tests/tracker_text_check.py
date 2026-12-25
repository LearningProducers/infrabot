#!/usr/bin/env python3
"""tracker_text_check.py: A CELL IN THE TRACKER IS TEXT.

reconcile.py writes what the app holds so that a spreadsheet shows it as text,
and reads its own rows back as the app's true text. Runs a copy of reconcile.py
in a temporary folder on invented cards; the repository's own tracker.csv is
not touched.

Run from the repo root:   python3 tests/tracker_text_check.py
Optional first argument: a path to a different reconcile.py to measure.
Exit 0 on pass; exit 1 on any failure.
"""
import csv
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
TOOL = pathlib.Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else ROOT / "reconcile.py"
HEADER = "App ID,Person,Company,Target,City,App Status,App Section,App Sent,App Went Quiet,Notes\n"
FIELDS = [("person", "Person"), ("company", "Company"), ("target", "Target"), ("city", "City")]
MARKS = [("=", "=1+1"), ("+", "+1+1"), ("-", "-1+1"), ("@", "@SUM(1)"), ("a tab", "\t=1+1"),
         ("a line end", "\n=1+1"), ("a carriage return", "\r=1+1"), ("a space, then =", " =1+1"),
         ("a full-width =", "\uff1d1+1")]
# What a spreadsheet may take for something other than text, at a cell's start.
LIVE = re.compile(r"[\t\r\n]|\s*[=+\-@\uff1d\uff0b\uff0d\uff20]")
failures = checks = 0


def check(name, ok, got=""):
    global failures, checks
    checks += 1
    failures += 0 if ok else 1
    print(("PASS  " if ok else "FAIL  ") + name + ("" if ok else "  [%s]" % str(got)[:300]))


class Desk:
    def __init__(self):
        self.dir = pathlib.Path(tempfile.mkdtemp(prefix="tracker_text_"))
        (self.dir / "exports").mkdir()
        shutil.copy(str(TOOL), str(self.dir / "reconcile.py"))
        self.file = self.dir / "tracker.csv"
        self.file.write_bytes(HEADER.encode())

    def run(self, cards):
        (self.dir / "exports" / "infrabot_state_2026-01-02.json").write_text(json.dumps({"comms": cards}), encoding="utf-8")
        env = {k: v for k, v in os.environ.items() if k != "LPI_EXPORT_DIR"}
        r = subprocess.run([sys.executable, str(self.dir / "reconcile.py")], env=env, stdin=subprocess.DEVNULL,
                           stdout=subprocess.PIPE, stderr=subprocess.PIPE, universal_newlines=True, timeout=30)
        self.said = r.stdout + r.stderr
        return r.returncode

    def rows(self):
        try:
            with open(str(self.file), newline="", encoding="utf-8") as f:
                return list(csv.DictReader(f))
        except csv.Error as e:
            return [{"broken": str(e)}]


def card(n, **more):
    return dict({"id": "c%d" % n, "person": "Ana Example", "company": "Example Co", "target": "ana@example.com",
                 "city": "DENVER", "status": "draft", "section": "queue", "statusHistory": []}, **more)


desks = []


def desk():
    desks.append(Desk())
    return desks[-1]


try:
    for label, text in MARKS:
        for field, column in FIELDS:
            d = desk()
            code = d.run([card(1, **{field: text})])
            rows = d.rows()
            cell = rows[0].get(column, "") if rows else ""
            ok = code == 0 and len(rows) == 1 and not LIVE.match(cell) and cell.endswith(text)
            first = d.file.read_bytes()
            again = d.run([card(1, **{field: text})])
            same = again == 0 and "updated: 0 | unchanged: 1" in d.said and d.file.read_bytes() == first
            check("T a %s that begins with %s is text, and a second run finds nothing to change" % (column.lower(), label),
                  ok and same, "%r %s" % (rows, d.said.strip()[-120:]))

    d = desk()
    names = ["Ana Example", "D'Sample, Bo", "'t Hooft", "Jos\u00e9 \"Pep\" L\u00f3pez", "A - B = C", "bo+tag@example.com", "'Quoted'", "", " Ana"]
    code = d.run([card(i, person=n) for i, n in enumerate(names)])
    check("N1 an ordinary name is written letter for letter", code == 0 and [r["Person"] for r in d.rows()] == names, d.rows())
    want = HEADER + "c1,Ana Example,Example Co,ana@example.com,DENVER,draft,queue,,,\n"
    d = desk()
    d.run([card(1)])
    check("N2 a file of ordinary rows is, byte for byte, what it was", d.file.read_bytes() == want.encode(), d.file.read_bytes())

    d = desk()
    d.run([card(1, target="+1 303 555 0100"), card(2, target="+13035550101")])
    got = [r["Target"] for r in d.rows()]
    check("P1 a phone number that begins with + reads as one, every sign in its place, and is text",
          got == ["'+1 303 555 0100", "'+13035550101"], got)

    d = desk()
    odd = ["'=1+1", "''+2", "=1+1"]
    d.run([card(i, company=n) for i, n in enumerate(odd)])
    first = d.file.read_bytes()
    d.run([card(i, company=n) for i, n in enumerate(odd)])
    cells = [r["Company"] for r in d.rows()]
    check("R1 a text that has the sign of its own keeps it, apart from one that has none",
          len(set(cells)) == 3 and not any(LIVE.match(c) for c in cells) and "unchanged: 3" in d.said and d.file.read_bytes() == first, cells)

    d = desk()
    old = "c1,=1+1,Example Co,ana@example.com,DENVER,draft,queue,,,my note\nc9,Gone,-2+3,x,y,draft,queue,,,=A1\n"
    d.file.write_bytes((HEADER + old).encode())
    code = d.run([card(1, person="=1+1")])
    rows = d.rows()
    check("O1 a tracker from before is read as it stands, and its rows become text",
          code == 0 and "updated: 0 | unchanged: 1 | carried (in tracker, not in export): 1" in d.said
          and rows[0]["Person"] == "'=1+1" and rows[1]["Company"] == "'-2+3", "%s %s" % (rows, d.said))
    check("O2 the Notes column is the person's own and stays as it is", [r["Notes"] for r in rows] == ["my note", "=A1"], rows)

    d = desk()
    d.run([card(1, person="Ana\rExample"), card(2)])
    rows = d.rows()
    check("L1 a line end inside a name does not end the row", len(rows) == 2 and rows[0].get("Person") == "Ana\rExample", rows)
    state = json.loads((d.dir / "exports" / "infrabot_state_2026-01-02.json").read_text(encoding="utf-8"))
    check("L2 the state file keeps the true text", state["comms"][0]["person"] == "Ana\rExample", state)
finally:
    for d in desks:
        shutil.rmtree(str(d.dir), ignore_errors=True)

print("")
print("ALL GREEN: %d checks" % checks if not failures else "FAILURES: %d of %d" % (failures, checks))
sys.exit(1 if failures else 0)

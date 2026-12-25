#!/usr/bin/env python3
"""real_sends_check.py: reconcile.py counts a send by the page's own rule.

Holds derive_sent, imported from the REAL reconcile.py, to the list of cases
the page's sentRecord is held to (tests/send_cases.json, read by
tests/real_sends_check.js too): a day the person typed comes before the first
row of the history, and a plan, or a send taken back, is no send. Then one run
of the whole tool in a throwaway folder on an invented export.

Run from the repo root:   python3 tests/real_sends_check.py
Optional first argument: a path to a different reconcile.py to measure.
Exit 0 on pass, 1 on any failure.
"""
import csv
import importlib.util
import json
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile

here = pathlib.Path(__file__).resolve().parent
tool = pathlib.Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else here.parent / "reconcile.py"
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("reconcile_under_test", str(tool))
reconcile = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reconcile)
cases = json.loads((here / "send_cases.json").read_text(encoding="utf-8"))
checks = 0
failures = []


def check(name, ok, detail=""):
    global checks
    checks += 1
    print("%s  %s%s" % ("PASS" if ok else "FAIL", name, "" if ok else "  [%s]" % str(detail)[:240]))
    if not ok:
        failures.append(name)


for n, case in enumerate(cases, 1):
    comm = {"id": "c%d" % n, "status": case["status"], "sentDate": case["sentDate"], "statusHistory": case["statusHistory"]}
    try:
        got = reconcile.mechanical_row(comm)["App Sent"]
    except Exception as e:  # a crash is the case's failure, not the check's end
        got = repr(e)
    check("C%d %s: %s" % (n, case["what"], case["day"] or "not a send"), got == (case["day"] or ""), got)

tmp = pathlib.Path(tempfile.mkdtemp(prefix="infrabot-real-sends-"))
shutil.copy(str(tool), str(tmp / "reconcile.py"))
(tmp / "exports").mkdir()
comms = [{"id": "c%02d" % n, "status": c["status"], "sentDate": c["sentDate"], "statusHistory": c["statusHistory"]} for n, c in enumerate(cases, 1)]
(tmp / "exports" / "infrabot_state_2026-03-31.json").write_text(json.dumps({"comms": comms, "network": []}))
env = {k: v for k, v in os.environ.items() if k != "LPI_EXPORT_DIR"}
run = subprocess.run([sys.executable, "-B", str(tmp / "reconcile.py")], capture_output=True, text=True, env=env)
rows = list(csv.DictReader(open(str(tmp / "tracker.csv"), newline="", encoding="utf-8"))) if (tmp / "tracker.csv").exists() else []
check("R1 the whole tool writes the same days", run.returncode == 0 and [r["App Sent"] for r in rows] == [c["day"] or "" for c in cases], (run.returncode, run.stderr[-200:], len(rows)))
shutil.rmtree(str(tmp), ignore_errors=True)
print("real_sends_check: %s (%d checks, %d failure(s))" % ("FAIL" if failures else "PASS", checks, len(failures)))
sys.exit(1 if failures else 0)

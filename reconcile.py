#!/usr/bin/env python3
"""reconcile.py (born v0.4.6): write the app's exported truth into tracker.csv.

THE LANE. The app's boot auto-export lands infrabot_state_YYYY-MM-DD.json in
the resolved export dir (LPI_EXPORT_DIR when set, else repo-local exports/
beside this script; the same destination seam serve.py resolves).
This tool reads the NEWEST export by modification time, never writes or
deletes anything in that dir, and upserts one tracker row per comm card.

OWNERSHIP LAW (the agreed mapping philosophy, generic form). Every column
except Notes is APP-OWNED and mechanically rewritten on every run, verbatim
from the export. Notes is HUMAN-OWNED: this tool never writes it, and an
existing Notes cell survives every run byte-for-byte. A private
reconcile needs an agreed translation table because its tracker already
speaks a human status vocabulary; this tracker is born app-vocabulary, so
the philosophy degenerates to verbatim pass-through with zero translation
and therefore zero conflict class. Narrative stays human-authored; the tool
writes state, not story.

FIELD DERIVATIONS, the two that are not verbatim:
  App Sent        the day the card was really sent, by the rule the page's
                  own reports read (derive_sent): the day on the card first,
                  then the local date of the first 'sent' entry that was not
                  taken back straight after. Blank for a plan and for a send
                  taken back.
                  Local means THIS machine's timezone, the generic analogue
                  of the private reconcile's fixed home zone; the stored
                  timestamp is a UTC instant.
  App Went Quiet  local date of the ghosted statusHistory entry (the
                  auto-flagged one where present, else any ghosted entry).
                  Blank when the card never went quiet.

A CELL IS TEXT. An app-owned cell that begins with a sign a spreadsheet
reads as the start of something else (= + - @, a tab, a line end) is written
with one apostrophe before it, so it shows as the text it is; a phone number
keeps its + and every digit. The tool takes that apostrophe off when it reads
its own rows back, so a comparison is always against the app's true text. The
state file and the export are not touched, and neither is Notes.

RECORD LAW. A tracker row whose App ID no longer appears in the export is
CARRIED UNTOUCHED, never deleted: the live app view is not the record, and a
wiped or deleted card must not erase its trail here.

IDEMPOTENT. Two runs on identical inputs write identical bytes (the second
run reports 0 added / 0 updated). No clock, no run-time metadata in any
output; the write is atomic (temp file + os.replace).

FAIL-VISIBLE. No export dir, no export file, unparseable JSON, a payload
that is not a state export, a tracker header this tool does not recognize,
or a duplicate App ID already in the tracker: loud stderr, exit 2, nothing
written. A missing tracker.csv is the one forgiven absence: it is a tracked
template whose only content is the header, so it is recreated and the report
says so.

THE ENVIRONMENT GUARD. When LPI_EXPORT_DIR is set AND resolves
outside this repo, the tool REFUSES before reading anything: this tool
writes the tracked template tracker.csv, so reconciling a private export
dir would write real rows into a publishable repo. The refusal names the
resolved dir and the override flag, exits 2, and touches no file. The
repo-local exports/ default is unaffected, and an LPI_EXPORT_DIR that
resolves inside the repo runs normally. Override is explicit and off by
default: --allow-outside-export-dir.
"""
import csv
import datetime
import io
import json
import os
import pathlib
import re
import sys

APP_ROOT = pathlib.Path(__file__).resolve().parent
TRACKER = APP_ROOT / "tracker.csv"
EXPORT_GLOB = "infrabot_state_*.json"

HEADER = ["App ID", "Person", "Company", "Target", "City",
          "App Status", "App Section", "App Sent", "App Went Quiet", "Notes"]
HUMAN_FIELDS = ("Notes",)  # never written by this tool
ALLOW_OUTSIDE_FLAG = "--allow-outside-export-dir"


def resolve_exports_dir():
    """Same seam as serve.py: LPI_EXPORT_DIR wins, else repo-local exports/."""
    env = os.environ.get("LPI_EXPORT_DIR")
    if env:
        return pathlib.Path(env).expanduser()
    return APP_ROOT / "exports"


def fail(msg):
    sys.stderr.write("RECONCILE FAILED: %s\n" % msg)
    sys.exit(2)


def guard_outside_export_dir(exports_dir, argv):
    """The environment guard: refuse an env-set export dir outside
    the repo unless the override flag is explicit. Runs BEFORE any read, so
    a refusal proves nothing was opened and nothing was written."""
    if not os.environ.get("LPI_EXPORT_DIR"):
        return
    if ALLOW_OUTSIDE_FLAG in argv:
        return
    resolved = exports_dir.resolve()
    try:
        resolved.relative_to(APP_ROOT)
        return
    except ValueError:
        pass
    sys.stderr.write(
        "RECONCILE REFUSED: LPI_EXPORT_DIR resolves outside this repo:\n"
        "  %s\n"
        "This tool writes the tracked template tracker.csv; reconciling a\n"
        "private export dir would write real rows into a publishable repo.\n"
        "Nothing was read and nothing was written. To do it anyway, re-run\n"
        "with %s.\n" % (resolved, ALLOW_OUTSIDE_FLAG))
    sys.exit(2)


def newest_export(exports_dir):
    if not exports_dir.is_dir():
        fail("export dir does not exist: %s "
             "(boot the app once so it exports, or set LPI_EXPORT_DIR)" % exports_dir)
    candidates = sorted(exports_dir.glob(EXPORT_GLOB), key=lambda p: p.stat().st_mtime)
    if not candidates:
        fail("no %s in %s "
             "(boot the app once so it exports, or set LPI_EXPORT_DIR)"
             % (EXPORT_GLOB, exports_dir))
    return candidates[-1]


def load_export(path):
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except ValueError as e:
        fail("export is not valid JSON: %s (%s)" % (path.name, e))
    # The same shape check the app's importStateFile and serve.py run.
    if not isinstance(payload, dict) or not isinstance(payload.get("comms"), list):
        fail("not an infrabot state export (no comms list): %s" % path.name)
    return payload


def local_date(iso_utc):
    """UTC instant string -> this machine's local YYYY-MM-DD. '' on garbage."""
    if not iso_utc or not isinstance(iso_utc, str):
        return ""
    try:
        dt = datetime.datetime.fromisoformat(iso_utc.replace("Z", "+00:00"))
    except ValueError:
        return ""
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=datetime.timezone.utc)
    return dt.astimezone().date().isoformat()


def instant(value):
    """A stored instant as a time with its zone (UTC when it names none), or None."""
    try:
        dt = datetime.datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=datetime.timezone.utc)


def history_is_whole(comm, rows):
    """historyIsWhole in infrabot.html: the card carries the mark of one made
    since every move wrote its row, and its rows bear that out."""
    return (comm.get("historyWhole") is True and bool(rows)
            and rows[-1].get("status") == comm.get("status")
            and all(not r.get("auto") or (i > 0 and rows[i - 1].get("status") == "sent")
                    for i, r in enumerate(rows)))


def derive_sent(comm, history):
    """The day a card was really sent, or ''. The page's own rule (sentRecord in
    infrabot.html); tests/send_cases.json holds both to one list of cases. A
    sent row counts unless a draft or scheduled row straight after it took it
    back; one that was answered, went quiet or was closed stood. The day on the
    card comes first, then the first standing row's own; a day later than the
    end of that send, on a card gone on to its next message, is the next one's.
    A card from before every move wrote its row counts by its day when its
    status says it went out and its rows do not say otherwise. A card whose
    history is whole is not read that way (history_is_whole)."""
    status = str(comm.get("status") or "").lower()
    rows = [e for e in history if isinstance(e, dict)]
    given = str(comm.get("sentDate") or "").strip()
    try:
        starts = datetime.datetime.strptime(given, "%Y-%m-%d")
        day = given
    except ValueError:
        starts, day = None, local_date(given)
    back = status in ("draft", "scheduled")
    live = stood = end = prev = None
    ever = on_next = False
    again, kept = [], 0
    for row in rows + ([{"status": status}] if back else []):
        now = row.get("status")
        if now == "sent":
            ever, on_next = True, False
            again += [row] if stood else []
            live = live or row
        elif now in ("draft", "scheduled"):
            on_next = True
            if prev == "sent":
                live, again = stood, again[:kept]
        elif now in ("replied", "ghosted", "dead"):
            kept = len(again)
            if prev == "sent" and not stood:
                stood, end = live, row.get("timestamp")
        else:
            continue
        prev = now
    if live:
        begins, ends = starts.astimezone() if starts else instant(given), instant(end)
        later = (on_next or again) and begins and ends and begins > ends
        if day and not later and day not in [local_date(r.get("timestamp")) for r in again]:
            return day
        had = str(again[0].get("had")) if again else ""  # the first send's day, put aside by the next one
        kept_day = len(had) == 10 and ends and instant(had) and instant(had) <= ends
        return had if kept_day else local_date(live.get("timestamp"))
    if history_is_whole(comm, rows):
        # No sent row stands. A reply says that something was sent, and so does a
        # card first logged as quiet or closed: the day on the card is that send's,
        # unless it is later than the reply or that first row.
        said = [r for r in rows if r.get("status") == "replied"][-1:] or [
            r for r in rows[:1] if r.get("status") in ("ghosted", "dead")]
        begins = starts.astimezone() if starts else instant(given)
        ends = instant(said[0].get("timestamp")) if said else None
        return day if said and not (begins and ends and begins > ends) else ""
    if back:
        return ""
    if not day or status in ("sent", "replied"):
        return day
    if status not in ("ghosted", "dead"):
        return ""
    if any(row.get("auto") for row in rows):  # the sweep moves only a sent card
        return day
    away = [row for row in rows if row.get("status") in ("ghosted", "dead")]
    before = [row for row in rows if row.get("status") not in ("ghosted", "dead")]
    if not before or before[-1].get("status") == "replied":
        return day
    if before[-1].get("status") != "draft" or ever:
        return ""
    if starts and away:  # put away before the day it was planned for
        shut = instant(away[-1].get("timestamp"))
        if shut and starts.astimezone() > shut:
            return ""
    return day


def derive_went_quiet(history):
    ghosted = [e for e in history
               if isinstance(e, dict) and e.get("status") == "ghosted"]
    for entry in ghosted:
        if entry.get("auto"):
            return local_date(entry.get("timestamp"))
    return local_date(ghosted[0].get("timestamp")) if ghosted else ""


def mechanical_row(comm):
    history = comm.get("statusHistory")
    history = history if isinstance(history, list) else []
    return {
        "App ID": str(comm.get("id", "")),
        "Person": comm.get("person", "") or "",
        "Company": comm.get("company", "") or "",
        "Target": comm.get("target", "") or "",
        "City": comm.get("city", "") or "",
        "App Status": comm.get("status", "") or "",
        "App Section": comm.get("section", "") or "",
        "App Sent": derive_sent(comm, history),
        "App Went Quiet": derive_went_quiet(history),
    }


# Apostrophes of the text's own come first, so that a text which has one is
# told apart from a text which was given one.
NOT_AS_TEXT = re.compile("'*(?:[\\t\\r\\n]|\\s*[=+\\-@\uff1d\uff0b\uff0d\uff20])")


def as_text(value):
    return "'" + value if isinstance(value, str) and NOT_AS_TEXT.match(value) else value


def true_text(cell):
    return cell[1:] if isinstance(cell, str) and cell[:1] == "'" and NOT_AS_TEXT.match(cell) else cell


def on_app_cells(row, change):
    return {k: v if k in HUMAN_FIELDS else change(v) for k, v in row.items()}


def csv_line(row):
    """One row, ended by a line feed. The writer quotes a carriage return only
    when its own line end holds one, so it writes that and the end is swapped."""
    out = io.StringIO(newline="")
    csv.DictWriter(out, fieldnames=HEADER, lineterminator="\r\n").writerow(row)
    return out.getvalue()[:-2] + "\n"


def read_tracker():
    """Existing rows in file order, plus an App ID index. Fail on any header
    drift or duplicate key: a surprising tracker is a thing to report, never
    to guess through."""
    if not TRACKER.exists():
        return [], {}, False
    with open(TRACKER, newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        if reader.fieldnames != HEADER:
            fail("tracker.csv header is not the template header; refusing to "
                 "guess through a hand-restructured tracker. Expected: %s"
                 % ",".join(HEADER))
        rows = [on_app_cells(r, true_text) for r in reader]
    index = {}
    for i, row in enumerate(rows):
        key = row.get("App ID", "")
        if key in index:
            fail("duplicate App ID %r in tracker.csv; fix the tracker by hand "
                 "before reconciling" % key)
        index[key] = i
    return rows, index, True


def main():
    exports_dir = resolve_exports_dir()
    guard_outside_export_dir(exports_dir, sys.argv[1:])
    export_path = newest_export(exports_dir)
    payload = load_export(export_path)
    rows, index, existed = read_tracker()

    comms = sorted(payload["comms"], key=lambda c: str(c.get("id", "")))
    added = updated = unchanged = 0
    for comm in comms:
        mech = mechanical_row(comm)
        key = mech["App ID"]
        if key in index:
            row = rows[index[key]]
            before = {k: row.get(k, "") for k in mech}
            if before == mech:
                unchanged += 1
            else:
                row.update(mech)  # human fields untouched by construction
                updated += 1
        else:
            new_row = dict(mech)
            for h in HUMAN_FIELDS:
                new_row[h] = ""
            rows.append(new_row)
            index[key] = len(rows) - 1
            added += 1

    carried = len(rows) - added - updated - unchanged

    tmp = TRACKER.with_name(TRACKER.name + ".tmp")
    with open(tmp, "w", newline="", encoding="utf-8") as f:
        f.write(csv_line(dict(zip(HEADER, HEADER))))
        f.writelines(csv_line(on_app_cells(row, as_text)) for row in rows)
    os.replace(tmp, TRACKER)

    print("reconciled %s -> %s" % (export_path.name, TRACKER.name))
    print("export dir: %s (%s)" % (
        exports_dir,
        "LPI_EXPORT_DIR" if os.environ.get("LPI_EXPORT_DIR") else "repo-local default"))
    if not existed:
        print("tracker.csv was missing; recreated from the template header")
    print("cards in export: %d | rows added: %d | updated: %d | unchanged: %d "
          "| carried (in tracker, not in export): %d"
          % (len(comms), added, updated, unchanged, carried))


if __name__ == "__main__":
    main()

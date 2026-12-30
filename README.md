# infrabot

infrabot is a single-file HTML console for outreach, built so your AI agent
does the researching and drafting and you do the sending. It runs on your
machine: one HTML file, one small Python server, no build step, no
dependencies beyond Python 3 and a browser. This README describes v0.23.21.

## What it does

The app has four tabs.

- **OVERVIEW.** A world map with your cities pinned, live clocks, a
  month-by-month chart (one line each for drafted, sent, replied, archived,
  calls, rooms attended and people met, from the first month you have to
  this one, a diamond marked NEW where a kind first appears, the month and
  the number under a hover or a tap; the same figures as the REPORTS tab,
  drawn as inline SVG with no library and no request), today's counters
  under it, and your profile: home city, time zone and what you offer, each
  with what it drives.
- **NETWORK.** The people you know, the in-person events you are
  considering and the phone calls you are about to make, behind six pills:
  CONTACTS, ACQUAINTANCES, CANDIDATES, SELECTED, ATTENDED and CALLS, each
  with its count; SKIPPED rooms sit folded at the foot of CANDIDATES, and a
  city filter narrows every events pill. Event cards sit in the call card's
  frame, one per row. BLOCK HOST on any event card, beside SKIP, asks once
  and puts the room's host (and its co-hosts) on the block list: absolute
  and permanent, nothing of theirs is imported or shown again on any
  surface, their open rooms are skipped, their attended rooms keep their
  state and leave the pills, and the people you met there stay. The list
  is in the settings drawer under BLOCKED HOSTS, where UNBLOCK is the only
  way off it. An import folds one room listed under two links into one
  card (the same platform event id, or the same title, start and venue)
  and names the other listing's group as a co-host on the card.
  Every person carries a tier. A CONTACT is someone you have had a live
  conversation with: the full card (company, website, email, CHANNEL,
  city, intel), the gold mark, a COUNCIL button and an ACQUAINTANCE
  button that moves them to that tier. An ACQUAINTANCE is someone you
  met in a room: a name, a CHANNEL, the rooms you met them at and notes,
  with a CONTACT button that moves them up; the people you type into an
  event's MET box (one name per line or comma separated; saving links
  each name to the person of that name or creates one) start as
  acquaintances, and every tier change is recorded with its time. ATTENDED
  shows the rooms whose date falls in the current month and ACQUAINTANCES
  the people met this month; earlier ones leave their pill untouched and
  appear under ROOMS and MET in that month's report. CALLS holds one brief
  per company you dial: the company, its location, the number (a tap-to-dial
  link), the website, the hook (the one reason for the call), the support
  (citations, each with the exact words, the page they read on and the day
  you checked it; a citation with no page, no date or a flag reads
  UNVERIFIED on the card), the attempts (every dial a dated line carrying
  exactly one disposition from a fixed list: no answer, voicemail left,
  gatekeeper, connected, callback booked, not interested, wrong number,
  and a note), and the follow-through: the person you were given, typed as
  "Name (number or channel)", the one place for the name; it links to the
  Network person of that name or creates one, and a changed spelling on
  the brief renames the linked person. The briefs sit in five pipeline
  stages, each a section with its count and all five counts on the CALLS
  pill: QUEUED (no dial yet), ATTEMPTED (dialed, nobody reached),
  CONNECTED (the last line connected), FOLLOW-UP (a callback booked or a
  person to reach) and CLOSED (folded at the foot). The stage is read from
  the record and never typed: the LOG row on the card stamps a line now
  with the disposition you pick, a terminal disposition closes the brief,
  a later dial reopens it, CLOSE and REOPEN are the hand acts, and the
  form's ATTEMPTS box takes the lines typed (a date, an optional time,
  the disposition, then any note; a line with none of the seven is
  refused). Each brief spans the pane, one per row. A brief is written by
  your agent through the state door or typed in the form, where SUPPORT,
  ATTEMPTS and NOTES each open in the fullscreen editor the message body
  has; the page generates none of it.
- **COMMUNICATIONS.** Draft cards, one per message. A card carries the
  person, the company, the address, a one-line hook (why they would care and
  what you are handing them), its sources (one row per claim the hook or the
  body makes about the recipient: the claim, the page it sits on, where on
  that page to the paragraph, and for a body claim the sentence it
  supports), the subject and the body. The DRAFTS view shows one draft at a
  time across the pane, with PREVIOUS and NEXT, the whole body, and under
  each body sentence a source row names, that row: the claim, the page as a
  link, the place on the page. The hook and the sources are
  written by your agent or typed in the card's form; the page never
  generates them. A card whose address is a
  CONTACT's email carries the gold mark; one whose address is an
  ACQUAINTANCE's reads IN NETWORK, plain. Cards move DRAFT to
  SCHEDULED to SENT (and REPLIED); a sent card with no reply after five days
  is marked WENT QUIET automatically; CLOSED is your call. A filter row
  switches between drafts, the pipeline, the archive and monthly reports
  (each month rolls up drafted, sent, replied, archived, calls made, rooms
  attended and people met, on screen and in a downloadable text file),
  and EXPORT STATE / IMPORT STATE buttons sit under the same tab.
- **VAULT.** Insights you want to keep, and an artifact ledger of the things
  you made.

There is no send button. You copy a message into your own email client and
send it yourself, then flip the card's status.

**The crew.** Optional. Save a Groq API key in the COMMUNICATIONS tab and two
model slots come alive. Click COUNCIL on a card and the slots read the draft
and revise it; each slot keeps a short memory of its last exchanges. With a
key present the page reads Groq's model catalog at load, after a key save, and
whenever a model id stops answering, then fills each slot from a model family
(an OpenAI open-weight model for slot A, a Qwen model for slot B): slot A's
preferred id if it is live, else the newest live model in the family, else the
newest from a vendor other than the other slot's, else the slot reads NO
SECOND VOICE. No model id is pinned in the code, so a retired model never
strands a slot. The labels say what is actually running. The prompt the crew
judges by lives inside `infrabot.html`; edit it to impose your own definition
of send-worthy. The key stays in your browser's storage and is never exported.

**Blocked hosts.** The settings drawer lists every host you blocked from a
room card, with the date, and an UNBLOCK button on each: the one way a host
leaves the list. The list rides the state export and survives both IMPORT
JSON and the snapshot load (the file's rows and yours become one list), and
the state file merge carries it like every record. A room whose host is on
the list is refused at import and counted in the toast, is never shown, and
stays on the file as it was.

**Data.** The settings drawer has EXPORT JSON (the whole state), IMPORT JSON
(a full replace; it refuses a state export, which holds only part of the
book and goes in through IMPORT STATE), IMPORT DRAFTS (adds draft cards
from a text file of
prospect blocks, never replaces), STATUS MIRROR (a text summary of your
SENT and SCHEDULED decisions), and WIPE ALL DATA.

## How to run it

```bash
git clone https://github.com/LearningProducers/infrabot.git
cd infrabot
python3 serve.py
```

Then open http://127.0.0.1:8119/infrabot.html. `python3 serve.py --detach`
starts the server in the background (no terminal window has to stay open)
and `python3 serve.py --stop` ends it; the log and PID sit under `state/`.

The two double-click launchers, `open-infrabot.command` (start detached,
open the browser, exit) and `stop-infrabot.command`, expect the clone at
`~/lpi/infrabot`; they read the `INFRABOT_DIR` environment variable when it
is set, and otherwise serve that path. From a clone anywhere else, use the
`serve.py` commands above. A second launcher start while the server runs
only opens the browser; a second `--detach` says it is already serving and
starts nothing.

The server keeps your state in `state/infrabot_state.json` and the browser
keeps its own copy. With the server down the app keeps working from browser
storage; when the server returns, each record syncs by whichever copy is
newer, and a record the server file no longer carries is dropped from the
tab unless the tab created it in the meantime or has it open for editing.

A file that leaves out many records at once is asked about first. When a read
would drop three records or more, or two or more from a list the file carries
empty, the tab keeps them, puts them back in the file, and shows one line that
stays until you answer: THE STATE FILE LEFT OUT N RECORDS, with KEEP THEM and
DELETE THEM. So another program that means to delete three or more records
will see them come back until you press DELETE THEM, and so will a second
browser that still holds an old copy. With two tabs open, KEEP THEM answers for
the records its own line counted, and any the other tab kept since are asked
about next. DELETE THEM asks first, in the same line and with the names. YES
deletes the records it named that are still kept, and no others. NO, GO BACK
brings the line back.

With two tabs open you can type in one while a question of the browser, such as
Delete this card, stands in the other. After your answer the page looks for the
newest book first, so what you typed stays. That takes a moment: a tab closed
within it has not saved the answer, and the card is still there.

WIPE ALL DATA holds in a second browser too. The state file keeps the instant
of the wipe (`wipedAt`), and a browser that reads a later one than its own lets
its old copy go: the cards, people, rooms, artifacts, calls and blocked hosts
the file no longer has. So a wipe made by mistake empties the second browser's
copy as well. The server's own backup of the file, under `state/backups/`,
stays. A record that browser made or changed and had not yet saved comes back,
and its insights, profile and council threads stay, since the state file never
carries those.

A backup put back with IMPORT JSON after a wipe stays, in whichever browser you
import it. A wipe holds once its save has reached the state file. Until then,
closing or reloading the page that wiped takes the wipe back. So if `serve.py`
was stopped when you wiped, close Infrabot in that browser before you import a
backup in another one: left open, its save removes the backup too.

Network calls, all of them: Groq's API, only when you use the crew; and
GitHub, only when the launcher fast-forwards a clean `main` checkout to the
newest build before serving (it says so in one line when it cannot, and
never forces). Everything else is loopback on your machine.

On open, when the state changed since the last export, the app writes a
state export through the server into a repo-local `exports/` folder (with
the server down it falls back to a browser download). To send exports
somewhere else, set `LPI_EXPORT_DIR` in the env file the launcher sources,
`~/lpi/infrabot.local.env`; `reconcile.command` refuses an export dir
outside the repo by default and names the override flag.

## Onboard your agent

Paste this into your coding agent from the repo root:

> You are my agent for infrabot, a single-file local-first outreach console
> in this repo. Read the header banner of infrabot.html first; it is the
> file map and the law of the codebase. The loop: you research prospects and
> write them into my browser dashboard as cards; I review and send every
> message by hand; nothing auto-sends, ever. reconcile.py turns my exports
> into tracker.csv, the master record. If a WOODSHOP.md exists in this
> clone, treat it as my queue: when I ask for improvements, work from it.
> Confirm you have read the banner, then ask me for my first prospecting
> criteria.

**The block format your agent writes.** IMPORT DRAFTS reads a plain text
file. Each prospect is a block that opens with a `PROSPECT <n>` header line
(the text after the separator becomes the card's city), then labeled lines,
then the body under a `Body:` label:

```
PROSPECT 1 - <city>
Company: <company>
Target: <person>
Email: <address>
Source URL: <where you found them>
Website: <their site>
Subject: <subject line>
Hook: <one line: why they would care, what you are handing them>
Sources: <a claim> <the page URL> <where on the page> || <the body sentence it supports>
Body: <the message, as many lines as it takes>
```

One `Sources:` line per claim the hook or the body makes about the
recipient, each on a single line. The words before the URL are the claim,
the words after it say where on the page it sits (to the paragraph), and
the text after `||` is the body sentence the row supports, word for word; a
row for a hook claim leaves the `||` part off.

A block with no body, or with neither an address nor a URL, is skipped and
counted, never carded. A `dossier.txt` placed beside the page is read the
same way at load; it is gitignored.

**The state door, for an agent that reads and writes cards itself.** While
`serve.py` runs, the whole state is one JSON document behind two loopback
calls, the same two the page uses. `GET http://127.0.0.1:8119/state`
returns it with a `rev` number (404 with `"rev": 0` before the first sync).
`POST /state` with a body of `{"baseRev": <that rev>, "state": <the whole
document, comms and network lists included>}` replaces it and answers
`{"rev": <rev + 1>}`; send it as `Content-Type: application/json`, or it
answers 415 and writes nothing. A `baseRev` that is no longer current
answers 409 with the current `rev` and writes nothing, so read again,
re-apply your change, and post again. A 409 also comes back when another
writer has held the file for five seconds: do the same. Every accepted write
first copies the prior file under `state/backups/`. A state file that is not
whole is never replaced: both calls answer 500 and say why, and a copy of it
is kept under `state/backups/`. A list the body leaves out stays as the file
has it; an empty list empties it (an open tab asks first, above, when that
or any other write leaves out many records). Change only the records you
mean to change,
keep every other key as read, and stamp each changed record's `updatedAt`
with the current time.

An open tab merges the file field by field:

- A field changed on one side stands.
- When both sides changed the same field, the tab keeps its own value and
  asks which stays. The next two are the exceptions.
- A status or a tier goes by its history. The rows of both sides are joined,
  the newest row is the status, and the tab asks when the other side said
  something else; for a call, only when one side closed it and the other did
  not. A card's `sentDate` and an artifact's `delivered` go with the status:
  when both sides changed the day, the file's stands, unless the newest row
  is the tab's. So give a new status its own row in `statusHistory`, or a new
  tier its own row in `tierHistory`, with the current time as its
  `timestamp`.
- The lists `history`, `touches`, `sources`, `support`, `met`, `coHosts` and a
  call's `attempts` are joined with no question, so a row one side took out
  can come back.
- `updatedAt` decides for a record the tab has not read from the file before:
  there the later copy wins.

A note onto one card, end to end:

```bash
curl -s http://127.0.0.1:8119/state > s.json
python3 - <<'EOF'
import json, datetime
d = json.load(open("s.json")); rev = d.pop("rev")
for p in d["network"]:
    if p["name"] == "Ada Example":
        p["notes"] = "met at the demo night; wants the deck"
        now = datetime.datetime.now(datetime.timezone.utc)
        p["updatedAt"] = now.strftime("%Y-%m-%dT%H:%M:%S.") + "%03dZ" % (now.microsecond // 1000)
json.dump({"baseRev": rev, "state": d}, open("post.json", "w"))
EOF
curl -s -X POST http://127.0.0.1:8119/state -H 'Content-Type: application/json' --data @post.json
```

## The call card

A call card is read in the minute before you dial. It is organized in the
order a call runs, five sections, for any line of work. Take a landscaping
crew pitching a property manager at an invented Example Plaza:

1. **THE DOOR.** Who picks up and what to ask for at that layer, one or two
   lines. *front desk; ask for whoever handles vendor contracts.* Nothing
   renders when it is empty.
2. **WHY NOW.** The hook: the one reason this company, this week. *Their
   services page says they take new grounds contracts in the fall.*
3. **THE CASE.** One citation per line, their words with the page and the
   day you checked it, each followed by `=>` and the one sentence you argue
   back for that cited point:

   ```
   2026-10-28 https://example.com/services "We only hire crews with a 4-season portfolio." => Our crew has run four seasons on the Example Plaza grounds.
   ```

   The card shows the quote, the page as a link with its CHECKED or
   UNVERIFIED pill, and your answer under it. The answer never changes the
   pill; a line that fails the check still fails it with an answer written.
   A line may carry no `=>` at all. The split is on the last `=>` in the
   line, so a quote that itself contains an arrow keeps it.
4. **THE ASK.** One line: what a win on this call is. *a 20-minute walk of
   the property next week.* Nothing renders when it is empty.
5. **ATTEMPTS, FOLLOW-THROUGH, NOTES.** Every dial as a dated line with its
   disposition, the one person to follow through with, and your notes.

The fields keep their stored names (`door`, `hook`, `support` with `answer`
on each line, `ask`). A card saved before v0.23.0 has no door, no ask and no
answers; it renders exactly as it did.

## The loop

1. **Your agent researches and drafts.** It writes the blocks; you import
   them, or it drops them in `dossier.txt`. The cards are filled before you
   open the app.
2. **You open the app and judge.** Fire the crew on a draft if you want a
   second opinion, and revise until it is send-worthy.
3. **You send by hand**, from your own email client, and flip the status.
4. **One double-click closes the books.** Reload (the app exports its
   changed state, key stripped), then double-click `reconcile.command`:
   `tracker.csv` updates to match, statuses and dates, nothing stale. The
   Notes column is yours; the tool never writes it.
   A cell that begins with `=`, `+`, `-` or `@` gets an apostrophe before
   it, so a spreadsheet shows it as text.

## The workshop pattern

Keep a `WOODSHOP.md` in your clone. It is gitignored, so it never leaves your
machine. Queue what you want the app to do next and point your agent at it.

## Tests

Every check in `tests/` runs standalone from the repo root against the real
`infrabot.html` and the real launcher scripts, with invented fixtures:
`node tests/<name>.js` or `python3 tests/<name>.py`.

## What changed since v0.7.0

- **v0.8.0.** Crew slots resolve from Groq's live catalog; no model id is
  pinned in the code; labels derive from the running id.
- **v0.9.0.** The hook line: a card carries one line saying why the person
  would care and what you are handing them, written by your agent or typed
  in the form, never generated in the browser.
- **v0.10.0.** The drop rule: a record the server file no longer carries is
  dropped from the tab unless the tab created it since its last sync, so a
  restored state file holds.
- **v0.11.0.** The met links: an event's MET box takes names and links or
  creates contacts; contacts carry a CHANNEL field and the rooms they were
  met at; one status act behind the event form's select and the card's
  buttons.
- **v0.12.0.** The room pills: CONTACTS, CANDIDATES, SELECTED and ATTENDED
  on the NETWORK bar, SKIPPED folded, the city filter on every events pill;
  ATTENDED shows this month's rooms and earlier rooms print in their
  month's report under ROOMS.
- **v0.13.0.** The tier: every person is an ACQUAINTANCE or a CONTACT
  (the gold mark is the contact mark), a tier move on each card, a TIER
  select on the contact form, the ACQUAINTANCES pill through the same
  month window, people met printing in the month report under MET.
- **v0.13.1.** The tier words: an acquaintance card carries no tier
  label; the tier move on a card reads CONTACT or ACQUAINTANCE, the tier
  it moves the person to; the TIER select's note follows.
- **v0.13.2.** The gold predicate: one rule decides the gold mark on both
  tabs, the tier; a communication card is gold only when its address is
  a CONTACT's, reads IN NETWORK plainly when it is an ACQUAINTANCE's, and
  reads nothing when nobody matches.
- **v0.13.3.** The trail links: a URL inside a communication card's
  discovery trail is a link, the same link the event card's Verify line
  renders (new tab, no referrer, the URL itself as the text); the text
  around it and a trail with no URL render as before.
- **v0.14.0.** The calls pill: a CALLS pill on the NETWORK bar holding one
  brief per company you dial (company, location, a tap-to-dial number, the
  website, the hook, citations with a check date and an UNVERIFIED flag, the
  follow-through name that links or creates a Network person); a `calls` key
  on the state export and the state door.
- **v0.15.0.** The wide brief: a call card spans the pane, one per row, its
  text a size up; the phone-note field is gone (a number's note lives in
  NOTES); SUPPORT shows a live preview with clickable pages; NOTES sits
  beside one FOLLOW-THROUGH field; both textareas open in the fullscreen
  editor the message body uses.
- **v0.15.1.** The text links: every URL in a communication's discovery
  trail, hook and body opens from the form (a link line under each field
  lists the URLs it carries) and from the card (the hook and the body
  preview render their URLs as the trail already did; a URL the preview's
  cut would split is carried whole).
- **v0.15.2.** The readiness verdict: asked whether a draft is ready to
  send, a council slot answers YES or NO alone on its first line, decided by
  the outreach doctrine in its prompt, then the reasons in plain words; it
  no longer defers to another judge. A claim the draft makes about the
  recipient is your research, so the slot says "unverifiable from here",
  never "fabricated".
- **v0.16.0.** The sources: a communication card carries one source row per
  factual claim its hook makes (the claim, the page it sits on, the page
  section), shown under the hook with each page a link and an UNSOURCED
  HOOK mark when a hook has none; the discovery trail box is gone and the
  URLs the saved trails held become source rows on every card; a council
  slot judges addressing (a generic inbox gets "Hello," and no name; since
  v0.19.2 a name only when the source rows verify a one-person operation),
  the hook's sources, and the email shape (salutation line, blank line, body,
  blank line, the link as its own paragraph, nothing after).
- **v0.17.0.** The call on the Communications tab: a completed call shows
  there as its own card in the PIPELINE view, outbound, channel PHONE, with
  its outcome, follow-through and the day it was made, sorted among the
  email cards and counted in the pill; derived from the call record at
  render, nothing written, and the Network tab's calls work as before. The
  nameless salutation a council slot uses is "Hi," alone.
- **v0.18.0.** Calls in the month report: a completed call is a figure in
  its month's report, on the month card and in the downloaded .txt (a
  Calls line in the summary and a CALLS section with the company, the
  location, the day, the outcome when the record carries one and the
  follow-through when one was given), counted by the day it was made from
  the same call record the Communications tab's phone card derives from,
  so a call is counted once.
- **v0.19.0.** One draft at a time, and a source under every claim: the
  DRAFTS view shows one card across the pane with PREVIOUS and NEXT and the
  whole body; a source row covers a claim in the hook or the body, says
  where on the page the claim sits to the paragraph, and can name the body
  sentence it supports, which the card then shows the row under; a row
  whose sentence the body no longer carries is listed, marked NOT IN BODY.
  A council slot answers NO to a body sentence about the recipient that no
  row supports, and cuts such a sentence when it rewrites.
- **v0.19.1.** The notes divider: a call card's notes render one note per
  line with a thin glowing rule in the console's teal between one note and
  the next, nothing after the last; the stored notes and the form are
  untouched.
- **v0.19.2.** The greeting rule: a council slot opens a draft to a generic
  inbox (info@, hello@, contact@ and their kind) with "Hi," alone unless the
  card's source rows verify the company as a one-person operation, which
  takes two of three rows: a team page naming one person, a site or blog
  bylined only by the founder, a public company profile listing one
  employee; one location is no longer enough, and a named salutation at a
  generic inbox with fewer than two such rows is NO, named as the missing
  evidence. A person's own address still gets that person's name. The first
  sentence of a draft tells the recipient something his page does not say,
  never a reason for NO. "push back", in any form, is banned in a
  communication. Doctrine text, tests and this README; no code change.
- **v0.20.0.** The overview: a month-by-month chart under the clocks, one
  line per kind of outreach (drafted, sent, replied, archived, calls, rooms
  attended, people met), one point per month from the first month in your
  data to the current one, a diamond marked NEW on the first month a kind
  had a count, the month and the number shown on hover or tap; inline SVG
  built in the page, no library, no network call, every color a theme
  token. The figures come from the helpers the REPORTS tab's month card and
  .txt download read, so the three agree by construction. The OPENED THIS
  MONTH table is gone. The TODAY counters sit under the chart with one-word
  labels, and ROOMS counts the month's attended rooms by event date, the
  chart's own last point. The YOU block is three fields, home city (the map
  pin), time zone (the clocks) and what you offer (read by the crew), with
  EDIT; the set-up pitch is gone.
- **v0.21.0.** Block host: a BLOCK HOST button on every event card puts the
  room's hosts on a block list in the state (name, the platform's organizer
  id when the feed wrote one, the instant); absolute and permanent: a
  blocked host's rooms are refused at import, hidden on every surface, kept
  on the file at the merge, and the list survives the export, both
  full-replace imports and the merge; UNBLOCK in the settings drawer is the
  only way off. An event carries `organizerId` and `coHosts`; the import
  dedupes on the platform event id and on title, start and venue beside the
  link, folding the other listing's group in as a co-host. Event cards sit
  in the call card's frame, one per row, the body a size up.
- **v0.22.0.** Call dispositions: five pipeline stages on the CALLS pill
  (queued, attempted, connected, follow-up, closed), each a section with
  its count and all five counts in the pill; every dial a dated line on
  the brief (`attempts`: the instant, one disposition from the fixed seven,
  a note), logged from the card's LOG row or typed in the form's ATTEMPTS
  box; the stage read from the record and never typed (`closedAt` the one
  close mark, set by CLOSE or a terminal disposition, cleared by REOPEN or
  a later dial); the follow-through field the one place for the name, the
  Network person renamed or relinked to it; a call made is a dial in the
  month report and the chart; a brief from before reads ATTEMPTED on its
  recorded dial and a skipped one reads CLOSED.
- **v0.23.0.** The call card organized for the dial: THE DOOR, WHY NOW,
  THE CASE with "=>" answers on cited lines, THE ASK.
- **v0.23.1.** The wide backdrop: the backdrop under a wide form (the
  expanded call, room, artifact and comm cards) is opaque, and body scroll
  is locked while one is shown and restored when it hides, so the page
  behind can neither show through nor move under it. Small modals keep
  their translucent backdrop.
- **v0.23.2.** The send date: a comm marked sent through the form, the
  card's DONE or its revive records the send, a status history entry and
  a send date on the home day. The went-quiet sweep moves only a comm
  with a send on record, and the launch toast names any sent comm without
  one. A draft is never moved to went quiet. On launch, a card sent before
  this version with no send date takes the day of its first sent entry,
  and the merge with the state file writes that date to the file.
- **v0.23.3.** Every value drawn as text: every insight opens from its OPEN
  button, whatever characters its ID holds. LOG on a call card reads the
  menu beside it, so it works for any ID too.
- **v0.23.4.** The import check: IMPORT JSON checks that a file is an
  infrabot backup before it replaces anything. A file that is not one, or
  that holds a row the page cannot open, is refused, the message names the
  list and the row, and nothing changes. Everything this app exports still
  imports, backups from older versions too: a record with no ID, or a
  number for one, gets an ID of its own, and the links to it follow. The
  question before the replace also shows the count of cards, people and
  calls now and in the file.
- **v0.23.5.** The state check: IMPORT STATE reads the whole file before it
  adds any of it. A record with no ID, or a number for one, gets an ID of its
  own and its links follow. A file with a card or a person the page cannot
  open is refused, the message names the list and the row, and nothing is
  added; a bad room, artifact or call is counted and left out, as before.
- **v0.23.6.** The merge keeps records: what you change in the page and what
  another program writes to the state file both stand, field by field, an
  open form included. When both changed the same field, yours stays and one
  line at the top of the page shows the other and asks. A record you delete
  stays deleted; one that was changed elsewhere since comes back, and a line
  says so. A record made while a save is out is kept, and so is a list the
  file leaves out.
- **v0.23.7.** SAVED means kept: a form says SAVED once the write has
  finished in the browser or, for the records it carries, in the state file.
  When nothing kept it, the form says NOT SAVED and stays open with its
  text. When the state file misses a save, a line at the top says it is
  behind and the page tries again, at your next change and every 30 seconds.
  A damaged state file is named in a line that stays.
- **v0.23.8.** Two tabs, one book: two tabs of one browser keep one stored
  book, and each save joins what the other tab saved since. What you make,
  change or delete in either stands in both. When both changed the same
  field, the later save stays and a line at the top shows the other.
  A record another program writes to the state file with no ID gets one.
- **v0.23.9.** Real sends count: a card counts as sent when it was sent and
  the send was not taken back. A day planned ahead does not count, and WENT
  QUIET takes only a sent card. When you take a send back, the day the page
  gave it goes with it; a day you typed stays. Cards sent before this version
  count as they did. `reconcile.py` writes the same day the page's reports
  show.
- **v0.23.10.** The name on a reply: when a model has left Groq's catalog
  and another answers in its slot, the reply, the transcript and the copied
  text carry the name of the one that answered. Earlier exchanges stay as
  they are.
- **v0.23.11.** An error without the key: when a provider's error repeats
  the key, the page, the browser's console, the history, the transcript and
  the exports carry `[key]` in its place. The rest of the error reads as
  before.
- **v0.23.12.** IMPORT STATE knows its own: a card or a person the book
  holds is counted as already present, also when its target or its email
  changed since the file was made. Two different records that carry the
  same ID both come in, each with its own links. The count names artifacts
  and calls too.
- **v0.23.13.** Errors read fast: a long provider error is read at once,
  whatever signs it is made of, and a key written as a list of byte numbers
  reads `[key]` too.
- **v0.23.14.** New cards show their sends: a card made from this version
  on says that its history is whole, so a card never sent is no send,
  whatever day it was planned for. One marked replied without a sent row
  counts on the day you typed, unless that day is ahead. A card from before
  counts as it did.
- **v0.23.15.** Every field is kept: a person's city, and a card's person
  and company, are saved as you type them, like the other fields. Before,
  a new city was lost when you closed the person with the X. And the word
  settles: when you leave a field and there is nothing new to save, the
  form's word is the last write's, SAVED or NOT SAVED. It no longer stays
  on SAVING. A form whose record was deleted in another tab says NOT SAVED.
- **v0.23.16.** Nothing lost, and the real send day. A send date typed in
  one tab is no longer replaced by today when another tab saves. Text that
  only the state file kept is still there after a reload. A state file that
  suddenly leaves out many records no longer deletes them: they are kept, and
  one line asks, KEEP THEM or DELETE THEM. A card planned for a later day and
  marked SENT today takes today, and so does one that was answered, put back
  to draft or a plan, and sent again;
  a day you type stays, and a SENT taken back gives the planned day back.
  IMPORT JSON refuses a state export, which would have emptied your insights,
  profile and council threads, and its question counts those too. The day on a
  card reads SENT only when the card went out on it, else PLANNED or SEND.
  `serve.py` sends frame headers.
- **v0.23.17.** A wipe holds. WIPE ALL DATA in one browser is no longer undone
  by a second browser that still holds an old copy: that browser lets the old
  records go, says how many, and asks nothing. A backup imported after a wipe stays.
- **v0.23.18.** A kept question. With two tabs open, KEEP THEM in one tab also
  took away the line about records the other tab had kept since, and nobody had
  answered it. Those are now asked about next. The records themselves were
  never lost.
- **v0.23.19.** The first send. A card you send a second time stays in the
  month of its first send, and the card shows the days since the latest one.
  Before, the second send took the first out of its month. A follow-up on an
  old card adds nothing to its own month: a card counts once. SENT straight
  from REPLIED, went quiet or closed asks whether it is a new send: OK takes
  today, Cancel keeps the day on the card. One case is still open: a first
  send logged straight as REPLIED or WENT QUIET has no SENT in its history,
  and a second send of that card reads as before. `reconcile.py` reads the
  first send the same way.
- **v0.23.20.** Asked in the page. DELETE THEM asks in its own line, and no
  longer in the browser's window. A tab that waits in that window does not see
  what another tab stores. So a yes there could clear a question that only the
  other tab had shown, and delete records you had just kept in that tab. NO,
  GO BACK stands where DELETE THEM stood, so a double press deletes nothing.
- **v0.23.21.** One wait. While a question of the browser stood in one tab, what
  you typed and saved in another tab was lost after the answer, with no word.
  Now a save that follows such a question waits until the page sees the newest
  book, two seconds at most, and joins it first. A wipe and an import replace
  the book at once, as before.

## Licenses

This repository is MIT licensed (see `LICENSE`). Groq's API and the models
served through it belong to their providers under their own terms; nothing
here claims otherwise.

## Provenance

A dated, commit-anchored lineage and prior-art record for infrabot lives at
[docs/infrabot-prior-art.md](docs/infrabot-prior-art.md): what the
application is, who wrote it, which commit first carried each feature, the
SHA-256 of `infrabot.html` at every version, and the prior art each scoped
claim is measured against.

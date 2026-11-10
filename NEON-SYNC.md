# Neon sync — handoff for a visualization/analytics app

**Audience:** an AI agent or developer building a *separate* app that reads the pit repair report
history out of Neon. You don't have access to the `pit-display` repo or the conversation that built
this — this document is meant to stand on its own. If anything here conflicts with the actual
database, the database wins; the source files named at the bottom are the real source of truth.

## What this is

`pit-display` is FRC team 6324's pit-wall kiosk app (Next.js, runs on an Orange Pi). One of its
features is a pit repair survey — a short form the pit crew fills out when something on the robot
needs fixing. Every submitted report is saved locally on the Pi, and in the background, also mirrored
to a Postgres database (a free [Neon](https://neon.tech) project, though any Postgres works) so there's
a durable history across events for building reports/dashboards against — which is what you're
presumably doing.

**The local file on the Pi is the actual source of truth for "did this report happen."** Neon is a
one-way, best-effort mirror of it, built for analysis/history, not as the primary datastore.

## Architecture, in one paragraph

When a report is submitted, it's written to a local JSON file on the Pi **synchronously** — that part
never talks to Neon and never waits on it. Separately, a background job on the Pi periodically pushes
any reports Neon doesn't have yet. It tries almost immediately after a new report is saved (~1.5s),
and otherwise polls every ~2 minutes when healthy or every ~60 seconds while erroring (e.g. Neon is
unreachable or the credential is wrong). This means: **don't expect sub-second freshness** — a few
seconds to low tens-of-seconds of lag between "pit crew hits send" and "row visible in Neon" is normal,
not a bug. There's no push/webhook; your app has to poll Neon itself on whatever schedule makes sense
for you.

## The schema

There's exactly **one table**. It's created automatically by the Pi app the first time it successfully
connects (`CREATE TABLE IF NOT EXISTS`), so it'll already exist if sync has ever worked even once:

```sql
CREATE TABLE IF NOT EXISTS survey_responses (
  id            text PRIMARY KEY,
  submitted_at  timestamptz NOT NULL,
  submitted_by  text NOT NULL,
  event_name    text NOT NULL DEFAULT '',
  answers       jsonb NOT NULL,
  synced_at     timestamptz NOT NULL DEFAULT now()
);
```

No other tables, no foreign keys, no "events" or "questions" reference table — see **Non-goals**
below for why, and what that means for how you query it.

### Column semantics

- **`id`** — a random UUID string, generated on the Pi at submission time. Stable and unique per
  report; it's what the sync job upserts on (`ON CONFLICT (id) DO UPDATE`). In practice each id is
  written exactly once — the Pi app never edits a report after creation — the upsert exists purely so
  a retried/interrupted sync attempt is safe to repeat, not because rows get revised.
- **`submitted_at`** — when the report was actually submitted, as an ISO timestamp from the Pi's own
  clock. **This is the timestamp you want for "when did this happen"** — not `synced_at`.
- **`submitted_by`** — the reporter's name, free text. The survey form requires this field (as of the
  current version of the app), so it should always be non-empty for reports going forward.
- **`event_name`** — whatever free text an admin typed into the Pi's "Event name" setting at the time
  of that report. It's **not validated or normalized** — expect inconsistent spelling/formatting
  across events (e.g. "2027 Example Regional" one event, "Example Regional 2027" another). There is no
  separate events table and no canonical event id; if you need to group by event reliably, you may
  need to clean/bucket this text yourself, or ask the team to keep naming consistent.
- **`answers`** — a JSON array of `{ "label": string, "value": string }` objects. This is the
  important one, and it's intentionally flexible — see the next section.
- **`synced_at`** — set by Neon's own `now()` whenever a row is written/re-written by the sync job.
  This is sync bookkeeping only — "when this row last landed in this database" — not business data.
  Use `submitted_at` for anything about when the report actually happened.

### The `answers` column — read this carefully

The pit repair survey's questions are **fully admin-editable** on the Pi, per event, with no version
history kept. There is no fixed, stable schema of "what questions exist" — the `label` strings you'll
see in `answers` can and will change wording, be added, removed, or reordered across events, because
someone edited the survey in Settings. **Do not hardcode a column/field list based on today's
questions.** Instead, discover labels dynamically, e.g.:

```sql
-- Every distinct question label ever seen
SELECT DISTINCT elem->>'label' AS label
FROM survey_responses, jsonb_array_elements(answers) AS elem;

-- A flattened (one row per report-answer) view, handy for most aggregation
SELECT r.id, r.submitted_at, r.event_name, r.submitted_by,
       elem->>'label' AS question, elem->>'value' AS answer
FROM survey_responses r, jsonb_array_elements(r.answers) AS elem;
```

A few things about `value` specifically:

- For most question types it's just the raw text, the selected option, or `"Yes"`/`"No"`.
- For the **"Parts (tags)"** question type (a tag-style multi-select, e.g. "which parts failed"),
  `value` is a **comma-and-space-joined string** of the tags the reporter picked or typed, e.g.
  `"roller, belt"` — it is *not* a JSON array. Split on `", "` if you want them as discrete values.
- An **empty string** means "this question was present but had no answer" — either it was optional
  and left blank, or (for a "Parts" field specifically) the question it depends on was never
  answered, so the parts field never even showed up for the reporter. Either way, treat it as "no
  data," not as a real value.

### What never happens (safe assumptions)

- **No deletes, ever, from the Pi.** The device has a "delete all reports"/new-event-reset button, but
  it only clears the Pi's *local* file — it never touches Neon. **Neon is the permanent, cross-event
  archive by design.** You can assume the row count only grows over time and rows never disappear
  (barring you or someone else deleting them directly in Neon).
- **No schema migrations.** The one wide `answers jsonb` column exists specifically so the Pi app
  never needs a migration step when someone edits the survey questions. If you eventually need a
  second table, real foreign keys, or a normalized schema, that's new work — in the `pit-display`
  repo, not something this document is describing as already existing.

## Connecting

Standard Postgres wire protocol — any client/driver works (built and tested with Neon specifically,
and with Node's `pg`, but there's nothing Neon- or `pg`-specific in the schema or data). You'll need a
connection string shaped like:

```
postgresql://user:password@host/dbname?sslmode=require
```

**Security recommendation:** the credential the Pi app uses has read **and** write access (it needs
`INSERT`/`UPDATE`, and `CREATE TABLE` the very first time). Don't reuse that same credential for your
app — create a **separate, read-only Postgres role** scoped to `SELECT` on `survey_responses` and use
that instead, so a bug in your app can't corrupt or wipe the archive. Neon makes adding roles easy from
its console. Also: use normal, full TLS certificate verification in your own client — the Pi app's own
connector is deliberately lenient about certificate verification for its own networking reasons, but
that has no bearing on how your app should connect; Neon's certificates are properly CA-signed, so
default SSL settings in any standard Postgres client should just work.

## Source of truth in the actual repo

If anything above turns out to be stale or wrong, these are the real files (in the `pit-display` /
`pit-dashboard` repo) to check, in the order that matters most:

- `src/lib/db.ts` — the exact schema (`SCHEMA_SQL`) and the upsert query.
- `src/lib/sync.ts` — the background sync loop: timing, retry/backoff, what counts as "pending."
- `src/lib/types.ts` — `SurveyResponse`, `SyncStatus`, `Settings.syncEnabled`/`dbConnectionString`.
- `src/app/actions.ts` — `saveSyncSettings`, `testDbConnection` (how the connection string is set and
  tested from the Pi's Settings page).
- `src/lib/store.ts` — where/how reports are read and written locally, and the `syncedAt` bookkeeping
  field used to track what's already been pushed.

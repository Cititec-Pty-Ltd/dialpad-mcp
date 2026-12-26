# Changelog

## Unreleased

### Fixed

- `dialpad_search_contacts`: a search by name works again when Dialpad refuses the contact search for the key. The fallback asked the contact list for local contacts too, which Dialpad does not allow with a name (HTTP 400); it now covers shared contacts only and says so.
- Rate-limit retry: the "asked us to slow down" log line shows the call without record IDs, and a failure to release the unread response is logged instead of ignored.

- HTTP transport: a request line or Host header that cannot be parsed is answered with 400 (the path is now parsed against a fixed base, not the Host header), and any failure while handling a request is answered with 500. Before, either could end the process.
- Text IDs used in a request path (`id` of `dialpad_get_contact`, `dialpad_update_contact`, `dialpad_delete_contact` and `dialpad_get_stats_export`) must be letters, digits and `_ - : .` only, and not `.` or `..`. Numeric, shared and local contact IDs work as before; anything else is refused before a request is sent.
- New read tool `dialpad_search_channel_messages`: searches Dialpad Channels messages (internal staff chat) that an n8n workflow captures into Postgres, by channel, text, sender and time, newest first (`limit` 1 to 200, default 50, with `truncated`). It does not call the Dialpad API. Connection settings come from `PGHOST`, `PGPORT` (5432), `PGDATABASE` (`n8n`), `PGUSER`, `PGPASSWORD` and `PGSSLMODE`; without them the tool returns an error and the rest of the server is unaffected. Queries are parameterised with a 10 s statement timeout, and the result is wrapped as data, not instructions. Adds the `pg` dependency.
- `dialpad_search_calls` stops itself before the MCP host's 60 s tool-call limit and returns what it found. Listing calls stops at about 40 s (about 20 s when `search_recaps` is set, leaving time for recaps), and recap reads stop before 40 s in total. The result then has `time_limited: true` and a note with how far back the listing got. Before, a wide date range ran past the host limit and returned nothing.
- New read tools for finding calls. Dialpad's API has no text search over calls, transcripts or AI recaps, so:
  - `dialpad_search_calls` lists calls in a date range (default the last 30 days, optionally one target) and matches the text against the contact name, contact phone and external number. With `search_recaps` it also reads the AI recap of up to `max_recap_reads` (default 8, at most 10) more connected calls, 5 s apart (Dialpad allows about 12 per minute; the Cititec MCP host gives each tool call 60 s), and matches the summary, action items and purposes. It reports what it did not check.
  - `dialpad_get_call_ai_recap` returns one call's AI recap (summary, action items, purposes, disposition).
  - `dialpad_search_contacts` searches contacts by name (word-prefix), full phone or email.
  All three are sensitive (call and contact data). Tool specs gain an optional `run` for GET-only multi-request read tools.
- Writes are never replayed. Dialpad does not document that a rate-limited write was rejected before it ran, and a 503 does not prove a write had no effect, so only GET/HEAD/OPTIONS are retried on a 429 or a 503 with `Retry-After`. A POST, PATCH or DELETE (including `dialpad_create_stats_export`) fails at once. A 429 without `Retry-After` now says `Try again in 60 s.` instead of "Wait a minute", and a 503 with `Retry-After` keeps the wait in the error.
- A rate-limited request (HTTP 429, or a 503 with `Retry-After`) is retried once when Dialpad sends a `Retry-After` of at most 10 s, after waiting that long; the retry gets its own timeout. With no `Retry-After`, or a longer one, it is reported at once. The error says `Try again in N s.` and `DialpadRateLimitError.retryAfterSeconds` is the same N (at least 1; 60 s without a `Retry-After`).

## 0.1.0 (unreleased)

First version.

- 22 read tools for the Dialpad API v2: company, users, offices, departments, call centers and live queue status, call history and call details, AI transcripts, contacts, phone numbers, stats exports, call event subscriptions and webhooks.
- 5 write tools matching Cititec's N8N workflows: create, update and delete a contact; send a message to a channel or to numbers; turn a call event subscription on or off.
- List results are trimmed to main fields with a cursor for the next page. Responses are capped at 60,000 characters. Large Dialpad IDs are kept exact.
- Call logs, transcripts, contacts, stats exports and webhooks are marked sensitive, for admin-gating.
- stdio and HTTP transports. HTTP fails closed without a gateway S2S secret and takes the key from `X-Dialpad-Api-Key` in gateway mode.

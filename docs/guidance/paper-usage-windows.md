# Paper suggestion demand across classrooms

Use this diagnostic to answer two questions. Is one owner repeatedly requesting
fresh handwriting suggestions across rooms? Is combined demand high even when
each owner stays within their individual review level?

## What gets counted

One unit is a fresh suggestion claim about to undergo its final access check.
The server already verified the issued booklet, matched roster and question
snapshot, claimed the stable draft key and checked compatibility with previous
graders. An eligible older draft, a cache lookup or a conflicting claim adds
nothing. A failed read followed by a fresh claim adds another unit. A later
authorization failure can leave an observation without any provider request.

The service derives the current classroom owner from the linked scan, test and
classroom. Archiving one room or creating another never clears that owner's
daily count. Ownership changes affect future claims. Deleting an account
removes its owner row while preserving the independent shared count.

The database locks the draft and serializes counter updates in one transaction.
It marks the current lease once and updates both counts together. A duplicate
on that live lease returns only a duplicate indication. An expired, completed,
mismatched or missing claim is unavailable for counting. A takeover has a new
lease. The server sends only test, batch, version, fingerprint and lease to the
service-only function. No new provider receives any data.

## Operating limits

- Leave `PIKA_PAPER_USAGE_WINDOWS_ENABLED=false`. Before any approved
  observation window, verify migration 365, service-only access, log retention,
  the existing [handwriting pilot requirements](ai-grading-egress.md#paper-tests-handwriting-pilot)
  and the owner and shared thresholds. Deploying the code alone performs no
  observation. The migration is additive and requires separate rollout authority.
- Only an exact `true` plus both `PIKA_PAPER_OWNER_DAILY_REVIEW_LIMIT` and
  `PIKA_PAPER_SHARED_DAILY_REVIEW_LIMIT` as positive safe integers in ordinary
  decimal notation without leading zeroes enables writes. Start with synthetic
  work. During an approved rollout, account for the additional database round
  trip, global counter lock, write volume and incomplete coverage.
- The window follows the database clock in America/Toronto. Counts roll over
  on first use of a new local calendar day. Starting late or disabling and
  reenabling mid-day leaves partial coverage. Existing same-day counts remain.
  Check event volume and failures alongside review flags.
- The private table retains at most one row per participating owner and one
  shared row. Each successful new observation clears up to 32 older rows.
  Old rows can remain while idle or disabled. No automated expiry job is added.
  The lease marker follows the existing private draft's lifetime.
- Look for the server tag `[paper-usage-windows]`. An `observed` event carries
  only `ownerOver` and `sharedOver` flags. Each becomes true strictly above its
  threshold. Flagged events can repeat for the same owner. Do not infer the
  number or identity of affected teachers from those flags.
- `duplicate` reports a previously counted lease. `configuration` means a
  limit was invalid. `unavailable` includes missing schema, stale lease, lock
  contention, transport errors and invalid results. A lost response can follow
  a committed count. Treat missing, duplicate or unavailable evidence as
  inconclusive. There is no application retry for this diagnostic.
- Compare flagged demand against legitimate class batches, operator queue
  evidence and actual provider usage before intervening. Retries and fallback
  can make many requests per suggestion. Avoid adding these units to request
  totals. The daily thresholds estimate neither charges nor available funds.

## Safety and rollback

The diagnostic cannot admit, reject or charge a request. It never substitutes
for the current authorization check, outbound stop or teacher review. A database
lock wait is limited to 250 ms and the observer uses an 800 ms abort signal.
Turn the switch off if latency, contention or logging is a concern. Existing
access and provider policies remain in effect. The new nullable draft field
is compatible with the previous app. Do not roll the schema back to stop
observation.

The disposable [database contract](../../scripts/check-paper-usage-windows.sql)
covers permissions, lease fencing, independent owner and shared counts,
archiving and rollover. No scheduled alert, new provider call, automatic
enforcement, billing change or permission to process real papers is included.

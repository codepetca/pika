# Reviewing paper grading requests

An uncached handwriting suggestion can read the same crop twice and grade two
transcriptions. An incomplete response can trigger another call. An existing
provider fallback can add a call even when the first provider reports no
usage. A failed pair of reads can still send both requests.

The separate `PIKA_PAPER_HANDWRITING_ENABLED` switch must be exactly `true`
for every paper request, including text retries and provider fallback. Once
a worker receives a disabled setting it blocks further paper dispatches even
if diagnostics are off. It cannot recall in-flight requests. Check that all
workers have the updated settings before treating a pause as effective.
Other grading retains its own checks and the server-wide AI stop still applies.

For an approved, time-limited investigation only, the server needs both
`PIKA_PAPER_USAGE_TELEMETRY_ENABLED=true` and
`PIKA_PAPER_DISPATCH_REVIEW_LIMIT` set to a positive safe integer in plain
decimal digits without whitespace or leading zeroes. Leave the limit unset
to disable. Review the privacy and retention of all logs enabled by the
shared telemetry flag before changing it. Removing just the limit stops
this diagnostic while leaving any other telemetry configuration intact.

Look for the server tag `[paper-dispatch-watch]`. With a review limit of 4,
a synthetic example after a retry and fallback looks like this.

```json
{"openAiImage":2,"openAiText":3,"deepSeekText":1,"httpFailures":1,"transportFailures":0,"attempts":6,"limit":4,"overLimit":true}
```

- Each event covers one completed suggestion that dispatched at least one
  request, including suggestions held for manual review or ending in error.
  Cached work, validation failures and stops before all requests emit nothing.
- Sum the three provider counters to get attempts. HTTP failures (non-2xx)
  and transport failures (rejected or thrown fetch) are subsets. A successful
  HTTP response may still contain unusable output. The counts exclude work
  blocked before fetch. They cannot establish receipt or charges.
- `overLimit` means strictly more attempts than the limit. Inspect the share
  of flagged suggestions, image versus text calls and failures over comparable
  windows. A rise can indicate provider trouble or repeated processing. Check
  provider totals and aggregate retry trends before treating a spike as abuse.
  Never identify a student from timing or penalize a class on this evidence.
- Use one source for each metric. Prompt usage events cover overlapping work.
  Adding those request counts here would double count. Missing logs, duplicate
  delivery and interrupted work can bias a sample. There are no identifiers for
  deduplication, linking accounts or attributing a bill to a classroom.

This switch only observes existing requests. It cannot authorize a provider,
change retry or grading behavior, cap spending, notify someone automatically,
or suspend a classroom. Keep existing routing, rollout holds and access checks
in force. No schema or data cleanup is needed to turn it off.

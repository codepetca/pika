# How much paper grading usage did providers report?

Use this diagnostic to find gaps between [requests sent](paper-dispatch-watch.md)
and usable token counts. A failed suggestion can still have reported usage.
A successful fallback can leave the rejected request unmeasured.

## Before collecting anything

Leave all diagnostics off. A separate, limited observation needs approval for
the [handwriting pilot](ai-grading-egress.md#paper-tests-handwriting-pilot),
the provider route, every log enabled by the shared switch, access, sampling,
retention and removal. Verify that existing prompt logs omit identifiers before
using student work. Rehearse on synthetic work first. The diagnostic makes no
provider calls and cannot grant access, authorize observation or set a budget.

Only an exact `true` for both `PIKA_PAPER_USAGE_TELEMETRY_ENABLED` and
`PIKA_PAPER_TOKEN_COVERAGE_ENABLED`, plus a valid positive
`PIKA_PAPER_DISPATCH_REVIEW_LIMIT`, enables the extra event. The limit is
a review threshold for attempts. It never authorizes retries. Remove the
token setting to stop this additional log and check every worker. Enablement
is checked at entry and again at completion. A changed limit or a disabled
setting at completion suppresses the token event.

## Reading a sample

The server writes at most one `[paper-token-coverage]` event per finished
suggestion with at least one dispatch. This example includes two image
requests, two OpenAI text requests and one DeepSeek text request.

```json
{"openAiImage":{"attempts":2,"unknown":0,"knownInputTokens":200,"knownOutputTokens":50},"openAiText":{"attempts":2,"unknown":1,"knownInputTokens":100,"knownOutputTokens":25},"deepSeekText":{"attempts":1,"unknown":0,"knownInputTokens":80,"knownOutputTokens":15}}
```

Four of five requests reported usable counts. Their subtotal is 470 tokens.
Keep the fifth request outstanding when reconciling. In each group, subtract
`unknown` from `attempts` to get the number with measured usage. Sum known
inputs and outputs separately. A group with no measured requests provides no
evidence of token use, even though both subtotals read zero.

- A parsed successful HTTP response contributes its own usage even if a
  later output check rejects the transcript or mark. Each retry and fallback
  is separate. Both inputs and outputs must be nonnegative safe integers
  adding up to a positive safe integer total. A response that would overflow
  the group's subtotal remains unknown.
- HTTP errors, transport failures, unreadable bodies, missing usage and
  inconsistent totals leave the corresponding attempt unknown. Never replace
  these with output caps, estimates, or the next provider's usage.
- Use one source per measure. The dispatch log covers the same requests.
  If enabled, prompt logs can cover some of them too. Compare counts over
  the same complete window. Never add them.
  No identifiers support deduplication or joining across logs. Interrupted
  work, log loss, sampling or duplicate delivery can bias any sample.
- The event carries no content, account, classroom, student, model or error
  details. It cannot determine charges, cache discounts, contract rates or
  ownership. Reconcile provider records before drawing cost conclusions.
  No change to grading, access, retries or classroom activity follows.

# AI Grading Egress

Pika keeps canonical classroom data unchanged. Any provider call for assignment
or test grading must build an outbound-only egress payload first, then send only
that sanitized copy to the provider.

## Contract

- Do not pass raw Supabase rows or UI domain objects directly to an AI provider
  adapter.
- Redact direct identifiers before provider egress: emails, URLs, phone numbers,
  student numbers, UUIDs, and street-like addresses.
- Load classroom roster/profile names for grading paths and replace known
  student names with initials before provider egress.
- Match names using Unicode word boundaries and canonical NFC equivalence on
  a matching copy, including length-changing case folds and conservative
  dotted/dotless-I equivalence. Apply substitutions at original grapheme offsets
  so other outbound text remains unchanged. Initials use whole Unicode code
  points and remain linkable pseudonyms, not guaranteed
  anonymity; names embedded in larger words or absent from the roster and
  sensitive personal narratives are not comprehensively deidentified.
- If classroom roster/profile names cannot be loaded, fail closed before the
  provider call instead of sending grading text with only direct-identifier
  redaction.
- Replace provider correlation IDs with local-only pseudonyms such as
  `response_1` or `submission_1`.
- Keep the pseudonym-to-local-ID mapping inside Pika. Providers should never need
  Pika user IDs, response IDs, assignment doc IDs, names, or emails.
- Validate adapter payloads against an allow-list of expected fields before
  sending. Unexpected fields should fail closed.
- Set provider retention controls such as `store: false` where supported. The
  DeepSeek chat-completions API exposes no per-request retention control, so
  retention for grading is governed by the DeepSeek account settings instead.
- Sanitize provider output before saving feedback locally.
- Keep grading-provider and output-validation failures content-free: bounded
  category, status and retryability may reach logs or saved run errors, but not
  raw response bodies, arbitrary headers/messages or parser/transport causes.
  Brevo delivery failures follow the same content-free diagnostic rule. This
  does not certify other application/database/integration logging paths.

## Current Paths

- Daily log summaries use roster-aware initials plus direct identifier redaction.
- Assignment grading loads classroom sanitization context, then sanitizes
  assignment metadata, student work, artifact metadata, and generated feedback.
- Test grading loads classroom sanitization context, then sanitizes
  test/question metadata, answer references, student responses, and generated
  feedback.
- Test batch grading sends pseudonymous response refs and maps them back locally
  after the provider response.
- Assignment and test provider calls run through the database-independent
  `src/lib/grading/*` core. Pika-specific adapters sanitize first, while
  versioned profiles own prompt and output contracts.
- The remote Gradex worker remains disabled during the internal grading pilot;
  no normal grading path sends classroom data to Gradex.

## GradeX Adapter Guidance

GradeX should accept a sanitized grading envelope, not raw Pika rows. The adapter
may define its own provider schema, but it should be constructed from sanitized
text and pseudonymous refs only. If GradeX needs artifact URLs or other richer
context, that should be an explicit profile flag with tests that prove the
additional field is intentional.

## Paper Tests handwriting pilot

The opt-in reader is a separate **image** boundary before text grading.
Keep `PIKA_PAPER_HANDWRITING_ENABLED` off by default. Enabling it requires
migration 349, an OpenAI key, approval for student answer images to be processed
by OpenAI, and validation on representative scanner output. The global
`PIKA_AI_API_ENABLED` stop also applies. The synthetic rehearsal does not
establish permission to use real student scans.

A teacher explicitly chooses **Read and grade writing** in scan review. The
server authenticates the owner, checks the issued form, roster match and selected
pages, and reads the visible QR from the private raster. Only the re-encoded
written regions for one question (including bounded connected strokes as
described below), in order, plus a language hint go to OpenAI
Responses with storage disabled. No PDF, OCR layer, name box, ID grid, QR,
rubric or roster goes into the reading prompt. Anything written **inside** a
region or on a connected stroke, including personal information, can still leave Pika. Do not enable the
feature on the assumption that cropping anonymizes handwriting. Both reading
passes use the same model and can share a mistake.

When a pair qualifies, Pika grades each literal reading once through the
existing classroom-sanitized Test adapter. Two clear, agreeing readings can
yield a ready suggestion. Code spacing may vary when token boundaries and
Python block nesting agree.

**Provisional** code suggestions require Java or Python evidence in the
coding prompt or sample solution. A single
uncertain read may match the clear one. The reads may also differ by one
consistently repeated variable name. Two clear Java reads may differ by
a semicolon after a simple final return. With two uncertain reads, require
multi-line code containing a return and additional control flow, assignment
or declaration. Require matching token sequences and indentation levels,
allowing the same consistent variable difference and optional trailing
Python header colons for comparison only. Keep each literal read for grading.
For simple Python accumulation loops, a narrower comparison also permits
different indentation or an agreed bare or missing final return. Require
matching initialization, loop, optional condition, update of the same
variable and final return tokens if present. Ignore only layout, optional
header colons and quote style for verified digit membership, with one
spelling exception. A final return of just the accumulator can omit one
letter in the keyword or transpose adjacent letters if the spelling is
unused elsewhere as an identifier. Compare only, keep both original
spellings and require confirmation even for identical misspellings. Each grader
sees its own layout and any missing code stays missing. Require matching
positive scores and teacher confirmation against the scan. A difference
in return values or a missing line in only one reading still blocks this path.
A qualifying adjusted crop or digit membership substitution also requires
teacher confirmation even when both readings are clear.
For non-code questions with no detected programming language, two clear
readings of simple prose may vary by a word in six or more words, with
checks for numbers, symbols and common negations. These heuristics select
candidates for review. They cannot establish equivalent meaning.

Both readings must pass privacy and length checks. Keep the first literal
transcription and its feedback only with matching positive marks. The review
reason keeps a provisional answer out of individual and bulk approval until
the teacher confirms it. Different operators, unsupported uncertain reads or disputed
marks still require manual grading. Both reads can share a transcription error.

Python coding questions use paper-writing-v7 and check matching v6 and v5
student keys on a miss. For v6, only unclear or differing reads showing
a misspelled return of the accumulator qualify for an explicit retry.
Require Python evidence in the question or sample solution. Preserve
all other v6 results, including privacy holds. Other questions retain v5. Both paths fall back to
the student and whole-roster v4 keys, then the compatible whole-roster v3
key. Keep v4 and v5 blank holds and scored drafts. Only explicit reads can
retry v4/v5 unclear or differing code and Python digit-task transcription
privacy holds. A saved result in the current version stops retries.
For v3 compatibility, check the same whole-roster fingerprint before
calling providers. This upgrade explicitly preserves compatible positive
suggestions, including any confirmation requirement. Validate and reauthorize
before copying a draft. A busy v3 claim blocks duplicate work. A v3 miss
takes a temporary lease which is released without writing any v3 result.
Unscored v3 holds can incur new provider work on a teacher-requested replay.
Other versions need a separate compatibility decision.

Without an authored key Pika checks the online grader’s validated question-level
reference cache. A missing or invalid shared reference requires manual grading.
New sheets inset the writing rules 12 points on each side and lift the last
rule 7 points on multi-line spaces. The sole rule of a one-line space remains
a registration anchor. The issued regions, line counts and scan checks stay
the same for earlier printouts.
The reader checks line alignment across the page. A dark side
endpoint requires evidence of a thin printed rule across the page, local
continuity and a clean margin for an unchanged crop. At 144 dpi or higher, a small light fleck straddling the top cut
can move that cut inward by at most 1.5 points when white strips separate
the fleck from all other content above and below. All four margins still
need to pass. The adjusted result requires a teacher check against the full
page. At 144 dpi or higher, a mark just inside the top, bottom or left
guard can pass if the actual cut and nearby exterior strip are clean. The
right guard has no interior padding. Uneven side guides need a continuous
endpoint, strong full-width evidence and a registered interior baseline at
144 dpi or higher. Denser guides can establish that baseline with two
equally spaced neighbours in four columns after the usual page checks.

When the ordinary cut fails at a side or the bottom, a registered space
of at least three lines at 144 dpi or higher with a verified raised last
guide can retain connected ink. Never extend the top. Trace eight-connected
components from the edge into a white canvas, requiring evidence at least
1.5 points inside and clearance from corners and the outer limit. Allow
8 points on either side, 5 below, or 18 below when no next answer fits
on the page. Only connected pixels can leave the rectangle. Hold ambiguous
crossings and detached dark marks in the original guard, even alongside
a valid crossing. Printed rules cannot anchor overflow. A thin rule with
strong full-width support can keep its original crop with at most a light
one-pixel bleed, which is never exported.
These are physical bounds, not handwriting recognition or anonymization.
The same confidence and disagreement rules apply. Overflow alone does not
require confirmation. Successful original crops keep the same bytes and draft
keys. The reader, prompts and grading semantics have not changed.

For an already selected page with no decoded QR, the server can
retry the existing decoder at seven shifted sampling origins on upright
Letter rasters up to four megapixels. All decoded locations and codes must
agree with each other and the selected page. A second symbol or contradictory
read blocks recovery. Padding and masking stay local to QR detection. The
original pixels still undergo all writing-area checks. Import validation also
checks for contradictory codes, including on manual entry. A genuinely
missing code still permits manual placement. Intake, bubble reading
and student viewing do not run this retry.

Before checking teacher materials, paper grading can describe a standalone
Java Math.max rubric example as the standard maximum function and construct
the ASCII digit alphabet in a Python membership sample. These substitutions
apply only to the grading copy. They have their own cache version and leave
the issued snapshot intact. The full privacy check still runs on that copy
and on each original transcription. For Python digit questions only, when
both reads show the same quoted ASCII digit sequence (zero through nine
or one through nine) in a loop variable membership check immediately after the loop header,
regardless of indentation, construct that
sequence from its exact range for the grading copy. Preserve a missing zero.
Keep the original local. Reject other identifiers, changed names, shadowed
built-ins, ambiguous contexts or disagreement and check the entire derived
copy again. Never send the raw digit run to the text grader.
The usual text grading provider and fallback rules apply. An altered response,
ambiguous read, possible blank, mark disagreement or potential zero needs review.
Teachers can inspect the crop, correct the transcript, enter marks and comments,
and approve individual or ready booklets. Changing a transcription clears stale
suggested marks and comments and keeps teacher-entered values. No provider operation imports, returns, or changes
an existing response. The existing teacher-approved paper import remains the
grade write. These drafts do not initialize an online grading review snapshot.

Private drafts contain the proposed transcription, mark, feedback, review reason
and available model metadata. They have no additional scan bytes and cascade on
batch deletion. Cache identity includes the actor, test, issued form and booklet,
matched student ID and name, scan and review version, selected pages, question snapshot,
crop bytes, language and grader version. Bump the version when changing reader
or grading semantics. A matching claim suppresses concurrent work, expires
after six minutes on worker loss, and releases on transient failure. Retry can
incur new provider costs after failure or a changed review. Teacher edits remain
in the dialog until approval. Removing the flag restores manual intake without
changing imported marks or Return access.

An unrelated enrollment change must not hide new drafts. Still check the full
live roster when matching and reauthorizing, and apply all current privacy
checks before sending work to a provider. For older whole-class fingerprints,
try the live roster first. On a miss, try undoing up to three recent removals
since the scan, newest first, using the same classroom's retained IDs and profile names
only to recompute hashes. Each candidate needs an exact match. Changes to names,
duplicate-name labels, additions or purging the retained removal can still
make old drafts unavailable.
Historical candidates cannot assign students or override a current hold.
An explicit read takes temporary leases on legacy misses to avoid duplicate
provider work and never saves a suggestion to a historical key. Opening a booklet never claims work, copies a result or calls a
provider. An explicit read can copy a verified result to the student-specific
key after reauthorization.

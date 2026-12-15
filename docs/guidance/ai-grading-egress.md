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
written regions for one question, in order, plus a language hint go to OpenAI
Responses with storage disabled. No PDF, OCR layer, name box, ID grid, QR,
rubric or roster goes into the reading prompt. Anything written **inside** a
region, including personal information, can still leave Pika. Do not enable the
feature on the assumption that cropping anonymizes handwriting. Both reading
passes use the same model and can share a mistake.

Two clear, agreeing readings can yield a ready suggestion through the existing
classroom-sanitized Test adapter. Provisional grading requires a coding
question with a matching language hint in the prompt or sample solution.
The title alone is insufficient. Java and Python code can also receive a
**provisional** mark and comment when one read is uncertain and the other
clear with exactly the same text. For two clear Java reads differing only by
a semicolon after a simple final return, each literal version is graded once.
Both readings must pass the privacy and length checks. Keep the first literal
transcription and its feedback only with matching positive marks. The existing
review reason keeps the answer out of individual and bulk approval until
the teacher confirms it. Different operators, two uncertain reads or disputed
marks still require manual grading. Both reads can share a transcription error.

The paper-writing-v3 fingerprint separates these suggestions from older
drafts. Reopening an old batch and explicitly running the reader can repeat
provider work for previously scored answers. Replays within v3 reuse the cache.

Without an authored key Pika checks the online grader’s validated question-level
reference cache. A missing or invalid shared reference requires manual grading.
The reader also checks line alignment across the page and holds detected ink at
the crop boundary for manual inspection of the full scan. A dark side
endpoint requires evidence of a thin printed rule across the page, local
continuity and a clean margin. The crop never expands to include marginal
writing. At 144 dpi or higher, a mark just inside the top, bottom or left
guard can pass if the actual cut and nearby exterior strip are clean. The
right guard has no interior padding. Uneven side guides need a continuous
endpoint, strong full-width evidence and a registered interior baseline at
144 dpi or higher. Denser guides can establish that baseline with two
equally spaced neighbours in four columns after the usual page checks.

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
and on each original transcription. No roster token or number is exempt.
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
student, scan and review version, selected pages, roster, question snapshot,
crop bytes, language and grader version. Bump the version when changing reader
or grading semantics. A matching claim suppresses concurrent work, expires
after six minutes on worker loss, and releases on transient failure. Retry can
incur new provider costs after failure or a changed review. Teacher edits remain
in the dialog until approval. Removing the flag restores manual intake without
changing imported marks or Return access.

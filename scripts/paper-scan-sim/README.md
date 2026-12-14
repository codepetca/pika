# Paper Test scan simulation

Run from the Pika repository root with the normal project dependencies installed.

| Command | What it measures |
|---|---|
| `pnpm simulate:paper-scan` | Pika’s scan reader and review projection on the original six-page PDF, followed by an experimental bubble reading on the two MC sheets. |
| `pnpm simulate:paper-scan --vision` | Adds on-device macOS Vision transcription of the six handwritten Python answers. Requires macOS, Swift and Python 3. |
| `pnpm --silent simulate:paper-scan --vision --json` | Emits per-page review evidence, each optical selection, each OCR candidate, and its comparison with the synthetic reference. |

The default run is offline and does not need a database, credentials or a grading provider. The teacher upload uses the same PDF and review logic in the app, plus authenticated private storage. Only forms issued for the selected Test can be grouped. For a local teacher replay the synthetic Test must have form `xz7FOxz6SjzU`, two copies and three pages per copy. Its printed alias is `7MP4`. A newly issued unrelated form correctly sends these pages to review.

## The corpus

`fixture/scan.pdf` is the original shuffled, raster-only Letter scan, including an upside-down page. Both names, all IDs and all responses are fictional. Handwritten glyphs were simulated with two styles, varied pressure and positioning. This fixture establishes a reproducible baseline, not an estimate of classroom accuracy. Its file digest is checked before analysis. `fixture/truth.json` records the author's intended marks, visible challenges, page order and written answers. The simulation compares the ground truth after extracting the evidence. The optical reader does not see expected answers or the test key.

The bubble benchmark aligns this particular printed template against its QR and the outlines around the bubbles. Missing geometry, missing pages, additional confidently wrong letters, or failure to detect the known double/blank cases fail the run. The report includes option darkness, apparent keyed hits, keyed hits among fixture-labeled safe singles, and erasures accepted as singles. Both simulated erasures use faded hatching, so a reader has limited evidence to distinguish them from light intentional marks. Matching the intended letter does not make an erasure a safe automatic grade. The key for this test is the printed remainder question number modulo four, with choices 0 through 3. Counts against that key are measurements, not saved Pika grades.

The handwriting benchmark runs two reading passes (raw, and ruling removal plus contrast enhancement) over each original, light-pencil, crossed-line, white blank and ruled blank crop. It measures six responses × five conditions × two passes. Variants are generated from the actual answer regions, separately from the reference text. One blank control is white. The other repeats a verified empty strip from the original crop, preserving its printed ruling and scan texture. Crossed-out text remains a teacher decision. OCR whitespace and Python indentation are reconstructed from line positions; punctuation is preserved. Exact match measures the text and the second comparison measures Python syntax tree equivalence without executing submissions. A favorable comparison for a fixture is never a production confidence signal.

## Testing the grader independently

These **optional paid runs** use Pika’s existing Test suggestion adapter, its normal provider configuration, sanitization and outbound stop gate. Only synthetic response text and the supplied synthetic question/rubric are graded. Each mode attempts up to six suggestions and stops on a provider error. The program writes no grades. The OCR mode runs local recognition first and abstains if a candidate is empty. Provider suggestions and Vision recognition can vary across versions and runs.

```sh
pnpm exec tsx --env-file=.env.local scripts/paper-scan-sim/grade-synthetic.ts reference --run
pnpm exec tsx --env-file=.env.local scripts/paper-scan-sim/grade-synthetic.ts ocr --run
```

Compare the two suggestions for each question to measure sensitivity to the reading. Each successful local receipt includes the exact synthetic candidate and its digest, the source fixture digest, and the grading adapter’s provenance. Teacher-adjudicated scores are needed to measure grading quality. The reference mode uses the frozen synthetic transcription as a control. The OCR mode sends the chosen candidate, including its errors. It defaults to the original ink and raw reading pass. To measure another condition, append a case and pass, e.g. `ocr --run light-pencil contrast`. A blank candidate abstains. Crossed-line suggestions are diagnostic and always require a human decision. Neither mode sends full-page scans, person names, IDs or roster matches.

## Iteration

1. Run the portable baseline and capture the JSON report. Check page order, attribution, blank/double marks and unsafe singles before examining score totals.
2. Run the writing comparison and inspect mismatches against the source crop, particularly changed operators and indentation. Add conditions in `handwriting.ts` with a held-out example before adopting a new reading rule. Keep the original PDF and labels frozen.
3. Evaluate any proposed grading change with the same questions and synthetic rubrics. Before enabling paper grade saves, adjudicate physical copier samples, define when to request a transcription or mark decision, and exercise the online return path using those confirmed responses.

Targeted regressions live in `tests/lib/paper-scan-read.test.ts` and `tests/unit/paper-scan-simulation*.test.ts`.

## Java and Python copier pilot

Print the [answer sheets](copier/fixture/blank.pdf) and [writer cards](copier/fixture/writer-cards.pdf) for two volunteers. Follow the [collection instructions](copier/fixture/README.md). The packet uses the rehearsal form and two fictional identities. Keep the six completed sheets together in one shuffled scan. Record the copier settings, and confirm each volunteer’s actual writing and marks against the instructions.

The offline pilot reads the page codes and extracts optical evidence before opening the reference labels. It runs on the original compact layout in this packet. The default development run reads booklet 01. The checked-in booklet 02 is a separate synthetic smoke test. For a blind physical holdout, keep the actual booklet 02 images, labels and results away from the person tuning the reader until the revision is frozen. The synthetic reference includes both correct and intentionally incorrect code. An accurate transcript preserves either kind of answer.

```sh
pnpm benchmark:paper-copier
pnpm benchmark:paper-copier --vision
mkdir -p "$HOME/pika-copier-pilot"
pnpm --silent benchmark:paper-copier --vision --json > "$HOME/pika-copier-pilot/development.json"
pnpm --silent benchmark:paper-copier --set holdout --vision --json > "$HOME/pika-copier-pilot/holdout.json"
```

To evaluate a physical run, copy [labels.json](copier/fixture/labels.json) outside the repo and check it against the original pages **before** looking at the reader output. Correct any copying differences in that local copy. If the writers followed the cards exactly, use a copy of the unchanged labels. Record irreconcilable marks separately and leave that run out of any accuracy claim until adjudicated. Add the two arguments below to the same command. Keep external scans, corrected labels and result JSON local.

```sh
pnpm --silent benchmark:paper-copier --vision --json --scan /path/to/pilot.pdf --labels /path/to/verified-labels.json > "$HOME/pika-copier-pilot/copier-development.json"
```

Intake counts page identities and outstanding roster decisions. Inspect per-page geometry and reader diagnostics to determine which answer regions were usable. A page without verified evidence can have an unreadable symbol or an unsupported encoding. Then check how many single marks the shadow policy would accept, how many of those disagree with the observed marks, and how many items would reach a teacher. A faithfully read incorrect student answer counts as a successful reading. The two writing passes retain their exact candidates for comparison. All written answers currently need confirmation. These local counts describe a proposed review workflow; the teacher upload still performs intake only.

Keep the physical development and held-out results separate when comparing reader changes. Record each tested revision with its input digests. Use the same scan and labels to compare how many wrong readings escape review and how much work the teacher would do. When evaluating grading later, preserve a teacher-adjudicated mark separately from the transcription. The copier benchmark makes zero model calls and saves zero grades.

## Read and grade synthetic practice code

The [practice pilot](practice/README.md) uses fixed, identity-free answer crops from the Java and Python practice sheets. It measures actual image transcription, rubric grading and referrals separately. The pilot requires explicit paid execution and does not accept classroom files.

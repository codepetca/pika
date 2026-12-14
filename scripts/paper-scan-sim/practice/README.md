# Practice handwriting pilot

This command reads real raster crops of **synthetic** Java and Python answers and requests marks and feedback from Pika’s Test grading adapter. It does not open a classroom, resolve identities, import work, modify grades or return results. The classroom upload flow is unchanged.

## Run one set

Each command is a paid run. Use Pika's normal OpenAI configuration and enable outbound requests only where authorized. Run one set at a time. Results go to stdout. Each invocation starts fresh. The unit tests use no paid requests.

```sh
pnpm exec tsx --env-file=.env.local scripts/paper-scan-sim/practice/run.ts development --run
pnpm exec tsx --env-file=.env.local scripts/paper-scan-sim/practice/run.ts holdout --run
pnpm exec tsx --env-file=.env.local scripts/paper-scan-sim/practice/run.ts challenge --run
pnpm exec vitest run tests/unit/paper-practice-reader.test.ts tests/unit/paper-practice-pilot.test.ts
```

Each set requests two readings per crop and up to eight batch grading operations before ordinary provider retries. Image reads use OpenAI only. The existing classroom grading router may send sanitized synthetic text to DeepSeek on supported OpenAI spend or credit errors when a fallback key is configured. No images go to the fallback. On a terminal provider or validation failure the pilot stops, reports unfinished items for review, and exits unsuccessfully. Repeating a command incurs new usage. The local results are suggestions and have no grade-writing capability.

## Evidence and limits

- The 36 PNGs come from 18 synthetic second sides on the two December practice layouts. The Python practice draft had no scan codes. The Java sheets used issued forms. The simulated PDFs were shuffled and rasterized at 150 dpi. An offline fixture mapping restored source order before extracting the two writing regions at x = 45 to 567 and y = 170 to 404 or 430 to 664 in top-origin Letter points. This simulation tests neither booklet matching nor roster lookup. No form headers, identifiers, actual student writing or real test questions are included.
- The development set contains 16 answers. The first holdout contains eight including punctuation mistakes, blanks and obscured symbols. The challenge adds 12 with different handwriting fonts, lighter pencil, different solutions and sparse wrong answers. Review rules were revised after inspecting the challenge. Replaying those examples is a regression check. It cannot estimate accuracy on unseen writers.
- The inventory pins each crop's SHA-256 and darkest grayscale value. The reader only accepts those fixtures. OpenAI receives a single synthetic crop and its language per reading, without references, with storage disabled. No general image upload path is authorized. The reader uses two prompts on the same model. Their errors may be correlated. Code is never executed.
- A possible blank receives zero only on two empty blank readings plus a darkest pixel of 150 or lighter. This threshold is specific to these rendered fixtures. Never reuse it as a physical pencil cutoff.
- Other answers need two clear readings that agree on tokens and Python block nesting. Hold obscured writing, disagreement and any code changed by text sanitization. The first literal reading is preserved. The grader receives that text, an authored rubric and sample solution via the regular sanitized Test adapter. Normalized integer scores must agree across two passes with reversed order. A zero on attempted work needs a partial-credit check. The feedback is from the first pass and has not been independently adjudicated.
- Award the Java return point for returning a computed total. Do not double-deduct an error already scored in the calculation. The original synthetic labels proposed one point for a bare constant or array length. Both model passes awarded zero. Those two disputed attempts require adjudication, tracked separately from clear reference scores. Python Q7 uses an equivalent range check in the pilot sample solution because the literal digit sequence triggers phone-number redaction. Student responses never receive this substitution.
- Only after decisions are complete does the command compare with the synthetic labels. Report incorrect suggestions, missed ambiguities, literal transcription differences and review volume separately. A correct mark alone does not establish a faithful transcript. Before working with real papers, validate physical registration, pencil and copier samples, independent teacher marks, roster and evidence bindings, and an approved privacy boundary for handwriting.

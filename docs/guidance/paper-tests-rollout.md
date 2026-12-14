# Paper Tests production record

These checks describe the December 2026 releases. The migration links are historical evidence. For a new database change, follow the [schema rollout checklist](schema-rollout-checklist.md).

| Release | Database verification | Application promotion |
| --- | --- | --- |
| Forms, scans, marking and Return | [339–345 applied](https://github.com/codepetca/pika/actions/runs/49048572709) | [#1908](https://github.com/codepetca/pika/pull/1908) · `cace0aa84` |
| Student review controls | [346 preview](https://github.com/codepetca/pika/actions/runs/49121634841) · [applied](https://github.com/codepetca/pika/actions/runs/49121845720) | [#1914](https://github.com/codepetca/pika/pull/1914) · `47db5b05c` |
| Adaptive bubbles and marked scans | [348 preview](https://github.com/codepetca/pika/actions/runs/49157364979) · [applied](https://github.com/codepetca/pika/actions/runs/49157526989) | [#1920](https://github.com/codepetca/pika/pull/1920) · `b81ef7a49` |
| Handwriting suggestions | [349 preview](https://github.com/codepetca/pika/actions/runs/49291676989) · [applied](https://github.com/codepetca/pika/actions/runs/49291916947) | [#1924](https://github.com/codepetca/pika/pull/1924) · `6f8475d04` |
| Direct print controls | No schema change | [#1928](https://github.com/codepetca/pika/pull/1928) · `9ff88bb19` |

Migration 347 belongs to teacher assignment summaries. The migration 349 run verified migration history through 349.

## What the release checks established

- **Forms and scans.** The [initial release checks](https://github.com/codepetca/pika/pull/1910) covered the private PDF bucket, three protected tables, five service-only RPCs, page index, Unsubmit protection and the roster guard for imported work. [Release CI](https://github.com/codepetca/pika/actions/runs/49047795729) passed on the second attempt. The production domain served the expected deployment and exposed the print route. Signed-out requests for scan intake and individual teacher and student scans returned private, uncached 401 responses. The local rehearsal covered printing through Return with synthetic students.
- **Review controls.** The 346 check matched both installed functions to source, verified private settings with row-level security and restricted RPC permissions, and confirmed anonymous access was denied. The rollout did not opt any tests into detailed review.
- **Grid lookup.** After [#1919](https://github.com/codepetca/pika/pull/1919), the [348 check](https://github.com/codepetca/pika/pull/1921) matched the installed `paper_test_grid_v1` function to source, verified service-role execution and denial for anonymous and authenticated roles, and found no grid for an invalid attempt.
- **Writing review.** After [#1923](https://github.com/codepetca/pika/pull/1923), the [349 check](https://github.com/codepetca/pika/pull/1925) verified the function body, restricted execution, draft key, row-level security and deletion with the batch. Browser roles and the service role had no direct access to the draft table. Handwriting was enabled for the deployment before a physical copier trial. A teacher explicitly requests reading, which sends cropped writing regions to OpenAI. Handwriting can identify the writer. Teachers can correct suggested answers and marks before approval and edit marks before Return.
- **Direct printing.** [Release CI](https://github.com/codepetca/pika/actions/runs/49324281535) passed. The production domain pointed to the deployment for `9ff88bb19`. The site returned 200 and the print endpoint advertised POST. Browser verification on the reviewed application tree covered Chrome print preview and opening a PDF in WebKit.

## Copier validation still pending

The Java and Python rehearsals used synthetic responses. A digital rehearsal of the custom practice layout held all six writing regions for review at 0.4° simulated rotation even though all 15 bubble selections were correct. The printed stock can differ from the size requested by the queue.

For a first physical check, use a single uniquely coded booklet with a fictitious name, known selections and sample code on the first and last writing lines. Verify Letter stock at actual size. Scan both answer sides at 300 dpi in grayscale without cropping or shrinking. Check page pairing, identity, selections and crop boundaries separately from transcription and grading. If the booklet was reprinted, keep only one copy of each code in circulation.

The December practice packet was separately formatted for duplex printing. For an ordinary packet generated in Pika, follow the print dialog and use single-sided answer sheets. The direct print controls in [#1926](https://github.com/codepetca/pika/pull/1926) use the same PDFs as Download.

# Pika product intent

Help teachers run their classes and students do their work. When someone opens
Pika, they should be able to tell what matters now, act on it and trust the
result. A class can change course mid-day without its teacher maintaining
multiple copies of the plan.

## Teacher

Make recurring tasks quick even with a full roster, a split period or several
sections of the same course. Enter a fact once and show it wherever relevant.
Keep the classroom, students and consequences clear. Give teachers control
over sharing, publication, grading and communication. Assistance can be
dismissed. A teacher should be able to continue the ordinary workflow without AI.

Start with [Today](guidance/ui/changes/teacher-today.md) for the day across
classrooms. The classroom remains a full workspace in its own right.
[Find a teacher task](guidance/ui/screen-intent.md#find-the-task) for either entry.

## Student

Make it obvious what is available, what is due and how to start or resume.
Protect work through interruptions. Distinguish a draft, a submission and
returned feedback. Respect the teacher's timing and visibility choices.
[Find a student task](guidance/ui/screen-intent.md#find-the-task).

## How decisions inherit

| Question | Where to look and record the decision |
|---|---|
| Whose outcome matters across the product? | This document and the role above. |
| How should Pika look and behave? | [DESIGN.md](../DESIGN.md#authority-model) owns the design hierarchy. Follow [stable interaction rules](guidance/ui/stable.md), the applicable family guidance, [shared controls](../src/ui/README.md) and [theme tokens](../src/styles/tokens.css). |
| What does the feature make possible? | The feature overview or closest existing role note in the [screen index](guidance/ui/screen-intent.md). |
| What must be obvious and safe here? | The task section for the screen, tab or dialog. Inherit the parent and record only local decisions and justified exceptions. |

Read from the top down. A child can narrow a choice within its parent's rules.
If they conflict, surface the discrepancy at the owning level before changing
direction. Suggest a general rule when a decision recurs across workflows.
Only a human can promote it. A local approval applies to its stated scope.
The [repository authority order](ai-instructions.md#source-of-truth-order)
still governs architecture, safety, tests and release status.

## Working from intent

1. **Before editing**, follow the [task workflow](guidance/ui/screen-intent.md#before-editing).
   Identify the role, outcome, inherited constraints, an example and what must
   stay unchanged. For a behavior change without a screen, use the closest
   existing feature contract. Routine mechanical changes need no new note.
2. **When direction changes**, show the smallest useful comparison for any
   material open choice. Label proposals separately. Once approved, update the
   owning note with the date, decision and reason in the same change. Link the
   source decision when available. Keep accurate notes unchanged for fixes.
3. **During review**, check the result against the intent on the same revision.
   Distinguish functional checks, visual inspection and unaided human feedback.
   Record evidence and gaps in the PR or handoff. A passing test cannot tell
   us whether a teacher would discover an action.
4. **Keep records current.** Use Git history for superseded wording, a decision
   note for reasoning still needed, the engineering plan for sequencing, and
   release records for what ran in production. Never convert an experiment or
   an implementation mismatch into approved direction by documenting it as such.

This workflow was agreed on 2026-12-30. It grants no additional authority to
change the product, publish or release.

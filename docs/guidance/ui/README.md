# Pika UI Canon

Start with the role in [product intent](../../product-intent.md). Use the
[screen index](screen-intent.md) to follow the feature and its task after
reading the design guidance below.

For a classroom task, start with the [student screen guide](./changes/student-screen-guide.md) or the [teacher screen guide](./changes/teacher-screen-guide.md). Both map current screens, shared controls and experiments in Pattern Lab.

This directory is the governed UI/UX canon for Pika.

Use it to keep AI-driven UI work grounded in the current product instead of inventing new patterns on the fly.

## Operating Model

Pika uses four UI guidance buckets:

1. **Stable guidance**
   Default rules for new UI work. These are the preferred patterns and should be treated as truth for AI implementation.
2. **Experimental guidance**
   Candidate patterns observed in recent work or proposed for controlled reuse. AI may draft or update these, but they are not truth yet.
3. **Legacy guidance**
   Older or still-present patterns that should not be copied into new work unless a human explicitly chooses them.
4. **Open questions**
   Unresolved UX tensions where the product still needs human judgment or additional iteration.

## Read Order For UI Work

When a task affects UI, styling, layout, or interaction flow, read in this order:

1. [`DESIGN.md`](/DESIGN.md)
2. [`src/ui/README.md`](/src/ui/README.md)
3. [`docs/guidance/ui/stable.md`](/docs/guidance/ui/stable.md)
4. [`docs/guidance/ui/change-brief.md`](/docs/guidance/ui/change-brief.md)
5. Family-specific canon docs in this folder when the task targets a governed slice
6. Relevant experimental, legacy, and open-question docs in this folder only if they materially affect the task
7. [`docs/guidance/ui/composite-widget-accessibility.md`](/docs/guidance/ui/composite-widget-accessibility.md) when the task changes composite interactions or ARIA semantics
8. [`docs/guidance/ui/visual-evidence-template.md`](/docs/guidance/ui/visual-evidence-template.md) when captures will be retained as review evidence

The stable file is the default. Experimental and legacy docs are context, not overrides.

`DESIGN.md` owns global principles and the authority model. This directory owns
the promotion lifecycle and scoped product guidance; it must not duplicate
executable token values or canonical component APIs.

## Promotion Rules

- Humans promote guidance into `stable.md`.
- AI may create or update experimental drafts.
- AI may add legacy entries when older patterns still exist in code and need to be called out as non-default.
- AI may add open questions when a UX tradeoff is real and unresolved.
- AI must not silently edit stable guidance as part of ordinary feature work.

## V1 Scope

The current governed slices are:

- Cross-cutting stable guidance for assignments, attendance, and shared classroom shell behavior that directly supports those workflows
- A dedicated teacher work-surface canon for:
  - teacher assignments
  - teacher tests
  - teacher operational tables, with Attendance as the approved reference

This is intentionally smaller than the full app.

## Workflow Contract

When a task touches UI/UX, the implementation plan or issue note should declare:

- guidance read
- [screen intent](./screen-intent.md) checked for each affected role and task
- acceptance target captured
- nearest Pattern Lab or approved product reference
- component decisions recorded as `reuse`, `extend`, or `create`
- stable guidance followed
- experimental guidance introduced: yes/no
- experimental draft file updated or created, if any
- human promotion needed: yes/no
- composite widget accessibility checklist reviewed: yes/no when applicable

Use [`.codex/skills/pika-ui-change`](/.codex/skills/pika-ui-change/SKILL.md) to produce this record.
The `/pattern-lab` page renders deterministic examples of real owners for review; it is evidence
and an index, not a higher authority than `DESIGN.md`, semantic tokens, or `src/ui`.

## Related Files

- [`product-experience-audit-2026-11-17.md`](./product-experience-audit-2026-11-17.md) — dated follow-up evidence; not new stable guidance
- [`product-experience-audit-2026-07.md`](./product-experience-audit-2026-07.md)
- [`product-experience-evidence-2026-07.md`](./product-experience-evidence-2026-07.md)
- [`audit-v1.md`](/docs/guidance/ui/audit-v1.md)
- [`stable.md`](/docs/guidance/ui/stable.md)
- [`teacher-work-surfaces.md`](/docs/guidance/ui/teacher-work-surfaces.md)
- [`teacher-operational-tables.md`](/docs/guidance/ui/teacher-operational-tables.md)
- [`audit-teacher-work-surfaces.md`](/docs/guidance/ui/audit-teacher-work-surfaces.md)
- [`composite-widget-accessibility.md`](/docs/guidance/ui/composite-widget-accessibility.md)
- [`visual-evidence-template.md`](/docs/guidance/ui/visual-evidence-template.md)
- [`legacy.md`](/docs/guidance/ui/legacy.md)
- [`open-questions.md`](/docs/guidance/ui/open-questions.md)
- [`experimental/README.md`](/docs/guidance/ui/experimental/README.md)

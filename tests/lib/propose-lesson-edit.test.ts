import { describe, expect, it } from 'vitest';
import { proposeLessonEdit } from '../../src/lib/propose-lesson-edit';

describe('proposeLessonEdit', () => {
  it('does not move a repeated warm-up edit into the only remaining exit ticket', () => {
    const target = 'Exit ticket\nSolve challenges 1–3.';
    const before = 'Warm-up\nSolve challenges 1–3.\n' + target;
    expect(proposeLessonEdit(before, before.replace('1–3', '1–4'), target)).toBe(target);
  });

  it('uses the revised lesson when the section is unchanged', () => {
    expect(proposeLessonEdit('Old lesson', 'New lesson', 'Old lesson')).toBe('New lesson');
  });

  it('preserves local text, case, punctuation, and extra lines around an anchored change', () => {
    const target = 'Loop challenges\nIn pairs, solve challenges 1–3.\nExit ticket: Trace a loop.';
    expect(proposeLessonEdit('Loop challenges\nSolve challenges 1–3.', 'Loop challenges\nSolve challenges 1–4.', target))
      .toBe('Loop challenges\nIn pairs, solve challenges 1–4.\nExit ticket: Trace a loop.');
  });

  it('leaves ambiguous, unrelated, and conflicting sections unchanged', () => {
    const before = 'Solve challenges 1–3.';
    const after = 'Solve challenges 1–4.';
    for (const target of [
      'Solve challenges 1–3.\nSolve challenges 1–3.',
      'Complete exercises 1–3.',
      'Solve challenges 1–5.',
      'There are 3 examples.',
    ]) expect(proposeLessonEdit(before, after, target)).toBe(target);
  });

  it('does not apply multiple changes or unanchored changes', () => {
    expect(proposeLessonEdit('Solve challenges 1–3 and 5.', 'Solve challenges 1–4 and 6.', 'Please solve challenges 1–3 and 5.'))
      .toBe('Please solve challenges 1–3 and 5.');
    expect(proposeLessonEdit('3', '4', 'Room 3')).toBe('Room 3');
  });

  it('leaves unchanged lessons and insertions for manual editing', () => {
    expect(proposeLessonEdit('Same lesson', 'Same lesson', 'Local lesson')).toBe('Local lesson');
    expect(proposeLessonEdit('Solve challenges 1–3.', 'Solve challenges 1–30.', 'Please solve challenges 1–3.'))
      .toBe('Please solve challenges 1–3.');
  });
});

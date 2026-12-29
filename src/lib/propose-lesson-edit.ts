/** Suggest a single anchored edit without disturbing a section's own changes. */
export function proposeLessonEdit(before: string, after: string, target: string): string {
  if (target === before) return after;
  if (before === after) return target;

  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let beforeEnd = before.length;
  let afterEnd = after.length;
  while (beforeEnd > start && afterEnd > start && before[beforeEnd - 1] === after[afterEnd - 1]) {
    beforeEnd--;
    afterEnd--;
  }

  const oldPart = before.slice(start, beforeEnd);
  const newPart = after.slice(start, afterEnd);
  // Insertions, deletions, and changes spanning words need manual review.
  if (!oldPart || !newPart || !/^[\p{L}\p{N}]+$/u.test(oldPart) || !/^[\p{L}\p{N}]+$/u.test(newPart)) return target;

  const lineStart = before.lastIndexOf('\n', start - 1) + 1;
  const nextNewline = before.indexOf('\n', beforeEnd);
  const lineEnd = nextNewline === -1 ? before.length : nextNewline;
  const left = before.slice(lineStart, start);
  const right = before.slice(beforeEnd, lineEnd);
  // Require meaningful context on the same line, not just a number or punctuation.
  if ((left.match(/\p{L}/gu) ?? []).length < 8) return target;

  const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const expression = new RegExp(escape(left + oldPart + right), 'giu');
  const findMatches = (value: string) => [...value.matchAll(expression)].filter((match) => {
    const index = match.index;
    const end = index + match[0].length;
    const isWord = (character: string | undefined) => character !== undefined && /[\p{L}\p{N}]/u.test(character);
    return !(isWord(left[0]) && isWord(value[index - 1])) &&
      !(isWord((right || oldPart).at(-1)) && isWord(value[end]));
  });
  const anchors = findMatches(before);
  if (anchors.length !== 1 || anchors[0].index !== lineStart) return target;
  const matches = findMatches(target);
  if (matches.length !== 1) return target;

  const editStart = matches[0].index + left.length;
  return target.slice(0, editStart) + newPart + target.slice(editStart + oldPart.length);
}

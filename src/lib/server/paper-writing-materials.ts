export function writingLanguage(text: string) {
  const java = /\bjava\b|\bpublic\s+(?:static\s+)?(?:int|double|boolean|String)\b/i.test(text)
  const python = /\bpython\b|\bdef\s+\w+\(/i.test(text)
  return java === python ? 'other' : java ? 'java' : 'python'
}

// Only teacher-authored examples. Never apply these substitutions to a
// reading, question prompt, shared reference or any other student input.
export function paperWritingExamples(
  language: 'java' | 'python' | 'other',
  { answerKey, sampleSolution }: { answerKey?: string | null; sampleSolution?: string | null },
) {
  if (language === 'java' && answerKey) {
    // A standalone API example in rubric prose can collide with a first
    // name. Preserve the operation without rewriting Java expressions.
    const prose = answerKey.replace(/\bsuch as Math\.max(?=\.(?:\s|$))/g, 'such as the standard maximum function')
    if (prose !== answerKey) return { answerKey: prose }
  }
  if (language === 'python' && sampleSolution) {
    // Do not introduce calls in samples that may shadow these built-ins
    // or contain a matching line inside a multiline literal.
    if (/\b(?:str|map|range)\b|"{3}|'{3}|\\|import\s+\*/.test(sampleSolution)) return null
    // Represent the ASCII digit alphabet by construction. Keep substring
    // membership semantics (including empty strings) and exclude bare IDs.
    const code = sampleSolution.replace(
      /^([ \t]*if[ \t]+[A-Za-z_]\w*[ \t]+in[ \t]+)(["'])0123456789\2([ \t]*:[ \t]*)$/gm,
      "$1''.join(map(str, range(10)))$3",
    )
    if (code !== sampleSolution) return { sampleSolution: code }
  }
  return null
}

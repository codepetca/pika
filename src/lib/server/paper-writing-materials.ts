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

// A digit-counting exercise can legitimately contain the ASCII alphabet or
// the common off-by-one variant missing zero. Require the same loop variable
// on the next line. Construct an equivalent grading copy without sending the
// number. This is never a general exemption for quoted numbers or names.
export function pythonDigitMembership(text: string) {
  if (/\b(?:str|map|range|import|exec|eval)\b|"""|'''|\\|#|[^\x20-\x7e\n\r]/.test(text)) return null
  const lines = text.split('\n')
  for (let i = 1; i < lines.length; i++) {
    const loop = /^([ ]*)for +([a-zA-Z_]\w*) +in +[a-zA-Z_]\w* *: *\r?$/.exec(lines[i-1])
    const check = /^( +)(if +([a-zA-Z_]\w*) +in +)(["'])(0?123456789)\4( *: *\r?)$/.exec(lines[i])
    if (!loop || !check || loop[2] !== check[3] || check[1].length <= loop[1].length) continue
    const range = check[5].startsWith('0') ? 'range(10)' : 'range(1, 10)'
    lines[i] = check[1] + check[2] + "''.join(map(str, " + range + '))' + check[6]
    return { digits: check[5], text: lines.join('\n') }
  }
  return null
}

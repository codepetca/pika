export type BubbleSuggestion = {
  state: 'single' | 'blank' | 'multiple' | 'uncertain'
  selectedOption: number | null
}

type Question = { question_type: string; options: string[]; reading?: BubbleSuggestion }

export function suggestedChoice(question: Question): string {
  const value = question.reading?.selectedOption
  return question.question_type === 'multiple_choice' && question.reading?.state === 'single' &&
    typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < question.options.length
    ? String(value) : ''
}

export function paperReadingLabel(question: Question) {
  switch (question.reading?.state) {
    case 'multiple': return 'Multiple marks. Check the scan.'
    case 'blank': return 'No mark detected. Confirm the blank or choose an answer.'
    case 'uncertain': return 'Unclear mark. Check the scan.'
    case 'single': return suggestedChoice(question) ? 'Read from scan' : 'Check the scan.'
    default: return 'No reliable reading. Check the scan.'
  }
}

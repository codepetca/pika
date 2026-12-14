import { describe, expect, it } from 'vitest'
import { agreeOnWriting, decideMark } from '../../scripts/paper-scan-sim/practice/review'

const read = (text: string) => ({ text, status: 'clear' as const })
const score = (score: number) => ({score, feedback:'Feedback'})
describe('handwritten code triage', () => {
  it('tolerates cosmetic punctuation but preserves the actual first reading', () => {
    expect(agreeOnWriting('java', read('return a[0]'),read('return a[0];'))).toEqual({text:'return a[0]'})
    expect(agreeOnWriting('python', read('if x:\n  return x'),read('if x:\n    return x'))).toHaveProperty('text')
  })
  it('refuses to guess operators, digit changes, strings or block nesting', () => {
    for(const [a,b] of [['a+=1','a=1'],['x >= 2','x > 2'],['x / 4','x / 9'],['if x:\n  return x','if x:\nreturn x'],['"a b"','"ab"']]) {
      expect(agreeOnWriting('python',read(a),read(b))).toHaveProperty('reason')
    }
  })
  it('holds ambiguous or missing evidence, even if the guesses agree', () => {
    expect(agreeOnWriting('java',read('x'),{text:'x',status:'uncertain'})).toHaveProperty('reason')
    expect(agreeOnWriting('java',read(''),read(''))).toHaveProperty('reason')
    expect(agreeOnWriting('python',read('foo'),undefined)).toHaveProperty('reason')
  })
  it('only accepts bounded scores with feedback and a consistent second grade',()=>{
    for(const other of [score(2),score(6),undefined,{score:3,feedback:' '}]) expect(decideMark(5,score(3),other)).toHaveProperty('reason')
    expect(decideMark(5,score(3),score(3))).toEqual(score(3))
  })
})

describe('pilot acceptance guards', () => {
  it('holds zero marks on attempted work for a partial-credit check', () => {
    expect(decideMark(4,score(0),score(0))).toHaveProperty('reason')
  })
  it('does not accept grades on redacted code', () => {
    const ink = read('if ch in "0123456789":')
    expect(agreeOnWriting('python', ink, ink)).toHaveProperty('reason')
  })
  it('only treats blank as zero with two empty reads and independent clean-raster evidence', () => {
    const blank = { status: 'blank' as const, text: '' }
    expect(agreeOnWriting('java',blank,blank,160)).toEqual({blank:true})
    expect(agreeOnWriting('java',blank,blank,90)).toHaveProperty('reason')
    expect(agreeOnWriting('java',blank,read('x'),190)).toHaveProperty('reason')
    expect(agreeOnWriting('java',blank,{...blank,text:'x'},190)).toHaveProperty('reason')
  })
})

import { parseRevisionInput, revisionUsage } from '../src/lib/server/revision-usage'

async function main() {
  const args = process.argv.slice(2)
  if (args.length !== 3 || !args.every(value => /^[1-9][0-9]*$/.test(value))) throw new Error()
  const [project, owner, room] = args.map(Number)
  let input = ''
  for await (const chunk of process.stdin.setEncoding('utf8')) {
    if (input.length + chunk.length > 65_536) throw new Error()
    input += chunk
  }
  const { current, previous } = parseRevisionInput(input)
  const result = revisionUsage(current, { project, owner, room }, Date.now(), previous)
  console.log(JSON.stringify(result, null, 2))
  process.exitCode = result.review ? 1 : 0
}

main().catch(() => {
  console.error('Expected project, owner and room budgets in whole bytes and one or two ordered revision snapshots on stdin.')
  process.exitCode = 2
})

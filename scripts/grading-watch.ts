import { gradingWatch } from '../src/lib/server/grading-watch'

async function main() {
  // One snapshot, or a previous then current pair, as single-line JSON.
  let input = ''
  for await (const chunk of process.stdin.setEncoding('utf8')) {
    if (input.length + chunk.length > 16_384) throw new Error()
    input += chunk
  }
  const rows = input.trim().split(/\r?\n/)
  if (process.argv.length !== 2 || rows.length > 2) throw new Error()
  const report = gradingWatch(JSON.parse(rows[rows.length - 1]), rows.length === 2 ? JSON.parse(rows[0]) : undefined, Date.now())
  console.log(JSON.stringify(report, null, 2))
  process.exitCode = report.review ? 1 : 0
}

main().catch(() => {
  // Never disclose input, provider strings, file names or validation details.
  console.error('Expected one or two ordered, aggregate grading snapshots on stdin.')
  process.exitCode = 2
})

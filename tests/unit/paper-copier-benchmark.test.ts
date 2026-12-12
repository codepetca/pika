import { describe, expect, it, vi } from 'vitest'
import { runBenchmark } from '../../scripts/paper-scan-sim/copier/benchmark'

describe('copier pilot command', () => {
  it.each([
    ['--scan', 'example.pdf'],
    ['--labels', 'labels.json'],
    ['--set', 'both'],
  ])('rejects invalid or unpaired input %s before opening a file', async (...args) => {
    await expect(runBenchmark(args)).rejects.toThrow(/Supply --scan and --labels together|Choose development or holdout/)
  })

  it('replays the fixed PDF and reports only development answers by default', async () => {
    const output = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      await runBenchmark(['--json'])
      const report = JSON.parse(String(output.mock.calls[0][0]))
      expect(report).toMatchObject({ source: 'synthetic', partition: 'development', vision: false })
      expect(report.booklets.map((row: { booklet: number }) => row.booklet)).toEqual([1])
      expect(report.booklets[0].bubbles).toHaveLength(45)
      expect(report.booklets[0].workload.mcShadowSingles).toBeGreaterThan(35)
      expect(report.intake.unknownPages).toBe(0)
    } finally { output.mockRestore() }
  }, 30_000)
})

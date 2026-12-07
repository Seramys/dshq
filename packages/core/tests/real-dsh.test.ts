import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { doctor } from '../src/doctor.js'

const example = (name: string) =>
  fileURLToPath(new URL(`../../../examples/${name}`, import.meta.url))

const enabled = process.env.DSHQ_TEST_REAL === '1'

describe('real DSH adapter', () => {
  it.skipIf(!enabled)(
    'boots a real DSH profile and observes the plugin',
    async () => {
      const result = await doctor({
        pluginDir: example('real-plugin'),
        runtime: 'dsh',
        dshVersion: process.env.DSHQ_DSH_VERSION ?? '0.2.2-rc.5',
        timeoutMs: 90_000,
        allowUntested: true,
      })
      expect(result.report.environment.dshVersion).toMatch(/^0\.2\.2/)
      expect(result.ledger.activated).toContain('dshq-real-demo')
      expect(result.ledger.records.length).toBeGreaterThan(0)
      expect(result.ledger.errors).toEqual([])
    },
    180_000,
  )
})

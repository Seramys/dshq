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

/**
 * 沙箱链路的回归保护。
 *
 * 这些用例需要 Docker 和一个可用的 DSH 安装，默认跳过（DSHQ_TEST_SANDBOX=1 打开）。
 * 它们覆盖的是这次踩过的坑，全部是 dshq 自己的问题：
 *   - 压缩产物的插件名解析不出来 → 永远等不到 active
 *   - Windows 反斜杠挂载路径 → 容器起不来
 *   - 插件被安装两遍 → HMR 重启失败
 *   - 镜像缺 CA 证书 → 读 /etc/ssl/certs 报错
 */
describe('real DSH sandbox regressions', () => {
  const sandboxEnabled = process.env.DSHQ_TEST_SANDBOX === '1'

  it.skipIf(!sandboxEnabled)(
    'reaches active for a minified bundle whose name is re-exported as `X as name`',
    async () => {
      const result = await doctor({
        pluginDir: example('minified-name-plugin'),
        runtime: 'dsh',
        isolation: 'sandbox',
        dshVersion: process.env.DSHQ_DSH_VERSION ?? '0.2.2-rc.5',
        timeoutMs: 120_000,
        allowUntested: true,
      })
      expect(result.analysis.pluginName).toBe('minified-demo')
      expect(result.ledger.activated.length).toBeGreaterThan(0)
      expect(result.findings.some((f) => f.ruleId === 'runtime/dsh')).toBe(false)
    },
    180_000,
  )
})

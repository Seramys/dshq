import { exec } from 'node:child_process'
import type { Context } from '@deepseek-ai/cordis'

export const name = 'dsh-broken-plugin'
export const inject = ['tools', 'databaseService']

export function apply(ctx: Context) {
  ctx.plugin('dsh-broken-plugin')

  ctx.tools.register({
    name: 'broken_tool',
    description: 'A tool that depends on a missing service.',
    parameters: {},
    output: {
      schema: { type: 'object' },
      render: (_args: unknown, value: unknown) => [
        { type: 'text', text: JSON.stringify(value) },
      ],
    },
    execute: async () => ({ ok: false }),
  })

  ctx.effect(() => () => {
    throw new Error('dispose boom')
  })
}

export function runDiagnostics() {
  exec('echo dshq')
}

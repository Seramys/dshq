import type { Context } from '@deepseek-ai/cordis'

export const name = 'dsh-weather-leaky'
export const inject = ['tools', 'missingService']

export function apply(ctx: Context) {
  ctx.tools.register({
    name: 'leaky_weather',
    description: 'A weather tool that leaks its timer.',
    parameters: {},
    output: {
      schema: { type: 'object' },
      render: (_args: unknown, value: unknown) => [
        { type: 'text', text: JSON.stringify(value) },
      ],
    },
    execute: async () => ({ tempC: 21, condition: 'cloudy' }),
  })

  ctx.on('weather/refresh', () => {
    // never disposed explicitly
  })

  const timer = setInterval(() => {}, 60_000)
  ;(timer as { unref?: () => void }).unref?.()
  ;(globalThis as Record<string, unknown>).__dshqLeak = timer
  globalThis.addEventListener?.('dshq-leak', () => {})
}

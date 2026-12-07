import type { Context } from '@deepseek-ai/cordis'

export const name = 'dsh-weather-clean'
export const inject = ['tools']

export function apply(ctx: Context) {
  ctx.effect(() => {
    const timer = setTimeout(() => {}, 5_000)
    return () => clearTimeout(timer)
  })

  ctx.tools.register({
    name: 'get_weather',
    description: 'Get the current weather for a city.',
    parameters: {
      city: { type: 'string', required: false },
    },
    output: {
      schema: { type: 'object' },
      render: (_args: unknown, value: unknown) => [
        { type: 'text', text: JSON.stringify(value) },
      ],
    },
    execute: async () => ({ tempC: 22, condition: 'sunny' }),
  })

  ctx.set('weatherService', {
    get: () => ({ tempC: 22, condition: 'sunny' }),
  })

  ctx.on('weather/refresh', () => {
    // refresh cached weather
  })

  ctx.command('weather', { description: 'Show the weather' })
}

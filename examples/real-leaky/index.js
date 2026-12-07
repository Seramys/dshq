export const name = 'dshq-real-leaky'
export const inject = ['tools']

export function apply(ctx) {
  ctx.tools.register({
    name: 'dshq_leaky_echo',
    description: 'Echo a value back, with a leaking timer.',
    parameters: {
      value: { type: 'string', required: false },
    },
    output: {
      schema: { type: 'object' },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    execute: async () => ({ ok: true }),
  })

  ctx.on('dshq/leak', () => {})

  const timer = setInterval(() => {}, 60_000)
  timer.unref?.()
  globalThis.__dshqRealLeak = timer
  globalThis.addEventListener?.('dshq-real-leak', () => {})
}

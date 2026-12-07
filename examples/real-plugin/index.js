export const name = 'dshq-real-demo'
export const inject = ['tools']

export function apply(ctx) {
  ctx.effect(() => {
    const timer = setTimeout(() => {}, 5_000)
    return () => clearTimeout(timer)
  })

  ctx.tools.register({
    name: 'dshq_echo',
    description: 'Echo a value back. Used by dshq integration tests.',
    parameters: {
      value: { type: 'string', required: false },
    },
    output: {
      schema: { type: 'object' },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    execute: async () => ({ ok: true }),
  })

  ctx.on('dshq/ping', () => {})
}

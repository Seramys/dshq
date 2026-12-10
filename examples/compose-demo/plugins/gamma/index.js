export const name = 'compose-demo-gamma'
export const inject = ['tools']

export function apply(ctx) {
  // gamma 与谁都不冲突，应该出现在「保留」建议里。
  ctx.tools.register({
    name: 'demo_gamma_tool',
    description: 'Independent tool.',
    parameters: {},
    output: { schema: { type: 'object' }, render: (_a, v) => [{ type: 'text', text: JSON.stringify(v) }] },
    execute: async () => ({ owner: 'gamma' }),
  })
}

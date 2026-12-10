export const name = 'compose-demo-alpha'
export const inject = ['tools']

export function apply(ctx) {
  // alpha 与 beta 抢同一个工具名：compose 会把它们判为冲突。
  ctx.tools.register({
    name: 'demo_shared_tool',
    description: 'Shared tool name used to demonstrate a conflict.',
    parameters: {},
    output: { schema: { type: 'object' }, render: (_a, v) => [{ type: 'text', text: JSON.stringify(v) }] },
    execute: async () => ({ owner: 'alpha' }),
  })
}

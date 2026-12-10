export const name = 'compose-demo-beta'
export const inject = ['tools']

export function apply(ctx) {
  ctx.tools.register({
    name: 'demo_shared_tool',
    description: 'Same name as alpha — this is the conflict compose reports.',
    parameters: {},
    output: { schema: { type: 'object' }, render: (_a, v) => [{ type: 'text', text: JSON.stringify(v) }] },
    execute: async () => ({ owner: 'beta' }),
  })
}

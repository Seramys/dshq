/**
 * Regression fixture for host services in the mock runtime.
 *
 * Real DSH plugins call host services directly (`ctx.web.registerSearchProvider`,
 * `ctx.settings.get`, ...). Those services are provided by the harness, not by
 * the plugin, so the mock context must expose a permissive stub instead of
 * `undefined`; otherwise the plugin throws during apply and is scored broken.
 */
export const name = 'dshq-host-service-demo'

export function apply(ctx) {
  ctx.web.registerSearchProvider({
    id: 'demo',
    search: async () => [],
  })

  ctx.settings.get('demo.key')

  ctx.effect(() => {
    const timer = setTimeout(() => {}, 5_000)
    return () => clearTimeout(timer)
  })
}

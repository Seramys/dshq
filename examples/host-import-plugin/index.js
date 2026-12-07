/**
 * Regression fixture for the mock runtime.
 *
 * Real DSH plugins import host packages such as `@deepseek-ai/schemastery`.
 * Those packages live in the DSH installation, not in the plugin's own
 * node_modules, so a naive `import()` from the plugin entry fails and the
 * plugin is scored 69 / broken even though it loads fine inside DSH.
 *
 * dshq must resolve host packages from the available DSH installation and
 * score this plugin clean (0 errors).
 */
import Schema from '@deepseek-ai/schemastery'

export const name = 'dshq-host-import-demo'
export const inject = ['settings']

export function apply(ctx) {
  ctx.effect(() => {
    const timer = setTimeout(() => {}, 5_000)
    return () => clearTimeout(timer)
  })

  // Touch the host package so the import is not tree-shaken away.
  void Schema
}

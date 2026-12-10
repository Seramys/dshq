import type { IsolationMode } from '@dshq/core'

const MODES = new Set<IsolationMode>([
  'auto',
  'docker',
  'wsl',
  'best-effort',
  'none',
  'sandbox',
])

/**
 * `--isolation` 优先；没给时默认 auto（Docker → WSL2 → 尽力隔离）。
 * `--sandbox` 保留为旧别名，等价于 auto。
 */
export function resolveIsolation(
  options: { isolation?: string; sandbox?: boolean },
): IsolationMode {
  const raw = options.isolation?.trim()
  if (raw) {
    if (!MODES.has(raw as IsolationMode)) {
      throw new Error(
        `--isolation 只接受 auto | docker | wsl | best-effort | none，收到 "${raw}"`,
      )
    }
    return raw as IsolationMode
  }
  return 'auto'
}

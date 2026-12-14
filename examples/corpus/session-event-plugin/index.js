/**
 * 真实案例：dsh-costacean 订阅 `session/event`，监听器签名是 `(session, event)`。
 *
 * 探针早期用 `ctx.emit(event, {})` 当所有事件都是单参数，于是 session 收到 `{}`、
 * event 收到 `undefined`，插件读 `event.seq` 就抛错——正常插件被记成「场景失败」。
 * 正确的探针要么按真实签名构造 payload，要么跳过这类无法伪造的事件。
 * 这里故意让畸形 payload 抛错，用来锁住回归。
 */
export const name = 'dshq-corpus-session-event'

export function apply(ctx) {
  ctx.on('session/event', (session, event) => {
    if (!session?.header?.id || typeof event?.seq !== 'number') {
      throw new Error('probe sent an unusable session/event payload')
    }
  })

  ctx.effect(() => {
    const timer = setTimeout(() => {}, 5_000)
    return () => clearTimeout(timer)
  })
}

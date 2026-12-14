/**
 * 真实案例：dsh-glassbox@0.2.2 的入口没有 `export const name`。
 *
 * Cordis 的 `get name()` 沿祖先链回退，这个插件会被命名成 `Include` / `root`
 * 之类的祖先名。dshq 的探针如果只按 fiber 名匹配，就会 60 秒超时并把它误判成
 * broken；正确做法是按 loader entry 的包名（`options.name`）识别。
 *
 * 这个 fixture 同时覆盖另一个真实问题：没有声明 inject 的插件会在探针注册监听
 * 之前就加载完（Cordis 并行加载 entry），错过 `internal/plugin` 事件。探针必须
 * 补扫已经存在的 fiber，否则同样会 60 秒超时——真实案例里没有 inject 的插件
 * 全被误判成 broken。
 */
export function apply(ctx) {
  ctx.effect(() => {
    const timer = setTimeout(() => {}, 5_000)
    return () => clearTimeout(timer)
  })
}

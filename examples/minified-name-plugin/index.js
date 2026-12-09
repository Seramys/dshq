// 模拟打包/压缩后的入口：名字存在局部变量里，通过 `X as name` 导出。
// dshq 必须从这个局部变量读出 fiber 名，否则会拿包名去匹配，永远等不到 active。
var Tt = 'minified-demo'
function Mt(ctx) {
  ctx.effect(() => {
    const timer = setTimeout(() => {}, 5_000)
    return () => clearTimeout(timer)
  })
}
export { Mt as apply, Tt as name }

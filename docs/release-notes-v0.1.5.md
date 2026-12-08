# dshq v0.1.5 — 宿主服务桩，修复动态 import 与 ctx.web 误报

## 修复

真实 DSH 插件通常：

- 用动态 `import()` 加载自己运行时的其它文件（jiti 的 alias 覆盖不到，解析不到 `@deepseek-ai/*`）；
- 直接调用宿主服务，例如 `ctx.web.registerSearchProvider()`、`ctx.settings.get()`。

0.1.4 只处理了静态 import 和 `settings` 服务名，这两类插件仍会被判成 `69 / broken`。

0.1.5 的处理：

1. 模拟期间用 `module.registerHooks`（Node 22.15+）把 `@deepseek-ai/*` 指到宿主安装里的真实文件，结束后注销；
2. `ctx.web`、`ctx.settings` 等已知宿主服务返回宽松的桩对象，任意属性可调用；
3. 用到的服务桩会记进 `ledger.stubs`，由 `runtime/stub-services` 如实提示（info，不扣分）。

**验证**：`dsh-find-all` 100/clean、`dsh-cost-meter` 100/clean、`dsh-free-search` 99/clean（仍有真实的 spawn 告警）。新增两个回归用例 `examples/host-import-plugin`、`examples/host-service-plugin`；去掉修复时测试失败。

## 升级

```bash
dsh plugin --profile desktop add @dshq/dsh-plugin@0.1.5
```

# dshq v0.1.4 — 修复宿主包误报，统一 PNG 图标

## 修复：宿主包解析（重要）

真实 DSH 插件会 `import '@deepseek-ai/schemastery'` 这类宿主包。这些包不在插件自己的 `node_modules` 里，而在 DSH 安装里。0.1.3 及更早的 mock 运行时直接 import 插件入口，解析不到它们，于是把正常插件判成 `69 / broken`（`runtime/load` 失败）。

0.1.4 会在以下位置查找宿主包，并交给 jiti 解析：

1. dshq 自己的依赖；
2. 当前工作目录的 `node_modules`；
3. `$DSHQ_DSH_CACHE` / `~/.dshq/dsh-cache` 里的 DSH 安装；
4. Node 全局 `lib/node_modules`。

同时补上 DSH 提供的 `settings` 服务，避免 `graph/missing-service` 误报。

**验证**：`@ryuu-64/dsh-find-all` 从 69/broken 变为 100/clean；`dsh-free-search` 不再报 `settings` 缺失。新增回归用例 `examples/host-import-plugin`，去掉修复时失败、加上修复时通过。

## 图标

- 插件图标改为 `icon.png`，由 `brand/dshq/dshq-qmark.png` 等比生成；不再使用 SVG（SVG 形状与 PNG 不一致，会导致市场图标显示错误）。
- 侧栏图标由 `node scripts/gen-qmark-data.mjs` 从 `png/qmark-96.png` 生成。
- 删除 `brand/` 下所有弃稿（细环、放大镜、单鲸鱼、q 气球、窗口、旧组合标）和对应的 SVG 生成脚本。

## 升级

```bash
dsh plugin --profile desktop add @dshq/dsh-plugin@0.1.4
```

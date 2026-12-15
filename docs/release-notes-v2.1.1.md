# dshq v2.1.1

修复矩阵测 DSH 0.3.0-rc.1 时「半天没反应、结果有成功有失败」的问题。四个真实插件（`@dshq/dsh-plugin`、`dshmarket`、`dsh-costacean`、`dsh-glassbox`）真机验证全部通过。

## 两个叠加的问题

**一、沙箱走错了 npm registry**

容器里 `dsh plugin add` 默认走 `registry.npmjs.org`，而用户本机通常配了镜像（如 `registry.npmmirror.com`）。国内网络对 npmjs.org 经常 `ERR_SOCKET_TIMEOUT`，装一个插件重试到超时——插件没装上，却被记成「DSH 自身无法启动」，把插件打到 59 分 broken。

现在沙箱沿用宿主配置的 registry（`npm config get registry`），可用 `DSHQ_NPM_REGISTRY` 显式覆盖。

**二、半装的运行时卷被复用**

首次安装 DSH 0.3.0-rc.1 运行时（710 个包、约 790MB）被超时杀掉时，卷里留下半装的依赖树：顶层包都在，嵌套依赖是空目录。而复用检查只比对版本号——下次直接在坏卷上跑，`dsh plugin add` 一 import 就 `ERR_MODULE_NOT_FOUND`。

现在复用前真跑一次 `bin.js --version` 并检查 `package-lock.json`；安装前先清掉旧的 `node_modules`；安装失败直接删卷。坏卷绝不再被复用。

**附带**：这两类失败都归为「dshq 测试环境问题」（warn、不计分），不再算成插件缺陷。

## 三、矩阵进度可见

首次测一个 DSH 版本要几分钟（下载运行时 + 装 profile），以前界面只有「矩阵运行中…」，看起来像卡死。现在矩阵页显示当前阶段和已用时间：

> 正在测 @dshq/dsh-plugin @ DSH 0.3.0-rc.1（1/1）· 正在下载 DSH 运行时（首次约 790MB，之后走缓存）· 已 3 分 20 秒

阶段包括：准备 profile → 下载 DSH 运行时 → 安装测试 profile → 启动 DSH → 加载/卸载插件。

## 真机验证

| 插件 | DSH 0.3.0-rc.1 | 加载耗时 |
|---|---|---|
| `@dshq/dsh-plugin` v2.1.1 | **100 clean**，loaded=true | 44ms |
| `dshmarket` v1.88.1 | **99 clean**，loaded=true | 19ms |
| `dsh-costacean` v0.1.3 | 100 clean | — |
| `dsh-glassbox` v0.2.4 | 100 clean | — |

（之前的版本里 dshmarket 和 @dshq/dsh-plugin 在同一格上是 broken。）

## 升级

```bash
npm i -g @dshq/cli@latest
# DSH 面板：插件 → 添加插件，输入 @dshq/dsh-plugin
```

**提示**：升级后重启一次控制台，让新代码生效；再跑矩阵时已经装好的运行时会从缓存复用，几十秒出结果。

## 验证

- `npm run typecheck` 通过；`npm test`：233 通过 / 3 跳过。
- 四个真实插件逐个真机跑通（见上表），每份报告确认 `loaded=true`。
- 坏卷场景回归测试：`packages/core/tests/sandbox-runtime-reuse.test.ts`。

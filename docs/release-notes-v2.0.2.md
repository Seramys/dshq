# dshq v2.0.2

修好了「检查更新」和「下载并更新」按钮。之前面板上点更新只会弹一句「当前是仓库源码运行，不自动改源码」，什么都不做。

## 三个叠在一起的问题

**一、npm 调用会假超时**

Windows 上直接 spawn `npm.cmd` 会 `EINVAL`，所以代码加了 `shell: true`；但走 shell 之后 execa 拿不到真实退出码，npm 冷启动慢一点就变成「超时」。更糟的是超时那一刻已经打印出来的版本号被当成了错误原因，面板上就出现 `检查失败：2.0.1` 这种鬼话——明明查到了新版本。

现在优先用 `node <npm>/bin/npm-cli.js` 调用：不经 shell、退出码真实、不依赖 PATH。超时也从 20 秒放到 60 秒，并且**即使超时，只要已经读到版本号就用它**。输出里混着 `npm warn` 也能正确解析。

**二、旧控制台永远不会被换掉**

插件发现 4322 上有服务后，只检查 `/api/update` 存不存在；存在就当「已是最新」。于是 12-10 启动的那个 0.2.0 控制台一直活着，页面上的版本号、接口全是旧的。

现在会把控制台报的 `current` 和将要启动的 CLI 版本比对，对不上就结束旧进程重新拉起。控制台一升级，面板下一次轮询（30 秒内）就会自动换新。

**三、点更新只会拒绝**

旧逻辑看到「从仓库源码运行」就直接返回失败，不给任何自动更新路径。但面板用户真正加载的是 DSH profile 里的 `@dshq/dsh-plugin`，跟仓库源码无关。

现在优先更新 profile 里的插件包（`dsh plugin --profile <name> add @dshq/dsh-plugin@<版本>`），失败再退回全局 `npm i -g @dshq/cli@<版本>`。成功后控制台自己退出，插件 supervisor 用新代码重新拉起，页面 5 秒后自动刷新。

## 升级

```bash
npm i -g @dshq/cli@latest
# DSH 面板：插件 → 添加插件，输入 @dshq/dsh-plugin
```

**注意**：如果你正跑着旧控制台，先重启一次 DeepSeek Harness，让新插件把旧进程换掉；之后面板里的「下载并更新」就能正常用了。

## 验证

- `npm run build`、`npm run typecheck`、`npm test`（215 通过 / 3 跳过）全部通过。
- 端到端实测：在 4399 端口启动控制台，`/api/update?force=1` 返回 `current: 0.2.0, latest: 2.0.1, hasUpdate: true`；`POST /api/update/apply` 返回 `ok: true, restart: true`，控制台按预期退出，profile 里的插件包已更新到目标版本。
- 新增 `packages/cli/tests/updater.test.ts`，锁住版本号解析与版本比较。

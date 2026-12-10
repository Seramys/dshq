# DSH 面板：安装与开发

> 面板的 server / client 两半、安装卸载、自动拉起、client half 构建与分发。
>
> 返回 [README](../README.md)。

## DSH 面板：安装细节与开发

日常使用看上面的 [三步上手](#visual-quickstart)；这一节保留构建、卸载、自动拉起和 client half 的技术细节。

`packages/dsh-plugin` 是 DSH 的两半：

- **server half**（`src/index.ts`）：注册 `dshq_doctor` 工具，agent 可以直接请求一份质量报告。
- **client half**（`src/client.tsx`）：通过 `ctx.slots` 在设置里注册一个 `DSHQ` section，展示分数、findings 和「打开完整控制台」。

### 安装到桌面版 DSH

```powershell
# 1. 构建面板
npm run build -w @dshq/dsh-plugin

# 2. 安装到 desktop profile（会先备份 cordis.patch.yml）
node scripts/desktop-panel.mjs install

# 3. 重启 DeepSeek Harness，打开 设置 → DSHQ
```

卸载：

```powershell
node scripts/desktop-panel.mjs remove
```

脚本做三件事：

1. `dsh plugin --profile desktop add packages/dsh-plugin`
2. 往 `~/.dsh/profiles/desktop/cordis.patch.yml` 追加一个 `insert` 行
3. 把原文件备份成 `cordis.patch.yml.dshq-backup`

`remove` 会删掉包和这一行，并保留备份。安装 / 卸载已用一个复制的 profile 做过往返验证：`remove` 后 patch 文件与原始文件逐字节一致。

### 面板如何连到控制台

- 面板读取 `http://127.0.0.1:4322/api/report`。
- 插件服务端加载时会自动检查 4322；没起来就后台拉起 `dshq inspect --profile desktop --no-open`。
- 已有控制台不会重复启动；面板会显示「正在启动控制台」，20 秒内没起来则给出手动命令。
- `DSHQ_AUTOSTART=0` 可关闭自启动。

### 场景：真实选择并执行

场景默认按插件的注册面自动生成，**不需要手写 YAML**：

- 每个注册的工具 → 一个「调用工具 X」场景（断言：工具被调用、无报错）；
- 每个订阅的事件 → 一个「发射事件 X」场景（断言：无报错）；
- 两者都没有 → 一个「加载与卸载」冒烟场景。

插件详情页的「场景」页只显示属于当前插件的场景，勾选后点「运行所选场景」，
在真实 DSH 里执行，结果带 trace、断言和耗时。也可以叠加 `--scenario` 的 YAML
文件（对所有插件可见）。手动跑场景不会重跑版本矩阵。

面板会把宿主测到的侧栏状态通过 `postMessage` 发给 iframe；「自动 / 顶部 / 侧边」可手动切换。

### client half 的构建约束

**client half 必须是 `window.__ModuleLoader__.load({ id, factory })` 包装的 CJS**，不能是普通 ESM。`npm run build -w @dshq/dsh-plugin` 会先用 tsup 输出 `dist/client.cjs`，再由 `scripts/wrap-client.mjs` 包成 `dist/client.js`。

> DSH 仍是 developer preview，插件 API 可能变化；server half 用最小表面（`ctx.tools.register`），client half 用 `ctx.slots`，都做了存在性保护。

---



## 组合页签

面板打开的就是控制台，所以「组合」页签天然可用：

- 面板记住上次页签（`#/compose`），重开回到同一页；
- 模型侧可用 `dshq_compose` 工具触发组合测试，任务由控制台的队列执行；
- 控制台不在线时工具返回明确提示，不会在 DSH 宿主里直接跑插件代码。

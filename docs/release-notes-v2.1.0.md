# dshq v2.1.0

这一版加了三样东西：控制台里的**反馈页**、**真实插件语料库**，以及三个只在真实模式才会暴露的 bug 修复。

后两样是配套的：过去 dshq 的通用问题只能靠用户踩到再报，因为 CI 从不真跑 DSH。现在真实插件的每个误判都会沉淀成回归用例，修完不能再坏。

## 一、反馈页（控制台新页签）

侧边栏「支持 → 反馈」。写完描述后一键打开 GitHub issue，内容、分类、诊断信息都可控。

**工作方式**

1. 选类型：Bug 报告 / 功能建议 / 问题咨询，各自对应一个 GitHub issue 表单
2. 填标题和描述
3. 右侧实时预览最终 issue 正文，**可以直接编辑**
4. 点「提交到 GitHub」打开预填好的 issue，在 GitHub 上确认后提交

**几个细节**

- 诊断信息可选：dshq 版本、DSH 版本、系统、当前页、最近一条错误摘要。明确**不带**插件路径、报告内容、日志原文。提交前全部可见。
- 预览手动改过就锁定，不会被描述覆盖；点「恢复自动生成」回到自动。
- 链接超长时提示，并保留「复制 Markdown」兜底。
- 不需要 token、不需要登录 dshq，对所有用户都成立。

**实现注意**：GitHub 的 YAML issue 表单会忽略通用的 `body=` 参数，预填必须按表单字段 id 传。所以链接是 `?template=bug.yml&title=…&details=…`，仓库里同时新增了三个 `.github/ISSUE_TEMPLATE/*.yml`。

## 二、真实插件语料库

mock 测试覆盖不到真实 DSH 的行为。`session/event` 签名、加载耗时口径、loader entry 识别、无 inject 插件的加载竞争——这些全都只在真实模式暴露。

新增 `scripts/real-corpus.mjs` 和 `examples/corpus/`：

```bash
node scripts/real-corpus.mjs                  # 全部 fixture，真跑 DSH
node scripts/real-corpus.mjs --only baseline  # 只跑一条
node scripts/real-corpus.mjs --keep-temp      # 保留临时 profile 看事件日志
```

每条 fixture 在 `corpus.json` 里写清「dshq 应该给出什么结论」：`noObservedErrors`、`forbidRules`、`requireRules`、`minEffects`、`maxLoadTimeMs`、`scenarioMustPass`、`scenarioSkippedEvent`。

现有三条：

| fixture | 复现的真实问题 | 期望 |
|---|---|---|
| `baseline` | 正常插件基线 | 0 error，加载耗时不含宿主启动 |
| `missing-name` | glassbox 0.2.2 缺 `export const name` + 无 inject | 0 error，报 `missing-name-export`，effects ≥ 1 |
| `session-event` | costacean 订阅双参数 `session/event` | 0 error，场景 pass 且写明跳过原因 |

**CI**：`.github/workflows/real-corpus.yml` 每周一 02:30 UTC 定时跑，也可手动触发；PR 打 `real-corpus` 标签时跑该 PR。定时任务失败会自动开 issue。

**规则**：修「dshq 误判了某个插件」类 issue 时必须同时补 fixture。Bug 模板里勾选「这是 dshq 误判」会自动打 `needs-fixture` 标签，`fixture-guard` 工作流检查关联 PR 是否改动了 `examples/corpus/`——没带 fixture 的修复直接红。

## 三、三个真实模式 bug

### 沙箱里半装的 DSH 运行时会被复用

**现象**：测 DSH 0.3.0-rc.1 时，所有插件都被打成 59 分 broken，报「DSH 自身无法启动」。

**根因**：安装运行时被超时杀掉，卷里留下半装的依赖树——顶层包都在，嵌套依赖是空目录（实测 `npm-run-path/node_modules/path-key` 为空）。复用检查只比对版本号，版本对得上就直接复用，于是每次都在坏卷上跑，`dsh plugin add` 一 import 就 `ERR_MODULE_NOT_FOUND`。

**修复**：

- 复用前真跑一次 `bin.js --version`，并检查 `package-lock.json` 存在
- 安装前先 `rm -rf node_modules package-lock.json`，装完立刻自检入口
- 安装失败直接删卷，坏卷绝不留给下次
- 「沙箱运行时安装失败/超时」归为环境问题（warn、不计分），文案写明不计入插件缺陷

实测修复后 0.3.0-rc.1：`loaded=true`，100 分 clean。

### 无 inject 的插件永远等不到 active

**现象**：没有声明 `inject` 的插件在真实模式里 60 秒超时，被记成「插件可能没被加载」。

**根因**：Cordis 并行加载 entry，没有服务依赖的插件可能在探针注册 `internal/plugin` 监听之前就加载完成。探针错过事件后永远看不到它。

**修复**：探针启动时补扫 loader 里已存在的目标 fiber，1 秒后再补一次，覆盖加载竞争。

### 首次下载运行时没有任何进度提示

**现象**：矩阵跑起来后界面只显示「矩阵运行中…」，几分钟没变化，看起来像卡死。

**根因**：首次要在沙箱里下载约 790MB 的 DSH 运行时（710 个包）。npm 会先解析整棵依赖树再下载，进度一直显示 `downloaded 0`。

**修复**：安装阶段把进度透出到矩阵页——

> 正在下载 DSH 0.3.0-rc.1 运行时（约 790MB，首次需数分钟；之后会缓存复用）

## 验证

- `npm run typecheck` 通过
- `npm test`：233 通过 / 3 跳过（新增反馈页 7 条、沙箱卷复用 3 条）
- `node scripts/real-corpus.mjs`：3/3 通过
- 真机复测 DSH 0.3.0-rc.1：100 分 clean，`loaded=true`
- 反馈页浏览器实测：三种分类切换、模板参数、诊断开关、手动编辑锁定、空标题禁用、深色模式、375px 移动端布局，无 console 错误

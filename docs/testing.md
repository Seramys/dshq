# 开发与测试

> 构建、测试、真实 DSH 集成测试、视觉回归与包说明。
>
> 返回 [README](../README.md)。

## 开发与测试

```bash
npm install
npm run build
npm test
npm run typecheck
```

- 业务状态保留契约：插件可以实现 `ctx.provide('dshq:state', { snapshot() { ... } })`；
  热重载前后各取一次快照并比较，报告里会写「状态保持一致」/「状态发生变化」/
  「未实现契约，未验证业务状态」，不会把未验证当成通过。

- `npm test`：69 个测试通过，1 个真实 DSH 集成测试默认跳过。
- 真实 DSH 集成测试：

```powershell
$env:DSHQ_TEST_REAL="1"
$env:DSHQ_DSH_CACHE="D:/dshq/.dshq/cache"
npx vitest run packages/core/tests/real-dsh.test.ts
```

## 真实插件语料库（real corpus）

mock 测试覆盖不到真实 DSH 的行为，`session/event` 签名、加载耗时口径、loader entry
识别、无 inject 插件的加载竞争这几类问题，全部只在真实模式暴露。所以真实插件的
最小复现要沉淀成语料库，bug 修完不能再坏。

```bash
node scripts/real-corpus.mjs                 # 全部 fixture，真跑 DSH
node scripts/real-corpus.mjs --only baseline # 只跑一条
node scripts/real-corpus.mjs --keep-temp     # 保留临时 profile，方便看事件日志
```

- fixture 位于 `examples/corpus/`，期望写在 `examples/corpus/corpus.json`：
  `noObservedErrors`、`forbidRules`、`requireRules`、`minEffects`、`maxLoadTimeMs`、
  `scenarioMustPass`、`scenarioSkippedEvent`。
- CI：`.github/workflows/real-corpus.yml`。每周一 02:30 UTC 定时跑，也可手动触发；
  PR 打上 `real-corpus` 标签时跑该 PR。失败会在定时任务上自动开 issue。
- **规则**：修「dshq 误判了某个插件」类 issue 时，必须同时补 fixture。
  issue 模板里勾选「这是 dshq 误判」会自动打 `needs-fixture` 标签；
  `fixture-guard` 工作流会检查关联 PR 是否改动了 `examples/corpus/`，
  没带 fixture 的修复直接红。

- 重新生成 README 截图（需要 Chrome，且 `npm run dev:web` 正在运行）：

```bash
node scripts/capture-readme.mjs
```

- 深色模式逐像素视觉回归（需要 Chrome/Edge 和控制台在 4322 运行）：

```bash
node scripts/visual-regression.mjs --update   # 首次或有意改 UI 后写入基线
node scripts/visual-regression.mjs            # CI/提交前比较
```

脚本用 CDP 驱动无头 Chrome，在 `?theme=dark&freeze=1` 下对 11 个目标截图（6 个主页面、插件详情、命令面板、3 个移动端页面），
和 `scripts/visual-baselines/` 的基线逐像素比较；差异图写到 `scripts/visual-diffs/*.ppm`。
`freeze=1` 会把相对时间、历史趋势等动态内容固定，保证截图可复现。

- 包一览：

| 包 | 作用 |
|---|---|
| `@dshq/core` | 类型、分析、mock runtime、真实 DSH adapter、规则、评分、报告 |
| `@dshq/probe` | 注入真实 DSH profile 的探针 |
| `@dshq/cli` | doctor / test / matrix / profile / report / badge / inspect / registry |
| `@dshq/web` | Vite + React 控制台 |
| `@dshq/registry` | 零依赖 registry |
| `@dshq/dsh-plugin` | DSH server + client 两半 |

---


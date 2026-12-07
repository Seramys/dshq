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


<div align="center">

<img src="https://cdn.jsdelivr.net/gh/Seramys/dshq@main/assets/readme/hero.png" alt="dshq — DSH 插件的质量门禁：能启动 ≠ 能卸载" width="100%" />

# @dshq/core

**dshq 的分析内核。** 类型、静态分析、mock runtime、真实 DSH adapter、15 条规则、评分、报告与组合测试的判定逻辑。

[![npm](https://img.shields.io/npm/v/@dshq/core?color=635BFF&label=npm)](https://www.npmjs.com/package/@dshq/core) [![License: MIT](https://img.shields.io/badge/License-MIT-635BFF?style=flat-square)](https://github.com/Seramys/dshq/blob/main/LICENSE)

</div>

## 这是什么

`@dshq/cli` 和 DSH 面板都调它。一般不需要直接安装——装 [`@dshq/dsh-plugin`](https://www.npmjs.com/package/@dshq/dsh-plugin) 或 [`@dshq/cli`](https://www.npmjs.com/package/@dshq/cli) 时会作为依赖自动装上。

```bash
npm i @dshq/core
```

```ts
import { analyze, doctor, score, compose } from '@dshq/core'
```

## 里面有什么

- **分析**：AST 扫描注册面（tool / service / event / command / ui），effect 标签、生命周期顺序、HMR 残留；
- **运行时**：mock Cordis 上下文（含 scoped `ctx.inject`）、真实 DSH adapter、probe 快照；
- **规则与评分**：15 条规则、证据强度（observed / inferred）、clean / warning / broken 判定；
- **报告**：`report.json`（schema v1）、SVG 徽章、`reproduce` 清单与内容哈希；
- **组合**：跨插件注册冲突、最小失败集、可用子集、服务闭包、策略与信任。

## 完整文档

- 工作原理：<https://github.com/Seramys/dshq/blob/main/docs/architecture.md>
- 规则与评分：<https://github.com/Seramys/dshq/blob/main/docs/rules.md>
- 报告格式：<https://github.com/Seramys/dshq/blob/main/docs/report.md>
- 主仓库：<https://github.com/Seramys/dshq>

MIT License © dshq contributors

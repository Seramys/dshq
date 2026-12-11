<div align="center">

<img src="https://cdn.jsdelivr.net/gh/Seramys/dshq@main/assets/readme/hero.png" alt="dshq — DSH 插件的质量门禁：能启动 ≠ 能卸载" width="100%" />

# @dshq/registry

**dshq 的质量注册表。** 零依赖 Node HTTP 服务：报告存储、SVG 徽章、企业策略、审计日志、组合报告分享页。

[![npm](https://img.shields.io/npm/v/@dshq/registry?color=635BFF&label=npm)](https://www.npmjs.com/package/@dshq/registry) [![License: MIT](https://img.shields.io/badge/License-MIT-635BFF?style=flat-square)](https://github.com/Seramys/dshq/blob/main/LICENSE)

</div>

## 跑起来

```bash
npm i @dshq/registry
npx dshq-registry --port 4323
```

```bash
# 发布一份体检报告
dshq registry publish --report dshq-report.json --url http://127.0.0.1:4323

# 徽章可以直接嵌进 README
https://dshq.example.com/badge/<plugin>.svg
```

## 它能做什么

- 报告列表与详情、按插件聚合的质量分；
- SVG 徽章托管（clean / warning / broken）；
- 企业策略：allowlist、最低分、clean 门槛、审计日志；
- 组合报告存储、分享页、`/api/compose/verify` 嵌入查询；
- 全部通过 HTTP 契约暴露，生产可替换为 Postgres / D1。

## 完整文档

- HTTP 契约、存储、RBAC、硬隔离：<https://github.com/Seramys/dshq/blob/main/docs/registry.md>
- 报告与徽章：<https://github.com/Seramys/dshq/blob/main/docs/report.md>
- 主仓库：<https://github.com/Seramys/dshq>

MIT License © dshq contributors

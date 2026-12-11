<div align="center">

<img src="https://cdn.jsdelivr.net/gh/Seramys/dshq@main/assets/readme/hero.png" alt="dshq — DSH 插件的质量门禁：能启动 ≠ 能卸载" width="100%" />

# @dshq/cli

**dshq 的命令行。** 给 DeepSeek Harness（DSH）插件做出厂质检，跑组合测试，出报告、徽章和 CI 退出码。

[![npm](https://img.shields.io/npm/v/@dshq/cli?color=635BFF&label=npm)](https://www.npmjs.com/package/@dshq/cli) [![License: MIT](https://img.shields.io/badge/License-MIT-635BFF?style=flat-square)](https://github.com/Seramys/dshq/blob/main/LICENSE) [![Node](https://img.shields.io/badge/Node-%E2%89%A520-3ECFBE?style=flat-square)](https://github.com/Seramys/dshq/blob/main/package.json)

</div>

> 只想在 DSH 里可视化使用，装面板就行：[`@dshq/dsh-plugin`](https://www.npmjs.com/package/@dshq/dsh-plugin)。这个包是给开发者和 CI 用的。

## 安装

```bash
npm i -g @dshq/cli     # 之后直接敲 dshq
# 或者不装全局，用 npx：
npx @dshq/cli doctor --plugin ./my-plugin
```

## 常用命令

```bash
# 单插件体检（mock runtime，秒级）
dshq doctor --plugin ./my-plugin --allow-untested

# 真实 DSH 进程里加载 / 卸载（需要 Node ≥ 24.9 和可用的 @deepseek-ai/dsh）
dshq doctor --plugin ./my-plugin --real --allow-untested

# 跨 DSH 版本的加载 / 卸载矩阵
dshq doctor --plugin ./my-plugin --matrix 0.2.3,0.3.0

# 一组插件能不能一起活（static / mock / real 三层）
dshq compose ./plugins/a ./plugins/b --dry-run
dshq compose npm:dsh-cost@0.1.0 gh:owner/repo#main --mode mock

# 报告、HTML、徽章
dshq doctor --plugin ./my-plugin --out dshq-report.json
dshq report --report dshq-report.json --out report.html
dshq badge --report dshq-report.json --out badge.svg

# 本地控制台（面板里打开的就是它）
dshq inspect --profile desktop
```

`dshq init` 生成能通过体检的插件骨架，`dshq dev` 保存即重跑，`dshq test:contract` 跑最小契约测试，`dshq publish:check` 判断能不能发。

## 完整文档

- 命令行参考（全部命令、flag、环境变量）：<https://github.com/Seramys/dshq/blob/main/docs/cli.md>
- 组合测试：<https://github.com/Seramys/dshq/blob/main/docs/compose.md>
- 规则与评分：<https://github.com/Seramys/dshq/blob/main/docs/rules.md>
- 主仓库与完整说明：<https://github.com/Seramys/dshq>

MIT License © dshq contributors

<div align="center">

<img src="https://cdn.jsdelivr.net/gh/Seramys/dshq@main/assets/readme/hero.png" alt="dshq — DSH 插件的质量门禁：能启动 ≠ 能卸载" width="100%" />

# @dshq/probe

**dshq 的探针。** 注入真实 DSH profile，记录插件加载 / 卸载时的生命周期顺序、effect 标签与服务就绪状态。

[![npm](https://img.shields.io/npm/v/@dshq/probe?color=635BFF&label=npm)](https://www.npmjs.com/package/@dshq/probe) [![License: MIT](https://img.shields.io/badge/License-MIT-635BFF?style=flat-square)](https://github.com/Seramys/dshq/blob/main/LICENSE)

</div>

## 这是什么

真实模式（`dshq doctor --real`）会把 `@dshq/probe` 挂进一个临时的 DSH profile，跑完即删。它负责回答「这次加载真的发生了什么」：

- 每个插件的 apply / dispose 顺序；
- 每个 effect 的标签与是否被回收；
- 宿主服务是否真的就绪（`real / fake / missing`）。

一般不需要直接安装，`@dshq/core` 会带上它。

## 完整文档

- 探针与真实模式：<https://github.com/Seramys/dshq/blob/main/docs/architecture.md>
- 主仓库：<https://github.com/Seramys/dshq>

MIT License © dshq contributors

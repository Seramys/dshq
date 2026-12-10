# DSHQ · DSH 插件质量门禁

**能启动 ≠ 能卸载。能加载 ≠ 能上生产。**

DSHQ 给 DeepSeek Harness（DSH）插件做出厂质检：在独立进程里真实加载和卸载插件，检查它卸载后留下了什么——没清掉的定时器、没回收的事件监听、没释放的服务注册、HMR 残留——再跑一遍跨 DSH 版本的加载/卸载矩阵，最后给你一份可复现的报告、一个 clean / warning / broken 判定，和一个能贴进 README 的徽章。

装进 DSH 后，侧边栏就是你的插件体检台：总分、依赖图、副作用清单、场景 trace、问题与修复建议，一键重跑。日常使用不需要终端。

## 30 秒上手

1. DSH → **插件 → 添加插件**，输入 `@dshq/dsh-plugin`，安装；
2. 重启 DeepSeek Harness；
3. 打开 **设置 → DSHQ**，点「运行体检」。

装完就能看到每个插件的分数和徽章，点进任意插件可以看到完整的证据链。

## 你会得到什么

- **卸载质量**：effect 泄漏、重复注册、生命周期顺序、HMR 残留，逐条列出；
- **跨版本兼容**：同一份插件在多个 DSH 版本里真实加载 / 卸载，告诉你哪个版本会崩；
- **质量分与徽章**：clean / warning / broken，三档判定，README 徽章一键生成；
- **CI 门禁**：`report.json`、退出码、PR 评论，不合格的插件直接卡在合并前；
- **企业治理**：白名单、最低分、clean 门槛、审计日志、可私有化的质量 registry。

## 为什么不是「又一个体检面板」

很多工具能告诉你插件装没装上。DSHQ 多问一步：**卸载之后，它留下了什么？**

这些问题不会在安装那一刻暴露，却会在长时间运行、反复升级、企业评审时集中爆发。DSHQ 把「卸载干净」变成可执行的规则、可比较的分数、可引用的报告和 CI 门槛。

## 面向谁

- **插件作者**：5 分钟拿到可复现的质量报告和 clean 徽章，发版前就知道自己的插件干不干净；
- **平台团队**：一条命令跑跨版本矩阵，在 CI 里卡住不合格插件；
- **企业**：白名单、最低分、审计日志和私有 registry，让插件采购有据可依。

## 命令行（开发者 / CI）

```bash
dshq doctor --plugin ./my-plugin --allow-untested
dshq doctor --plugin ./my-plugin --matrix 0.2.3,0.3.0
dshq badge --report dshq-report.json --out badge.svg
```

## 链接

- 主仓库与完整文档：<https://github.com/Seramys/dshq>
- 规则、评分与报告格式：<https://github.com/Seramys/dshq/tree/main/docs>
- 许可证：MIT

---

**English** — DSHQ is the quality gate and certification layer for DeepSeek Harness (DSH) plugins: real load/unload, effect leaks, lifecycle order, HMR residue, a cross-version matrix, a reproducible report, a clean/warning/broken score, a README badge and a CI exit code.


## 组合测试（面板内）

面板侧注册了 `dshq_compose` 工具：把组合任务交给本地控制台的 `/api/compose`
队列（外部子进程执行），轮询到结束返回结论。**不在 DSH 宿主里跑插件代码。**

```
dshq_compose({ profile: "web", mode: "static" })
dshq_compose({ sources: "npm:a@1,npm:b@2", mode: "mock" })
dshq_compose({ profile: "web", mode: "real", versions: "latest,alpha" })
```

返回 `verdict`、`conflicts` 数量、`keep` / `drop` 建议；远程源缺沙箱时返回
`refused: true` 并提示安装 Docker。

面板会记住上次停留的页签（`#/compose` 等），重开回到同一页。

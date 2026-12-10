# compose-demo

一个可以直接跑通的 DSHQ 组合测试示例。

三个插件：`alpha` 与 `beta` 抢同一个工具名 `demo_shared_tool`，`gamma` 独立。
组合测试会报出一条冲突，并建议保留 `alpha` + `gamma`（或 `beta` + `gamma`）。

```bash
# 静态：毫秒级，不执行代码
npx @dshq/cli compose ./plugins/alpha ./plugins/beta ./plugins/gamma --mode static

# 模拟：真实执行 apply()，观察注册冲突
npx @dshq/cli compose ./plugins/alpha ./plugins/beta ./plugins/gamma --mode mock

# 带策略门禁（禁止 net/process，不允许 broken/degraded）
npx @dshq/cli compose ./plugins/alpha ./plugins/beta ./plugins/gamma \
  --mode static --check --policy dshq.policy.json
```

预期：`verdict conflict`，`advice.drop` 为 `["compose-demo-beta"]`（按贪心保留顺序）。

## 真机模式

需要 Docker（或 WSL2 + bubblewrap）：

```bash
npx @dshq/cli compose ./plugins/alpha ./plugins/beta ./plugins/gamma \
  --mode real --dsh 0.2.2-rc.5 --sandbox
```

## CI

`.github/workflows/compose.yml` 已配好：静态层做门禁、mock 层留报告 artifact。

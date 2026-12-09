# dshq v0.1.12

`badge.yml` 现在真的能用了。之前只在本地重放过，第一次在真实仓库跑就暴露了三个问题：

- 可复用工作流的 job 不能把权限提升到调用方没给的范围，写了 `contents: write` 会让整次运行 `startup_failure`
- 顶层 `permissions` 会**覆盖**调用方给的权限，不是取交集
- action 内部已经上传了 `dshq-report`，工作流又传一次同名 artifact，同一个 run 里 409 Conflict

## 两种模式

默认严格：只读，不写仓库，用 GitHub 自带的 workflow 徽章。

```yaml
jobs:
  quality:
    uses: Seramys/dshq/.github/workflows/badge.yml@v1
```

宽松：要分数徽章时显式开启，调用方给写权限。

```yaml
permissions:
  contents: write
jobs:
  quality:
    uses: Seramys/dshq/.github/workflows/badge.yml@v1
    with:
      publish-badge: true
```

两种都在 `Seramys/dshq-badge` 上跑通过。宽松模式会在 gh-pages 生成 `dshq.svg`。

# 插件作者工作台

四个命令覆盖「从新建到发布」。

## dshq init

```bash
dshq init my-plugin
```

生成一个**不需要构建步骤**的插件骨架（纯 JS），开箱通过 `doctor` 与契约测试：

```
my-plugin/
  package.json        # name / main / dsh / engines.dsh
  index.js            # export name / inject / apply(ctx)
  README.md
  .github/workflows/dshq.yml   # CI 里跑 doctor + contract
```

目录非空时默认拒绝，`--force` 覆盖。

## dshq dev

```bash
dshq dev --plugin .
```

监听插件目录，保存即重跑 mock 体检（毫秒到秒级），终端实时显示
`score / badge / errors / warnings / leaked`。不做真实 DSH 启动——真实矩阵
留给 CI 或发布前。

## dshq test:contract

```bash
dshq test:contract --plugin .
```

最小契约测试，不验证业务逻辑，只验证「作为一个 DSH 插件是否合格」：

| 检查 | 级别 |
|---|---|
| package.json 有合法 name | FAIL |
| 声明 dsh 字段 | WARN |
| 有可加载入口 | FAIL |
| 入口导出 apply(ctx) | FAIL |
| 卸载后无残留 effect | FAIL |
| 没有重复注册 | FAIL |
| 声明 engines.dsh | WARN |

任一项 FAIL 退出 1，可直接当 CI 门禁。

## dshq publish:check

```bash
dshq publish:check --plugin . --require-matrix
```

一条命令汇总：manifest、体检是否 clean、卸载残留、重复注册、mock 加载、
README 徽章、CI workflow、（可选）版本矩阵覆盖。有 FAIL 退出 1，
`可以发布（WARN 项按需处理）` 表示可以发。

## 与控制台的关系

`dshq inspect` 的「概览 / 插件」页已经展示分数趋势、每次体检历史与场景结果；
`组合` 页负责多插件兼容。作者工作台不重复做面板，只把反馈前移到保存时。

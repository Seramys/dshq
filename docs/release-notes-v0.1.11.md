# dshq v0.1.11

这一版来自提 PR 过程中暴露的问题，主要修误报和诊断。

## 修复：插件名解析

压缩后的入口会把名字藏在局部变量里：

```js
var Tt = "cost-meter";
export { Mt as apply, Tt as name };
```

上一版只认 `X as name`，把未压缩的 `export { name }` 弄坏了，而那是源码里最常见的写法。现在两种都认，各自有用例。

## 诊断

`target plugin did not reach active` 现在会说明在等哪个 fiber、探针实际看到了什么：

```text
等待 fiber「cost-meter / dsh-cost-meter」，探针实际看到：cost-meter
```

或者：

```text
等待 fiber「broken-import / dsh-broken-import」，探针没有记录到任何插件快照（插件可能没被加载）
```

`--sandbox` 会先查一次后端再开跑，降级当场说明，不等跑完才报：

```text
dshq: sandbox docker
```

## 回归保护

新增 `examples/minified-name-plugin` 和沙箱回归测试（`DSHQ_TEST_SANDBOX=1` 打开），在真实 Docker 沙箱里确认压缩产物的名字能被解析、插件能到 active。

## 工具

- `node scripts/check-index.mjs`：确认 dshq 真的进了公共索引。合并当天查不到是正常的，`dsh-plugin-catalog` 只在每日定时任务里发布。
- `badge.yml` 增加了 CLI 输出为空时的显式报错，不再静默生成空徽章。

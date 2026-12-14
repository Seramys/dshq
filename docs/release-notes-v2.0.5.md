# dshq v2.0.5

新增一条规则，专门识别「插件加载了，但按名字找不到它」这种最容易查错方向的情况。

## `lifecycle/missing-name-export`

Cordis 用插件入口导出的 `name` 给 fiber 命名：

```js
let name = plugin.name
if (name === 'apply') name = undefined   // 只导出 apply 时
```

拿不到 `name` 时 fiber 叫 `root`。插件本身能正常加载，但所有**按名字观察它**的工具——dshq 的探针、依赖图、热重载——都会失明。

之前 dshq 报的是「60 秒内没有加载，插件可能没被加载」，指向入口路径和依赖，作者按这条排查会走错方向。真实原因只是少了一行 `export const name`。

现在会明确报出来：

```
lifecycle/missing-name-export  warn
入口没有导出 name：Cordis 会把 fiber 命名为 root，
按名字观察它的工具（包括 dshq、依赖图、热重载）都找不到它
fix: 在插件入口加 `export const name = "<插件名>"`，与 apply / inject 并列。
```

超时信息里也会带上探针看到的 fiber 名，而不是只说「什么都没看到」。

## 为什么用静态扫描判断

探针在 root fiber 创建之后才订阅生命周期事件，运行时看不到它。所以主信号是静态分析：dshq 本来就解析入口的 `export const name`（含打包后的 `export { kt as name }` 形式），解析不到就说明缺这一行。运行时结果作为补充信号。

## 实测

| dsh-glassbox | score | 规则 |
|---|---|---|
| 0.2.2（缺 `name`） | 59 / broken | 报出 `lifecycle/missing-name-export` |
| 0.2.3（补了 `name`） | 96 / clean | 不再报 |

## 验证

- `npm run build`、`npm run typecheck`、`npm test`（222 通过 / 3 跳过）全部通过。
- 新增 `missing-name-export.test.ts`（缺 name 报 warn、有 name 不报、无入口不重复报）和 `real-ledger.test.ts` 两条运行时回归。

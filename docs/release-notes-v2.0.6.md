# dshq v2.0.6

2.0.5 的 `lifecycle/missing-name-export` 只解释了根因，没改结论——插件照旧被判 59 分 broken。这一版把它改对。

## 之前错在哪

glassbox 0.2.2 缺 `export const name`，探针按 fiber 名匹配不到，60 秒超时，最后报两条 error：

```
effects/no-leak-on-unload  error  target plugin did not reach active …
runtime/dsh                error  target plugin did not reach active …
```

但插件其实是好的——它正常加载、正常卸载。我们只是**找不到它**，却把「找不到」记成了插件的错误。加一条说明不够，结论本身是错的。

## 真正的修法：按 loader entry 认插件

Cordis 的 loader entry 自带 `options.name`，也就是 `package.json` 的包名。这是安装事实，不依赖插件怎么写入口。探针现在先读它：

```js
const entry = fiber?.ctx?.fiber?.entry ?? fiber?.entry
const declared = entry?.options?.name
```

命中之后把 snapshot 的 `name` 写成 entry 包名、保留 `fiberName` 原始名，adapter 侧所有按名字匹配的逻辑都不用改。

实测 glassbox 0.2.2 的 fiber 名是 `Include`（沿祖先链回退，不是 `root`），靠 entry 名才认出来。

## 修复前后

| glassbox 0.2.2 | 2.0.5 | 2.0.6 |
|---|---|---|
| score | 59 / broken | **94 / clean** |
| `effects/no-leak-on-unload` | error | 消失 |
| `runtime/dsh` | error | 消失 |
| `lifecycle/missing-name-export` | warn | warn（保留，这才是真问题） |

## 顺带修掉的两个噪音

**规则误报普通 npm 包**：`zod`、`@dshq/core` 没有 `dsh` 字段，不会被 Cordis 加载成 fiber，不该报缺 name。现在先看 `manifest.dsh`。

**模板字符串被当成真名字**：`@dshq/cli` 入口里有 `export const name = '${name}'`（`dshq init` 的骨架模板），旧解析返回了 `"${name}"`。现在只认普通字符串字面量。

## 验证

- `npm run build`、`npm run typecheck`、`npm test`（223 通过 / 3 跳过）全部通过。
- 三插件真实重扫：
  - glassbox 0.2.2（缺 name）→ 94 / clean，0 error，只报 `missing-name-export`
  - glassbox 0.2.3（已修）→ 96 / clean，不报该规则
  - costacean 0.1.1 → 96 / clean，loadTimeMs 23ms，scenario pass

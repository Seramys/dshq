# 声明式豁免（accept）

> 有些告警是对的，但对这个插件没有意义。与其习惯性忽略，不如写下来。

静态分析只能看形状。它分不清「这段 `spawn` 是插件设计的一部分」和「这段 `spawn` 是疏漏」，所以对某些仓库会一直报同一批告警。反复看到、反复忽略，最后整张报告都没人看了。

`accept` 让作者把这类发现显式声明出来：规则、位置、理由、到期时间。声明进版本库，能在 PR diff 里看见。

## 写在哪

优先读 `<plugin>/dshq.config.json`；没有这个文件时读 `package.json` 的 `dshq` 字段。

```json
{
  "accept": [
    {
      "rule": "security/no-unsafe-spawn",
      "target": "lib/agy.js",
      "reason": "启动外部 CLI 探测搜索引擎，参数来自白名单",
      "expires": "2027-06-01"
    }
  ]
}
```

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `rule` | 是 | 规则 ID，例如 `security/no-unsafe-spawn` |
| `target` | 否 | 文件路径（相对插件根）或 finding 的 target。省略表示整条规则 |
| `reason` | 是 | 为什么这条告警可以接受。**缺了直接报错** |
| `expires` | 否 | ISO 日期；过了这天声明失效，告警恢复 |

## 行为

- **命中的发现**从计分里移出，列进报告的 `accepted`，消息后面附上理由。
- **没有理由的声明**不生效，并在报告里报 `accept/invalid`（error）。
- **声明了但没命中**任何发现，报 `accept/stale`（info）——说明可以删掉了。
- **过了 `expires`** 的声明失效，对应告警恢复，并报 `accept/expired`（warn）。

最后两条是照着 ESLint 的 `reportUnusedDisableDirectives` 和微软 HVE Core 的“未修复项必须有负责人和过期时间”做的：豁免会腐烂，得有东西提醒你清理。

## 一次性豁免

排查时用命令行，不落盘：

```bash
dshq doctor --plugin . --accept security/no-unsafe-spawn:lib/agy.js
dshq doctor --plugin . --accept perf/load-time-budget
```

CI 里也可以：

```yaml
- uses: Seramys/dshq@v1
  with:
    accept: "security/no-unsafe-spawn:lib/agy.js,perf/load-time-budget"
```

长期豁免请写进配置文件，别留在命令行——命令行的理由固定是“命令行 --accept”，在报告里看不出为什么。

## 为什么不做行内注释

ESLint 那种 `// eslint-disable-next-line` 对 dshq 不适用：插件发布的通常是构建产物（`lib/*.js`），压缩后行号会漂移，注释也可能被构建工具丢掉。集中声明在源仓库里更稳，也更容易 review。

## 报告里的样子

```json
{
  "findings": [ /* 仍然计分的 */ ],
  "accepted": [
    {
      "ruleId": "security/no-unsafe-spawn",
      "severity": "warn",
      "message": "插件启动外部进程 1 处（已声明：启动外部 CLI 探测搜索引擎，参数来自白名单）",
      "file": "lib/agy.js"
    }
  ],
  "acceptSource": "dshq.config.json"
}
```

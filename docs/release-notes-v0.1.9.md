# dshq v0.1.9

## 声明式豁免

静态规则分不清「这段 spawn 是设计的一部分」和「这段 spawn 是疏漏」，所以对某些仓库会一直报同一批告警。现在可以写下来：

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

放在插件根的 `dshq.config.json`，或 `package.json` 的 `dshq` 字段。命中的发现移出计分，列进报告的 `accepted`，理由附在后面。

缺 `reason` 直接报错；声明了但没命中会提示可以删掉；过了 `expires` 告警恢复。一次性排查可以用 `--accept rule:target`。

见 [docs/accept.md](accept.md)。

## CI 接入

- 新增可复用工作流 `.github/workflows/badge.yml`：跑检查，把徽章推到 `gh-pages`。调用方三行接入。
- `action.yml` 里的 `@dshq/cli` 不再用 `@latest`，改成钉版本加 tarball sha512；发版时自动改写。
- `dshq badge --registry <url>` 会打印 registry 托管的徽章地址，优先于落盘 SVG。
- `fail-on` 新增 `broken`。

见 [docs/ci.md](ci.md)。

## 沙箱后端可见

报告新增 `isolationBackend`。真实模式降级时（例如 Docker 不可用退回 WSL）会额外产出一条 `runtime/sandbox-fallback` 警告。之前只写 `isolation: sandbox`，看不出实际用的哪一层。

## 真实模式

- 插件改用 `npm pack` 后安装，避免链接安装时解析不到宿主包。
- 去掉 `dsh plugin add` 自动写入的 bundle 条目，防止同一插件加载两遍。
- 沙箱补 CA 证书（slim 镜像不带），用独立命名卷挂到 `/etc/ssl/certs`。
- 清理临时目录失败不再算体检失败。
- HMR 超时标为未验证，不再判 broken。

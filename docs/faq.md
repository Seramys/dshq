# FAQ / 故障排查

> 完整的问题清单：真实 DSH、矩阵、演示数据、注册表与安全边界。
>
> 返回 [README](../README.md)。

## FAQ / 故障排查

<details>
<summary><b>为什么不能只装一个 DSH 插件，非要用外部 runner？</b></summary>

自卸载悖论：测「卸载插件」的代码不能住在被测插件里。除此之外，坏插件会拖垮进程，CI 需要 exit code，版本矩阵必须启动不同 DSH 进程。外部 runner 是唯一能同时满足这四点的位置。

</details>

<details>
<summary><b>dshq 会上传我的插件代码或报告吗？</b></summary>

不会。报告默认写在本机；registry 发布必须显式执行 `dshq registry publish`。CLI 没有 `postinstall` 网络请求。

</details>

<details>
<summary><b>`--real` 需要什么？</b></summary>

Node ≥ 24.9、可用的 `@deepseek-ai/dsh`（会自动装到缓存），以及插件的**已构建 JS 入口**（`main` / `module` 指向 `.js` / `.mjs` / `.cjs`）。TS 源码会直接报错并提示先构建。

</details>

<details>
<summary><b>为什么 clean 徽章要求版本矩阵？</b></summary>

没有矩阵时 `compatibility` 是 `untested`，按已测维度归一后分数可能很高，但不代表跨版本可用。要么跑 `--matrix`，要么显式接受 `--allow-untested`。

</details>

<details>
<summary><b>控制台为什么显示演示数据？</b></summary>

`npm run dev:web` 在没有 `/api/report` 时使用 `src/lib/demo.ts` 的三份演示报告。要看真实数据，用 `dshq inspect --profile <name>` 或 `dshq inspect --report <file>`。

</details>

<details>
<summary><b>Windows 下环境变量怎么写？</b></summary>

PowerShell：

```powershell
$env:DSHQ_DSH_CACHE="D:/dshq/.dshq/cache"
```

cmd：

```bat
set DSHQ_DSH_CACHE=D:\dshq\.dshq\cache
```

bash：

```bash
export DSHQ_DSH_CACHE="D:/dshq/.dshq/cache"
```

</details>

<details>
<summary><b>远程 registry 启动失败？</b></summary>

默认只监听 `127.0.0.1`。远程监听（`DSHQ_REGISTRY_HOST=0.0.0.0`）且没有任何 token 时会拒绝启动，这是故意的。先配置 `DSHQ_REGISTRY_TOKENS`。

</details>

<details>
<summary><b>dshq 能跑不可信的插件吗？</b></summary>

不建议。MVP 是 best-effort 隔离：临时 workspace、临时 DSH home、默认禁网、资源 / 时间限制、kill 进程树。它**不是安全边界**，不能用来跑真正恶意的代码。硬隔离在企业阶段。

</details>

---


# dshq compose：一组插件能不能一起活

`dshq doctor` 回答「**这个插件**卸载干净吗」。
`dshq compose` 回答「**这一组插件**一起装，还能不能活」。

单插件干净 ≠ 组合干净。两个插件各自都能优雅卸载，不代表它们不会抢同一个
`tool` / `service` / `command` / `ui` 名字。compose 就是把这个组合问题变成
可执行、可复现、可进 CI 的判定。

```
dshq compose ./plugins/a ./plugins/b ./plugins/c
dshq compose npm:dsh-cost@0.1.0 npm:dsh-ocr@2.1.0   # 不用先安装，直接组合 npm 上的插件
dshq compose gh:someone/dsh-plugins#main            # 组合 GitHub 仓库
dshq compose --from-profile web                      # 直接测本机 profile 里已装的全部第三方插件
```

**不用先装进你的 DSH。** 远程源（npm / GitHub / tarball）会被下载到独立的临时
沙箱目录，测完即删；用户的 profile 和 home 完全不被触碰。远程源默认走
`static`（不执行陌生代码），要跑 mock/real 必须显式指定，且建议加 `--sandbox`。

## 三层阶梯

| 模式 | 命令 | 执行什么 | 单次成本 | 证据等级 | 适合 |
|---|---|---|---|---|---|
| **static** | `--dry-run` | 只读每个插件的声明面（registrations），找跨插件重名 | 毫秒级 | inferred | CI、编辑器保存钩子、快速预检 |
| **mock**（默认） | `--mode mock` | 在**共享的模拟 Cordis 上下文**里逐个执行 `apply()`，观测真实注册面 | 秒级/插件 | observed | 本地开发、PR 门禁、二分收敛 |
| **real** | `--mode real` | 真实 DSH 进程里安装并加载整组插件 | 分钟级 | observed | 发布前最终确认、平台验收 |

三层是递进的：static 先过滤明显的名字撞车；mock 真跑代码，能发现动态注册；
real 只做最终权威验证。**不要把 real 用在全组合扫描上**——先 mock 收敛，
再 real 确认最小集。

## 典型输出

```
dshq compose  mock · 3 plugins · 2.0s
verdict conflict

  ok  demo-a@1.0.0  effects 1  leaked 0
  ok  demo-b@1.0.0  effects 1  leaked 0
  ok  demo-c@1.0.0  effects 1  leaked 0

conflicts
  tool fs.read  ← demo-a, demo-b

minimal failing set: demo-a, demo-b
```

- `minimal failing set`：对失败组合做删减收敛，得到**去掉任何一个都不再失败**的子集。
- `passing subset`（`--grow`）：按输入顺序贪心加入，得到一个能通过的子集。

## verdict 语义

| verdict | 含义 | exit code |
|---|---|---|
| `pass` | 没有跨插件冲突，也没有加载失败 | 0 |
| `conflict` | 有跨插件注册冲突（tool/service/command/ui/同名包） | 1 |
| `broken` | 有插件 `apply()` 失败或没进入 active | 1 |
| `degraded` | 能加载，但有 effect 泄漏或运行时错误 | 1 |
| — | 安全策略拒绝执行（远程源没有沙箱后端） | **3** |
| — | 配置/安装失败（版本、网络、参数） | 2 |

**event 不算冲突**：DSH 允许同一个事件有多个 handler，事件重叠只记录、不判错。

**real 层不按 effect 标签判冲突**：真实 DSH 的 effect 标签不带注册名（如
`tools.register()`），重复注册会表现为**加载失败**（`broken`），由 stderr 根因
归属到具体插件，例如：

```
plugin failed to activate: tool "dsh_echo" is already registered
```

**blocked 不是失败**：测试 profile 缺宿主服务（插件停在 pending）或提前结束时
没观测到加载结果，插件会标成 `blocked`（未验证），计入 `notes`，不影响 verdict。
`web` 等常驻模板下进程不会因 stdin 关闭而退出，**卸载快照不可观测**——这类
模式的 real 只判加载与冲突，effect 泄漏仍以 mock / doctor 为准。

## 常用 flag

| flag | 作用 |
|---|---|
| `--from-profile <name>` | 组合本机 DSH profile 里已装的全部第三方插件 |
| `--home <dir>` | `--from-profile` 使用的 DSH home |
| `--include-core` | 连 `@deepseek-ai/*` 一起组合（不建议） |
| `--dry-run` | 等价 `--mode static` |
| `--mode <static\|mock\|real>` | 选择阶梯，默认 mock |
| `--minimize` / `--no-minimize` | 失败组合的最小化收敛：mock 默认开启，real 需显式 `--minimize` |
| `--grow` | 贪心求一个可用子集（默认关闭） |
| `--json` / `--out <file>` | 输出 JSON 到 stdout / 文件 |
| `--timeout <ms>` | real 模式启动超时，默认 120000 |
| `--dsh-bin` / `--dsh-command` / `--dsh-cache` | 指定真实 DSH |
| `--sandbox` | 等价 `--isolation auto`（Docker → WSL2+bwrap；远程源无后端则拒绝） |
| `--isolation <auto\|docker\|wsl\|best-effort\|none>` | 指定隔离后端；显式后端不可用直接报错 |
| `--allow-degraded` | 允许远程源在宿主执行（交互输入 `run-untrusted`；CI 需 `--yes-i-understand`） |
| `--allow-network` | 允许插件联网 / 子进程（execute 阶段） |

## 规模与耗时（本机实测，2026-12-09）

| 模式 | 插件数 | 实测耗时 | 说明 |
|---|---|---|---|
| static | 50 | 0.37s | 只读声明面，线性增长，几百个也很快 |
| mock | 50 | 2.2s | 每个插件 import + apply，约 40ms/插件 |
| real | 8 | 117s | 约 15s/插件（打包 + 安装 + 启动 + 卸载） |
| real（`--from-profile web`） | 2 | 45s | 本机真实 profile，含 blocked 收敛 |

**没有硬上限**：real 模式的成本是线性的（安装 + 启动），建议一次 ≤10 个插件；
更大的组合先用 static / mock 收敛到可疑子集，再对子集跑 real。

二分/贪心预算：mock 最多 200 次子集运行，real 最多 8 次；超出预算会停止收敛，
报告里保留当前结果。

## 远程源

| 形式 | 例子 | 说明 |
|---|---|---|
| npm | `npm:dsh-cost@0.1.0` | `npm install --ignore-scripts`，postinstall 不执行 |
| GitHub | `gh:owner/repo#ref` | `git clone --depth 1`；未构建的 TS 仓库 real 会拒绝 |
| tarball | `https://…/plugin.tgz` 或本地 `.tgz` | 下载/解压到临时目录 |
| 本地目录 | `./plugins/a` | 不复制，直接读 |

**默认模式**：含远程源且没有显式 `--mode` 时自动用 `static`。远程源在 mock /
real 下**必须在沙箱里执行**：

- mock：远程源默认拒绝（P0；后续用容器化 mock 替代），避免在 dshq 进程内跑陌生 `apply()`；
- real：没有 Docker / Podman / WSL2+bwrap 后端时 **exit 3 拒绝执行**，不会静默降级到宿主；
- 只有显式 `--allow-degraded`（交互输入 `run-untrusted`；CI 需再加 `--yes-i-understand`）才允许在宿主执行，并写进报告。

## 能力台账（恶意/越权行为的可见性）

`static` 与 `mock` 会给每个插件输出 `capabilities`：

- **static（inferred）**：`process.env.X` 读取、`exec/spawn/execSync/spawnSync…` 调用点。
- **mock（observed）**：apply() 期间真实发生的 fs 读写、子进程、网络访问。
- **real**：暂不观测（真实 DSH 进程里不注入钩子）。

```json
"capabilities": [
  { "kind": "process", "target": "echo hi", "count": 1 },
  { "kind": "fs", "target": "write:C:\\Temp\\x.txt", "count": 1 }
]
```

`dshq doctor` 会把观测结果变成安全发现：`security/observed-spawn`、
`security/observed-network`，静态规则则报 `security/no-unsafe-spawn`、
`security/env-access`。

**这仍然不是"判定恶意"。** 它是能力台账：告诉你插件碰了什么。观测有边界——
通过 ESM 命名导入、原生插件、动态 eval 的访问可能绕过；要隔离执行请用
`--sandbox`。verdict 也不会因为能力台账而变（除非你把它接进企业策略）。

## 安全边界（重要）

**compose 不是安全扫描器，也不判断"恶意行为"**——它输出能力台账，只回答
"这组插件能不能一起活"。但**执行位置**按信任级别决定：

| 来源 | 信任 | mock | real |
|---|---|---|---|
| 本地目录 / `--from-profile` | local | 进程内（报告 `assurance.isolation=in-process`） | 宿主（`host`）；`--sandbox` 可隔离 |
| `npm:` / `gh:` / tarball / URL | remote | **拒绝（exit 3）** | **强制沙箱**；无后端 exit 3 |

- 沙箱默认：**断网**、插件只读、假 HOME、环境变量白名单、不挂 `~/.ssh` / `~/.dsh` / `docker.sock`、`--cap-drop ALL`、只读根。
- `--isolation none` / `best-effort` 对远程源等价于「要求用户显式降级」；没有 `--allow-degraded` 直接拒绝。
- WSL 只接受 **bubblewrap 冒烟通过**；`unshare` 兜底已下线（它会暴露 `/mnt/c`，不是沙箱）。

实测（本机 Docker）：恶意 fixture 在沙箱里 `envKeys=[]`、`HOME=/work/home`、
`~/.ssh`/`~/.dsh` 不存在、`/mnt/c` 不存在、写根目录失败；报告
`assurance.isolation=sandboxed`、`trustBoundary=container`。要判断行为，仍然用
`dshq doctor` 的规则；compose 负责的是「在隔离环境里真实跑」。

## 发布到 registry（分享页与徽章）

```bash
dshq compose ./a ./b --mode real --dsh latest --publish http://127.0.0.1:4323
```

输出分享页与徽章地址：

```
compose → http://127.0.0.1:4323/compose/<id>
badge   → http://127.0.0.1:4323/badge/compose/<id>.svg
```

Registry 新增接口（本地 127.0.0.1）：

| 方法 | 路径 | 作用 |
|---|---|---|
| POST | `/api/compose` | 上传组合报告，返回 id/分享页/徽章 |
| GET | `/api/compose` | 列表；`?plugins=a,b` 按插件集合过滤 |
| GET | `/api/compose/:id` | 读取单份组合报告 |
| GET | `/compose/:id` | 只读分享页（版本矩阵、插件、冲突、说明） |
| GET | `/badge/compose/:id.svg` | 托管徽章 |

认证与报告发布一致：写用 `publish`/`admin` token，读用 `read` token；
本机无 token 时开放。分享页只展示组合结论，不包含插件代码或用户数据。

## 控制台里的冲突图

组合页在报告含冲突时展示冲突图（React Flow）：

- 节点按**连通分量**分色，同一分量的插件同色；
- 边标注 `kind:target`，例如 `tool:shared.tool`；
- 建议去掉的插件节点标红并加删除线；
- 点「按建议保留」把建议去掉的插件从来源列表移除，可直接重跑。

来源超过 10 个时页面会提示先用 `--chunk` 分批探测。

registry 的分享页也会展示「冲突图建议」（保留 / 建议去掉），方便把结论发给别人。

## 大规模组合：分批与冲突图

```bash
# 12 个以上插件时建议分批：每批独立沙箱，最后合并冲突
dshq compose ./plugins/* --mode mock --chunk 5

# 直接扫本机 web profile 的全部第三方插件
dshq compose --profile-scan --mode static
```

**冲突图建议**会写进报告（`advice`）并打印：

```
冲突图建议
  big-2 ↔ big-4  tool:shared.tool
  保留：big-1, big-10, big-11, big-12, big-5, big-6, big-7, big-8, big-9
  去掉：big-2, big-3, big-4
```

- 冲突对建成图，按连通分量分组；
- 「保留」用贪心近似最大独立集（按度数从小到大选），结果可解释；
- 跨批冲突按注册面合并——同一 target 被不同批次的插件注册也算冲突。

**注意**：分批时批次之间的加载顺序不真实，所以分批适合"规模探测 + 找冲突对"，
最终结论建议整组复跑一次。

**耗时预估**：插件数 × 版本数 × 模式粗算，超过 2 分钟会先提示，例如
「预计 约 3 分钟（12 个插件 × 0.2.2-rc.5）」。

## 可复现与第三方复核

每份报告现在都带 `reproduce` 清单和内容哈希：

```json
{
  "hash": "sha256:...",
  "reproduce": {
    "dshqVersion": "0.1.12",
    "sources": [{ "spec": "npm:a@1", "kind": "npm", "digest": "sha256:...", "trust": "T1" }],
    "dshVersions": ["0.2.2-rc.5"],
    "mode": "real",
    "isolation": "docker",
    "policy": { "forbidCapabilities": ["net"] },
    "environment": { "os": "win32", "arch": "x64", "node": "24.23.0", "dshVersions": ["0.2.2-rc.5"] },
    "command": "dshq compose npm:a@1 --mode real"
  }
}
```

```bash
# 按报告里的输入原样重跑
dshq compose --reproduce reports/compose.json

# 第三方复核：校验哈希 + 比较环境
dshq verify-report reports/compose.json
dshq verify-report reports/compose.json --hash-only
```

`verify-report` 做两件事：哈希不匹配说明报告被改过（退出 1）；环境指纹不同
（OS/arch/Node/隔离后端/DSH 版本）则明确提示「结论不可直接比较」，但不会
判报告无效。

哈希覆盖**落盘后的完整报告**，所以 CLI 在补上 `trustGrade` / `policy` 之后
才计算，避免"生成时算一次、校验时永远不匹配"。

## 策略执行层

策略现在是**执行前**门禁，不只是事后报告：

```bash
dshq compose ./a ./b --mode real --policy-preset strict
dshq policy show --preset strict        # 看合并后的生效策略与来源
dshq policy validate dshq.policy.json   # 校验策略文件
```

内置三档：

| 预设 | 通过率 | 禁止能力 | 强制隔离 | 不允许 fake | 违规级别 |
|---|---|---|---|---|---|
| `strict` | 100% | net, process | 是 | 是 | error |
| `balanced` | 100% | process | 是 | 否 | error |
| `permissive` | — | — | 否 | 否 | warn |

合并顺序：**预设 → 用户级 `~/.dshq/policy.json` → 项目级 `./dshq.policy.json`**，后者覆盖前者。

执行前拦截：策略里的 `forbidCapabilities` 一旦在插件声明面命中，compose 直接
拒绝启动（exit 3），不会先跑一遍再判。实测含 `execSync` 的插件在 `strict` 下
输出「策略禁止的能力在执行前被检出：process（index.js:10）。未启动执行。」

例外与分级：

```json
{
  "forbidCapabilities": ["env"],
  "severity": "error",
  "allowlist": [{ "plugin": "canary", "rule": "forbidCapabilities", "reason": "内部夹具" }]
}
```

allowlist 命中的违规降为 `warn`（仍出现在报告里）；`severity: warn` 时所有违规
都只记录、不阻断。

## 实时进度、并行与取消

控制台的组合任务现在跑在独立子进程里（`dshq compose-worker`），进度通过
SSE 实时推送：

```
GET /api/compose/:id/stream     # event: log / version / done
```

- 页面优先用 SSE，失败时自动退回轮询。
- **取消是真的杀进程**：`DELETE /api/compose/:id` 会 SIGTERM 子进程，
  3 秒后仍在则 SIGKILL；任务状态变为 `cancelled`。
- 因为执行在子进程，插件代码崩溃不会影响控制台与 DSH 宿主。

并行版本（只对已缓存/已安装的版本有意义）：

```bash
dshq compose ./a ./b --mode real --dsh latest,alpha --concurrency 2
```

实测冷跑两版本：串行 39.8s → 并行 27.7s；热缓存时两者都在 1s 以内，
并行收益不大（瓶颈变成进程启动）。

## 结果缓存与增量

```bash
# 默认开启；命中时直接复用上次结论
dshq compose ./a ./b --mode real --dsh latest

# 关闭 / 指定缓存目录
dshq compose ./a ./b --no-cache
dshq compose ./a ./b --cache-dir .dshq-cache

# 清理
dshq cache clear
```

缓存 key = **插件内容摘要 × 模式 × DSH 版本 × 隔离后端**。任一项变化都会失效：

- 改一个字节的插件代码 → 摘要变 → 重跑；
- 换 DSH 版本或隔离后端 → 重跑；
- 策略、信任库变化不影响缓存 key，但 `--check` 仍按本次策略重新判定。

只缓存 `pass` 的结论——失败结果每次重跑，避免把偶发环境问题固化。命中时
报告带 `reused: true` 和一条说明，矩阵模式下逐版本也有 `reused`。

实测：真机矩阵冷跑 22.9s，热缓存 0.9s。

## 组合发现与推荐

```bash
# 在 registry 里找包含这些插件的已验证组合
dshq compose-recommend --plugins a,b --registry http://127.0.0.1:4323

# 目录站/市场嵌入：查这组插件有没有已验证组合
curl "http://127.0.0.1:4323/api/compose/verify?plugins=a,b&dsh=0.2.2-rc.5"
```

`verify` 返回 `pass / conflict / partial / unknown`，并附带分享页与徽章地址；
`partial` 表示没有完全一致的组合，但有一个包含这些插件的更大组合。

控制台「组合」页会读取 registry 的已验证组合（通过 `/api/registry/compose`
代理，可用 `DSHQ_REGISTRY_URL` 指定 registry），点「填入来源」即可复用。

## 信任库、企业策略、审计与签名

```bash
# 审阅一个远程来源：记录 spec + 内容摘要（摘要变化会自动降级）
dshq trust add npm:dsh-cost@0.1.0 --note "内部已审计"
dshq trust list
dshq trust remove npm:dsh-cost@0.1.0

# 企业策略（默认读取 ./dshq.policy.json）
dshq compose ./a ./b --mode real --policy policy.json --check

# 审计：每次组合追加一行到 ~/.dshq/audit/compose.jsonl
dshq compose ./a ./b --mode static          # 默认写审计
dshq compose ./a ./b --mode static --no-audit

# 报告签名：Ed25519
dshq compose ./a ./b --mode real --out reports/c.json --sign key.pem
```

信任分级：

| 级别 | 条件 | mock/real |
|---|---|---|
| T0 | 本地目录 | 允许（报告标 in-process/host） |
| T1 | 远程源 + spec 与**内容摘要**都在信任库 | **仍然必须沙箱** |
| T2 | 未审阅的远程源 | 仅 static；执行必须沙箱 |

策略文件示例：

```json
{
  "minPassRate": 1,
  "forbidCapabilities": ["net", "process"],
  "requireIsolation": true,
  "allowFakeServices": false
}
```

策略违规不会改变 compose 自身的 verdict，但会让 `--check` 失败（退出 1），
并写进报告 `policy` 字段与审计记录。签名覆盖的是**落盘后的报告文件字节**，
校验方用公钥直接验文件即可。

## CI 门禁、报告归档与回归对比

```bash
# 门禁：非 pass 就退出 1，并打印可贴 PR 的 Markdown 摘要
dshq compose ./a ./b --mode real --dsh latest --check

# 归档：矩阵模式每个版本一份，另存 compose.json
dshq compose ./a ./b --mode real --dsh latest,alpha --out-dir reports/

# 徽章：只有全 pass 且没有 fake 服务时才叫 compose-clean
dshq compose ./a ./b --mode real --out reports/compose.json --badge

# 回归对比：标出「从好变坏」和「修复」
dshq compose-diff reports/old/compose.json reports/new/compose.json --check
```

`compose-diff` 关注三类回归：版本结论（pass → 非 pass）、新增冲突、插件
applied → failed/blocked。修复项也会列出，但不会让退出码非零。`--check`
只在有回归时退出 1。

控制台的任务历史持久化在 `~/.dshq/compose/history.json`，重启后仍可查看。

## 在控制台里操作（可视化）

`dshq inspect` 启动的本地控制台里有「组合」页签（DSH 面板内也会出现，因为面板
就是控制台的 iframe）：

1. **插件来源**：逐个添加本地目录 / `npm:pkg@ver` / `gh:owner/repo#ref` / `.tgz`，
   或勾选「从本机 profile 读取第三方插件」。
2. **模式**：静态（不执行代码）/ 模拟 / 真机；**DSH 版本**填 `0.2.2-rc.5` 或
   `latest,alpha`（留空用本机版本）；**隔离**选自动 / Docker / WSL2 / 不隔离。
3. 点「开始检测」，页面显示阶段日志与结果：verdict、版本矩阵、逐插件状态、
   冲突、最小失败集、服务闭包与就绪列表。

**控制台只下发任务，不执行插件代码。** 服务端把请求排进队列，由独立的
`dshq compose` 子进程执行；插件把子进程搞崩也不会影响控制台和 DSH 宿主。
远程插件在无沙箱后端时会被拒绝，页面会直接显示拒绝原因（`refused`）。

HTTP 接口（本地 127.0.0.1）：

| 方法 | 路径 | 作用 |
|---|---|---|
| POST | `/api/compose` | 创建任务，返回 job |
| GET | `/api/compose` | 列出最近任务 |
| GET | `/api/compose/:id` | 轮询单个任务（含日志与报告） |
| DELETE | `/api/compose/:id` | 取消（排队中立即取消，运行中请求终止） |

## 从 profile 直接组合

```bash
dshq compose --from-profile web --dry-run      # 先看声明面
dshq compose --from-profile web --mode mock    # 再真跑注册面
dshq compose --from-profile web --mode real    # 最后真机确认
```

`--home <dir>` 指定 DSH home（默认 `$DSH_HOME` 或 `~/.dsh`）；默认只取
第三方插件，`--include-core` 才会带上 `@deepseek-ai/*`。

## CI 里怎么用

静态层和 mock 层都能进 CI：

```yaml
- run: npx @dshq/cli compose ./plugins/a ./plugins/b --dry-run
- run: npx @dshq/cli compose ./plugins/a ./plugins/b --mode mock --out compose.json
```

real 层建议只跑「发布前确认」或 nightly：

```yaml
- run: npx @dshq/cli compose ./plugins/a ./plugins/b --mode real --timeout 300000
```

## 从零到一（完整流程）

```bash
# 1. 生成插件骨架（无需构建，开箱通过 doctor）
dshq init my-plugin && cd my-plugin

# 2. 开发时保存即体检
dshq dev

# 3. 发布前契约检查
dshq test:contract --plugin .
dshq publish:check --plugin .

# 4. 组合测试：先静态，再模拟，最后真机
dshq compose ./plugins/a ./plugins/b --mode static
dshq compose ./plugins/a ./plugins/b --mode mock --out compose.json
dshq compose ./plugins/a ./plugins/b --mode real --dsh latest --sandbox

# 5. 策略门禁 + 审计
dshq compose ./plugins/a ./plugins/b --mode real --policy-preset strict --check

# 6. 发布与分享
dshq compose ./plugins/a ./plugins/b --mode real --publish http://127.0.0.1:4323

# 7. 第三方复核
dshq verify-report compose.json
```

示例仓库：`examples/compose-demo/`（alpha 与 beta 抢同名工具，gamma 独立），
可直接跑出 `verdict conflict` 与「保留 alpha + gamma」的建议。

端到端自检：

```bash
node scripts/smoke-compose.mjs          # 8 项检查，无需 Docker
node scripts/smoke-compose.mjs --real   # 额外跑真机
```

## 版本矩阵（用户选版本）

```bash
# 单版本：用户选哪个，沙箱就下载哪个
dshq compose npm:a@1 npm:b@2 --mode real --dsh-version 0.2.2-rc.5

# 多版本矩阵：逗号分隔，接受精确版本 / dist-tag / semver 范围
dshq compose ... --mode real --dsh latest,alpha
dshq compose ... --mode real --dsh '>=0.2.2-rc.5 <0.3.0-0'
```

- **版本由用户显式选择**；不指定时 `--mode real` 用 `--dsh-version`，再退回本机版本。智能补测只是建议清单，不会偷偷跑一堆版本。
- **tag 先解析成精确版本**（`alpha → 0.2.3-alpha.4`），之后按精确版本下载、建目录、写报告。
- DSH 50 个版本全是预发布，范围匹配统一 `includePrerelease`；`>=0.2.2-rc.5` 能匹配 0.2.3-alpha.4。
- **每个版本按自己的 `engines.node` 选 Node**（例如 0.2.3-alpha.4 要 `^24.22.3 || >=26.13.1`），报告记录 `node` / `nodeSource` / `dshEnginesNode`。
- 插件 `engines.dsh` 或 `peerDependencies['@deepseek-ai/dsh-*']` 不满足该版本时，整格标 `incompatible`，**不下载、不启动**，不算插件 broken。
- 缓存：`~/.dshq/dsh-cache/dsh-<精确版本>/`，复用前校验 `package.json.version` 与完成标记；安装失败删除半成品并加锁。

报告矩阵模式：

```json
{
  "requested": ["latest", "alpha"],
  "versions": [
    { "requested": "latest", "dshVersion": "0.2.2-rc.5", "verdict": "pass", "node": "24.23.0", "dshEnginesNode": ">=24.9.0" },
    { "requested": "alpha", "dshVersion": "0.2.3-alpha.4", "verdict": "incompatible", "engineRange": "^0.2.2-rc.5" }
  ],
  "aggregate": { "tested": 2, "passed": 1, "failed": 0, "incompatible": 1 }
}
```

## 服务补齐的四层阶梯

补齐宿主服务按「能用上层就不用下层」的顺序：

| 层 | 含义 | 例子 |
|---|---|---|
| **L1 底座已有** | 选定的模板/bundle 已提供 | sdk 模板自带 `sessions` |
| **L2 单包** | 一个包就提供该服务，且它自己的 inject 能被底座满足 | `webServer ← dsh-host-webserver` |
| **L3 最轻 bundle** | 单包依赖不完整，退回**行数最少**的官方 bundle | `tools ← dsh-sdk-minimal`（37 行） |
| **L4 fake** | 没有 host provider，测试服务插件兜底 | 只有 client 侧实现的服务 |

**为什么 L2 优先**：实测 `dsh-host-webserver` 只依赖 cordis/compression，单包就能给
`webServer`，不必拉 `dsh-web-app` 的 100 个包。这是上游唯一「按服务」的粒度。

**为什么需要 L3**：有些 provider 自己有 inject（`dsh-tools` 需要 `systemPrompt`），
单包装进来会缺依赖。这时退到包含它的最轻 bundle——选**行数最少**的，不是随便
一个模板。所以「粒度粗」只发生在确实需要 bundle 的服务上，不是全局代价。

实测（插件 inject `webServer` + `sessions` + `tools`）：

```
服务补齐
  webServer        单包 ← dsh-host-webserver
  sessions         单包 ← dsh-session
  systemPrompt     单包 ← dsh-system-prompt
  tools            bundle ← dsh-sdk-minimal
```

报告里 `serviceLayers` 逐项记录决策与理由，`alternatives` 列出同层备选。

## 服务闭包（补齐宿主服务）

真实模式会读插件 `inject`，按 DSH 安装内实际提供的服务补齐 provider：

- 扫描 `@deepseek-ai/*` 包的 `super(ctx, 'x')` / `ctx.provide('x')`，按 DSH 版本生成 `服务 → 包` 索引并缓存。
- 只追加**单包 provider 行**（包从安装作用域解析，零安装），不换大模板、不装整 bundle。
- 模板已提供的服务不重复加载；client-only 包不能冒充 host provider。
- 没有 host provider 的服务会写进报告，插件停在 pending 时按 `blocked` 处理，不误判 broken。

**底座是 `sdk` 模板，不是 `web`**：`web` 会拉起整套 UI 栈，且 `dsh-web-app` 的
webserver 绑定固定端口（被占用时整棵树启动失败）。`sdk` 是 JSON-RPC 运行时，
dshq 会先发 `initialize` 握手并保持 stdin 打开，让它像常驻宿主一样跑完探测窗口。
实测同一组插件：`sdk` + 闭包约 22–30 秒，`web` 约 47 秒且可能因端口冲突直接失败。

握手参数可用 `DSHQ_SDK_PROVIDER` / `DSHQ_SDK_MODEL` 覆盖（默认
`deepseek-official` / `deepseek-chat`）；它只用于解析调用配置，没有凭据也不影响插件加载。

## 报告 schema

`--json` / `--out` 输出 `CompositionReport`（`schemaVersion: 1`）：

```json
{
  "schemaVersion": 1,
  "mode": "mock",
  "verdict": "conflict",
  "trust": "local",
  "assurance": { "isolation": "in-process" },
  "fallback": { "occurred": false, "policy": "refuse", "confirmed": false },
  "plugins": [
    {
      "name": "demo-a",
      "applied": true,
      "records": 1,
      "leaked": 0,
      "capabilities": [{ "kind": "process", "target": "echo hi", "count": 1 }]
    }
  ],
  "conflicts": [
    { "kind": "tool", "target": "fs.read", "plugins": ["demo-a", "demo-b"], "evidenceStrength": "observed" }
  ],
  "failures": [],
  "minimalFailing": ["demo-a", "demo-b"],
  "notes": []
}
```

## 已知边界

- **mock 只覆盖注册面**：共享上下文能发现跨插件注册冲突，但不模拟真实 fiber
  生命周期、HMR、版本行为——这些以 real 为准。
- **real 需要 Node 24 + 可用的 DSH**（`--dsh-bin` / `--dsh-command` / 缓存）。
- **测试 profile 缺宿主服务**的插件会停在 pending：compose 记入 `notes`，不计失败
  （与 doctor 的 `runtime/host-service` 口径一致）。
- **子插件**：插件内部 `ctx.plugin()` 注册的子插件，其 fiber 名可能与包名不同；
  台账按 manifest name 归属，子插件级归属仍未细分。
- **不测安全边界**：compose 是质量/兼容判定，不是沙箱或安全审计。

## 更新

控制台右上角在**有新版本时**才出现「↑ 更新」按钮（每 30 分钟检查一次，
页面隐藏时不检查）。设置 → 关于 里也有「检查更新」：

- 无新版本：绿色/中性提示「已是最新版本 x.y.z。」，不出现更新按钮；
- 有新版本：按钮显示「下载并更新到 x.y.z」，点击执行 `npm i -g @dshq/cli@latest`；
- 从仓库源码运行时（`installKind: local`）不会自动改源码，只给出安装命令；
- 离线或 npm 不可用时不显示按钮，只在手动检查时提示原因。

接口：`GET /api/update`（只读检查）、`POST /api/update/apply`（用户点击后执行）。

# CLI 参考

> 完整的命令行说明：快速开始、逐步示例、命令地图、flag 与环境变量。
>
> 返回 [README](../README.md)。

## CLI 快速开始（开发者 / CI）

下面这些命令面向开发者、CI 和需要批量体检的人。只想在 DSH 里可视化使用，上面的三步就够了。

### 0. 环境要求

| 依赖 | 版本 | 说明 |
|---|---|---|
| Node.js | **≥ 20** | 真实 DSH 模式需要 **≥ 24.9**；dshq 会自动通过 `npx node@24` 查找 |
| npm | ≥ 10 | 使用 npm workspaces |
| 操作系统 | Windows / macOS / Linux | CI 示例为 Ubuntu |
| DSH | 可选 | 桌面版自带 `resources/runtime/cli/bin/dsh.cmd`；也可用 npm 安装 |

> 当前版本是 `0.1.1` developer preview，npm 包已发布。下面的命令用源码运行；也可以直接 `npm i -g @dshq/cli`。

### 1. 克隆、安装、构建

```bash
git clone https://github.com/Seramys/dshq.git
cd dshq
npm install
npm run build
```

构建会产出：

- `packages/cli/dist/index.js` — CLI
- `packages/core/dist/` — 共享模型、规则、mock runtime、真实 DSH adapter
- `packages/web/dist/` — 控制台静态资源
- `packages/dsh-plugin/dist/` — DSH server + client 两半

### 2. 第一次体检：一个干净插件

```bash
node packages/cli/dist/index.js doctor --plugin examples/clean-plugin --allow-untested
```

预期输出：

```text
dshq  dsh-weather-clean@1.2.0
score 100 / clean   DSH unknown   win32-x64
nodes 6  effects 5  leaked 0  load 160ms
0 errors  0 warnings  4 info
```

`--allow-untested` 表示：这次没有跑版本矩阵，允许在没有 compatibility 覆盖的情况下出 clean 徽章。生产 CI 建议去掉它，改用 `--matrix`。

### 3. 第二次体检：一个泄漏插件

```bash
node packages/cli/dist/index.js doctor --plugin examples/leaky-plugin --allow-untested
```

预期输出：

```text
dshq  dsh-weather-leaky@0.9.0
score 69 / broken   DSH unknown   win32-x64
nodes 5  effects 2  leaked 0  load 162ms
1 errors  3 warnings  4 info
```

它至少会报出：

- **1 个 error**：`graph/missing-service`，声明了 `missingService`，但没有插件提供它。
- **3 个 warn**：`effects/no-leak-on-unload`，`setInterval` / `globalThis` / `addEventListener` 三个静态泄漏点。
- **4 个 info**：coeffect、HMR、版本矩阵的观察结果（不影响徽章）。

### 4. 链接成全局命令（可选）

```bash
npm link --workspace @dshq/cli
dshq doctor --plugin examples/clean-plugin --allow-untested
```

之后所有示例都可以把 `node packages/cli/dist/index.js` 换成 `dshq`。

### 5. 生成报告、HTML 和徽章

```bash
# 1) 产出 report.json
node packages/cli/dist/index.js doctor --plugin examples/clean-plugin --allow-untested --out dshq-report.json

# 2) 独立 HTML 报告（可直接发给同事 / 存档）
node packages/cli/dist/index.js report --report dshq-report.json --out report.html

# 3) SVG 徽章（放进 README）
node packages/cli/dist/index.js badge --report dshq-report.json --out badge.svg
```

打开 `report.html` 可以看到评分、维度、findings、矩阵和固定版本的 schema 字段。

### 6. 打开控制台

```bash
node packages/cli/dist/index.js inspect --report dshq-report.json
```

默认在 <http://127.0.0.1:4322> 启动。传了 `--report` 就只读这一份固定报告；不传 `--report` 则扫描真实 DSH profile。

<a id="real-dsh"></a>

### 7. 真实 DSH 模式（可选，但推荐）

```powershell
# Windows PowerShell
$env:DSHQ_DSH_CACHE="D:/dshq/.dshq/cache"
node packages/cli/dist/index.js doctor --plugin examples/real-plugin --real --allow-untested
```

真实模式会：

1. 解析 Node 24（`DSHQ_NODE_BIN` → 本机 Node ≥ 24.9 → `npx node@24`）。
2. 确保 `@deepseek-ai/dsh@<version>` 已安装到 `~/.dshq/dsh-cache`（可用 `--dsh-cache` 改）。
3. 建临时 `DSH_HOME`，从 `sdk` 模板初始化一个临时 profile。
4. `dsh plugin add <probe> <plugin>`，再用 `--patch` 把 `@dshq/probe` 和被测插件插进 profile。
5. 启动 `dsh --profile ... --patch ...`；探针订阅 Cordis 的 `internal/plugin` / `internal/status`，把 `active` / `failed` / `disposed` 和 `fiber.getEffects()` 标签写入 JSONL。
6. 插件 `active` 后关闭 stdin，让 DSH 优雅卸载；探针记录 `disposed` 快照。
7. 把快照转换成 `EffectLedger`：`active` 时的 effect 标签是注册项，`disposed` 时仍存在的标签是真实泄漏。
8. 报告标 `runtime: 'dsh'`，控制台显示 `real dsh`。

桌面版 DSH 可以直接指定：

```powershell
node packages/cli/dist/index.js doctor --plugin examples/real-plugin --real `
  --dsh-command "C:/Path/To/DeepSeek Harness/resources/runtime/cli/bin/dsh.cmd"
```

也可以交给自动发现：

```powershell
node packages/cli/dist/index.js doctor --plugin examples/real-plugin --runtime-mode auto --allow-untested
```

查找顺序：`--dsh-command` → `DSHQ_DSH_COMMAND` → `--dsh-bin` → `~/.dshq/dsh-cache` → PATH 上的 `dsh` → 桌面版 DSH 自带的 `dsh` → 安装到缓存。

### 8. 扫描你已经装好的插件

不需要新建插件。dshq 直接读 DSH profile 的 `package.json`、`dsh.profile.bundles` 和 `cordis.patch.yml`，列出第三方包，然后逐个体检：

```powershell
node packages/cli/dist/index.js scan --list-profiles
node packages/cli/dist/index.js scan --profile desktop
node packages/cli/dist/index.js check --profile desktop --real --allow-untested
```

输出示例：

```text
dshq check  profile desktop  C:\Users\EDY\.dsh\profiles\desktop

  @dshq/dsh-plugin   100 clean   0 err  0 warn   3 effects

  1 plugins · avg 100 · 1 clean
```

- `--fail-on error|warning|never` 控制退出码。
- `--json` / `--out` 输出机器可读结果。
- `--include-core` 把 harness 自身的插件也算进去。
- `scan` / `check` 每次重新读 profile，新装的插件会自动发现，不需要重启。

扫描器会跳过两处误报：

- **`client.js` 等浏览器端文件**：跑在页面里，没有 Cordis fiber 可卸载。
- **DSH 自带服务**：`connection`、`locale`、`agents`、`slots`、`tools` 等 100 多个真实服务名来自 `packages/core/src/dsh-services.ts`。

### 9. 开发控制台

```bash
npm run dev:web      # http://127.0.0.1:4321
npm run dev:registry # http://127.0.0.1:4323
```

没有报告时，控制台使用 `src/lib/demo.ts` 的三份演示报告（clean / leaky / broken），所以 `npm run dev:web` 可以直接看到完整 UI。

---

<a id="cli-demo"></a>


---

## 开发者：60 秒看懂（CLI）

<img src="../assets/readme/terminal.png" alt="dshq doctor 真实输出：clean 100，leaky 69" width="100%" />

<p align="center"><sub>上面是 `examples/` 里两个插件的真实输出：一个 100 分 clean，一个 69 分 broken。</sub></p>

```text
dshq  dsh-weather-clean@1.2.0
score 100 / clean   DSH unknown   win32-x64
nodes 6  effects 5  leaked 0  load 160ms
0 errors  0 warnings  4 info
```

```text
dshq  dsh-weather-leaky@0.9.0
score 69 / broken   DSH unknown   win32-x64
nodes 5  effects 2  leaked 0  load 162ms
1 errors  3 warnings  4 info

error graph/missing-service   依赖的服务 "missingService" 没有被任何插件提供
warn  effects/no-leak-on-unload  可能的泄漏点：timer:src/index.ts:24
warn  effects/no-leak-on-unload  可能的泄漏点：global:src/index.ts:26
warn  effects/no-leak-on-unload  可能的泄漏点：listener:src/index.ts:27
```

它不做三件事：**不猜**（事件日志能证明的才标 `observed`）、**不伪造**（真实模式失败不会拿 mock 顶替）、**不上传**（报告默认留在本机）。

---


---

## 命令地图

| 命令 | 作用 |
|---|---|
| `dshq scan --list-profiles` | 列出本机 DSH profiles |
| `dshq scan --profile <name>` | 列出 profile 里装了哪些第三方插件 |
| `dshq check --profile <name>` | 扫描 profile，并对每个插件跑 doctor |
| `dshq doctor --plugin <dir>` | 图谱、effect、生命周期、规则、评分（默认 mock runtime） |
| `dshq doctor --plugin <dir> --real` | 在真实 DSH 进程里加载 / 卸载插件 |
| `dshq doctor --matrix 0.2.3,0.3.0` | 附带 DSH 版本矩阵 |
| `dshq doctor --scenario "scenarios/*.yaml"` | 体检时跑场景 |
| `dshq test --scenario <glob>` | 只跑场景，输出 PASS/FAIL |
| `dshq matrix --dsh 0.2.3,0.3.0` | 单独跑矩阵 |
| `dshq matrix --dsh 0.2.2-rc.5 --real --sandbox` | 矩阵的每个版本都在沙箱里真实运行 |
| `dshq compose <dirs...> --mode real --sandbox --dsh-version 0.2.2-rc.5` | 组合测试跑在沙箱里，装的就是你选的桌面版本 |
| `dshq compose <dirs...> --dry-run` | 静态对比一组插件的声明面冲突 |
| `dshq compose <dirs...>` | 共享 mock 上下文里真跑 apply()，找跨插件注册冲突 |
| `dshq compose <dirs...> --mode real` | 真实 DSH 进程里加载整组插件 |
| `dshq compose ... --mode real --dsh latest,alpha` | 按用户选择的版本矩阵逐个下载并执行 |
| `dshq compose --from-profile <name>` | 组合测试本机 profile 里已装的第三方插件 |
| `dshq compose npm:pkg@ver gh:owner/repo` | 组合远程插件：下载到临时沙箱，不碰本机 profile |
| `dshq profile --report <json>` | 聚合 trace 的耗时、token、成本 |
| `dshq report --report <json> --out <html>` | 生成独立 HTML 报告 |
| `dshq badge --report <json> --out <svg>` | 生成 SVG 徽章 |
| `dshq inspect` | 启动本地控制台；`--report` 读固定报告，否则扫描真实 profile |
| `dshq registry publish --report <json>` | 发布到 registry |
| `dshq registry list` | 列出 registry 里的插件 |

### 常用 flag

| Flag | 作用 |
|---|---|
| `--json` | 机器可读输出 |
| `--out <file>` | 写 report JSON |
| `--no-runtime` | 跳过运行时模拟，只做静态分析 |
| `--real` | 真实 DSH 进程 |
| `--runtime-mode mock \| auto \| dsh` | 运行时选择；`auto` 自动发现本机 / 桌面版 dsh |
| `--dsh-command <path>` | 直接指定 `dsh` 可执行文件 |
| `--dsh-bin <path>` | 指定 `@deepseek-ai/dsh/lib/bin.js` |
| `--dsh-cache <dir>` | 指定 DSH 安装缓存 |
| `--timeout <ms>` | 真实 DSH 启动超时，默认 60000 |
| `--keep-temp` | 保留临时 DSH home，便于排查 |
| `--strict` | 把 inferred 发现也纳入严格判定 |
| `--allow-network` | 允许插件声明外部进程 / 网络行为 |
| `--allow-untested` | 没有版本矩阵时也允许 clean 徽章 |
| `--isolation auto \| docker \| wsl \| best-effort` | 执行环境；默认 `auto`（Docker → WSL2 → best-effort） |
| `--sandbox` | `--isolation auto` 的别名（兼容旧脚本） |
| `--fail-on error \| warning \| never` | `check` 的退出码策略 |
| `--include-core` | 把 `@deepseek-ai/*` 自身的插件也算进扫描 |

### 环境变量

| 变量 | 作用 |
|---|---|
| `DSHQ_DSH_COMMAND` | 默认的 `dsh` 可执行文件 |
| `DSHQ_DSH_CACHE` | DSH 安装缓存目录 |
| `DSHQ_NODE_BIN` | 真实模式使用的 Node 可执行文件 |
| `DSHQ_AUTOSTART` | `0` 关闭面板自动拉起控制台 |
| `DSHQ_TEST_REAL` | `1` 时启用真实 DSH 集成测试 |
| `DSHQ_REGISTRY_URL` | registry 地址（默认 `http://127.0.0.1:4323`） |
| `DSHQ_REGISTRY_PUBLISH_TOKEN` | 发布 token |
| `DSHQ_REGISTRY_READ_TOKEN` | 读取 token |
| `DSHQ_REGISTRY_TOKEN` | 兼容旧版，按 admin 处理 |

---

<a id="panel-details"></a>


---

## 沙箱：`dshq sandbox doctor`

真实运行默认按 `--isolation auto` 走三层阶梯；显式指定（如 `--isolation docker`）时不降级，环境不可用会直接报错。`sandbox doctor` 会打印每一层的检测结果：

```bash
dshq sandbox doctor
dshq sandbox doctor --json
```

| 层 | 条件 | 隔离手段 |
| --- | --- | --- |
| 1 | Docker / Podman daemon 可用 | 容器：只读挂载、`--cap-drop ALL`、`--network none`、CPU/内存/PID 限额、非 root |
| 2 | WSL2 + bubblewrap | VM + 命名空间：只读根、独立 PID/NET、默认断网 |
| 2b | WSL2，bwrap 装不上 | 退回 `unshare -Urmpf`（Ubuntu 自带，无需 root） |
| 3 | 都没有 | 退回 best-effort，报告里写一条 `runtime/sandbox` 警告 |

指定后端：

```bash
DSHQ_SANDBOX_BACKEND=wsl    dshq doctor --plugin ./my-plugin --real --sandbox
DSHQ_SANDBOX_BACKEND=docker dshq doctor --plugin ./my-plugin --real --sandbox
```

沙箱内会装一份 Linux 版 DSH（宿主上的 `dsh.cmd` 在容器里不可执行）：

- Docker：装进命名卷 `dshq-sandbox-runtime`（可用 `DSHQ_SANDBOX_VOLUME` 改名）；
- WSL：装进 `~/.dshq/dsh-linux-cache`。

路径处理参考 Dev Containers：**只挂一个 job 目录**，沙箱内所有路径都在它下面，
不再逐个翻译绝对路径。WSL 用 tar 搬运，Docker 用 bind mount / 命名卷。

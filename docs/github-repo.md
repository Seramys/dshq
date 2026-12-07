# GitHub repository setup — dshq

> 这份文档是给仓库创建者用的，不发布到 README。核心原则：**名字承担品牌，简介承担品类和主张。**

---

## 1. 推荐身份

| 字段 | 值 |
|---|---|
| **仓库名** | `dshq` |
| **显示标题** | `dshq — DSH 插件的体检中心` |
| **英文副标题** | `The health-check center for DeepSeek Harness plugins` |
| **建议 owner** | 你的个人账号；以后做组织也可以叫 `dshq` |
| **仓库地址** | `https://github.com/Seramys/dshq` |
| **License** | MIT |
| **默认分支** | `main` |

### 为什么是 `dshq`，不是 `dshq-orca`

- **品牌已经足够**：`dshq` 就是 DSH Quality，4 个字母；logo、包名 `@dshq/*`、README 标题全是它。`-orca` 只是把吉祥物重复了一遍，反而稀释品牌。
- **参考项目的真正规律**：`dsh-desktop` / `dsh-web` 的强项不是后缀，而是**名字短、About 说人话**。`dsh-desktop` 的 About 是「中文品类句 + 一句哲学」；`dsh-web` 是「中文品类句 + 分发方式 | English」。名字负责被记住，简介负责被搜索和理解。
- **`dshq` 有辨识度**：GitHub 搜索 `dshq` 约 15 个结果，没有一个是 DSH 插件质量平台；同名的 `dshq` 仓库是一个无关的 0 star 项目，和 DSH 无关。仓库名只在 owner 下唯一，`Seramys/dshq` 不会和它冲突。
- **`-orca` 的问题**：它不像 `desktop` / `web` 那样说明品类，只是把 logo 里的虎鲸又说了一遍；对第一次看到仓库的人，没有增加信息量。

如果你想更贴近 `dsh-*` 家族，备选是 **`dsh-quality`**（更直白，但会丢掉 `dshq` 品牌；创建前先搜一下，避免和 `dsh-qualityforge` 这类名字混淆）。我的推荐仍是 `dshq`。

---

## 2. About 描述（重点）

GitHub About 上限 350 字符。推荐这一版，**中文品类句 + 一句哲学 + 英文对照**，和 `dsh-desktop` / `dsh-web` 的写法一致：

```text
为 DeepSeek Harness (DSH) 插件打造的质量门禁与认证平台：真实卸载、effect 泄漏、生命周期、HMR、跨版本矩阵、质量分、徽章、CI 门禁与 registry。能启动 ≠ 能卸载。| Quality gates & certification for DeepSeek Harness (DSH) plugins: real unload, effect leaks, lifecycle, HMR, cross-version matrix, score, badge, CI gate and registry. It boots ≠ it unloads cleanly.
```

约 230 字符。它做了四件事：

1. **第一句说清楚品类**：DSH 插件生态的「质量门禁与认证平台」。
2. **第二句给主张**：「能启动 ≠ 能卸载」——有技术钩子、有立场，比「一个插件质量工具」更容易被转发。
3. **英文对照**：GitHub 的英文搜索和英文用户能直接读懂。
4. **不堆功能**：doctor / test / inspect / profile / certify 放在 README 里，About 只负责让人点进来。

中文社区转发用的短版：

```text
给每个 DSH 插件做出厂质检。能启动 ≠ 能卸载：effect 泄漏、生命周期、HMR、跨版本加载/卸载矩阵、报告、徽章与 CI 门槛，一条命令全查完。
```

一句话钩子：

```text
会写 DSH 插件的人很多，敢让插件上生产的人很少。dshq 让后者变多。
```

---

## 3. Topics（20 个，GitHub 上限）

参考 `dsh-desktop` / `dsh-web` 的生态词，再加上 dshq 的差异化能力词：

```text
cordis
cordis-plugin
deepseek
deepseek-harness
dsh
dsh-plugin
dsh-quality
dsh-plugin-quality
plugin-quality
plugin-doctor
effect-leak
compatibility-matrix
static-analysis
quality-gate
ci-cd
github-action
typescript
registry
observability
dshq
```

**逻辑**：`cordis` / `deepseek` / `deepseek-harness` / `dsh` / `dsh-plugin` 是生态入口词（和参考仓库一致）；`dsh-quality` / `dsh-plugin-quality` / `plugin-doctor` / `effect-leak` / `compatibility-matrix` 是差异化能力词；`dshq` 是品牌词。没有 `javascript` / `react` / `vite` 这类会被淹没的大词。

---

## 4. 社交预览

上传这张图作为 GitHub Social preview：

```text
assets/readme/social-preview.png   (1280 × 640)
```

设置路径：仓库 **Settings → Social preview → Upload an image**。

---

## 5. 首次发布

| 字段 | 值 |
|---|---|
| Tag | `v0.1.1` |
| Release title | `dshq v0.1.1 — First Checkup` |
| Release notes | 见下方 |

```markdown
## dshq v0.1.1 — First Checkup

The first public preview of the DSH plugin health-check center.

### Included
- `dshq doctor` — dependency graph, effect leaks, lifecycle, HMR, version matrix
- `dshq test` — YAML scenarios, deterministic replay, assertions, trace
- `dshq inspect` — local React console with graph, timeline, diff, score
- `dshq profile` — time / token / cost aggregation
- `dshq badge` + `report` — schema v1, standalone HTML, SVG badge
- Real DSH runtime via `@dshq/probe` (`--real`)
- Registry with enterprise policy + audit
- DSH Inspector panel (server + client halves)
- Five example plugins: clean / leaky / broken / real / real-leaky

### Known limitations
- npm packages are not published yet; run from source.
- Best-effort isolation, not a security boundary.
- SSO/RBAC and hard isolation are roadmap items.

MIT licensed. Feedback and rule proposals are welcome.
```

---

## 6. 仓库设置清单

### About

- [ ] Description 粘贴上面的中英双语描述
- [ ] Website 暂时留空（等文档站或 demo 上线再填）
- [ ] Topics 粘贴上面 20 个
- [ ] Social preview 上传 `assets/readme/social-preview.png`

### Features

- [x] Issues
- [x] Discussions（Announcements / Ideas / Q&A）
- [ ] Wiki（关掉，文档放 `docs/`）
- [ ] Projects（关掉，路线图放 README）

### Merge

- [x] Allow squash merging（只留这一种）
- [x] Automatically delete head branches
- [ ] Allow merge commits（关）
- [ ] Allow rebase merging（关）
- [ ] Allow auto-merge（关）

### Branch protection（main）

- [x] Require a pull request before merging
- [x] Require status checks to pass（选 `dshq` workflow）
- [x] Require linear history
- [x] Do not allow bypassing the above settings
- [x] Require conversation resolution

### Secrets（npm 自动发布需要）

- [x] `NPM_TOKEN`：npm **Automation** token，拥有 `@dshq/*` 发布权限；
- [x] Release 工作流需要 `id-token: write`（已写在 workflow 里）以获得 provenance。

### Security

- [x] Private vulnerability reporting
- [x] Dependabot alerts
- [x] Dependabot security updates
- [x] Secret scanning（公开仓库默认开启）

### Actions

- [x] Allow GitHub Actions
- [x] Workflow permissions: Read repository contents
- [x] Allow GitHub Actions to create and approve pull requests（关）

---

## 7. 创建与推送

```powershell
# 1. 在 GitHub 网页创建空仓库 dshq（不要勾选 README / .gitignore / license）
# 2. 本地初始化并推送
git init
git add .
git commit -m "feat: dshq v0.1.1 — DSH plugin quality platform"
git branch -M main
git remote add origin https://github.com/Seramys/dshq.git
git push -u origin main
```

推送前把 5 个 README 里的 `Seramys` 替换成你的 GitHub 用户名或组织名：

```powershell
Get-ChildItem README*.md | ForEach-Object {
  (Get-Content $_.FullName -Raw) -replace 'Seramys', 'YOUR_GITHUB_NAME' | Set-Content $_.FullName -NoNewline
}
```

然后：

```powershell
git add README*.md
git commit -m "docs: point README links at the real repository"
git push
```

- [ ] 创建 release `v0.1.1`
- [ ] 把仓库 Pin 到个人主页
- [ ] 在 DSH 社区 / `awesome-dsh-plugins` 类列表里提 PR
- [ ] 发第一条 Discussion（介绍 + 征集规则）

---

## 8. 为什么这个名字和简介有传播力

1. **名字短而可记**：`dshq` 四个字母，和 logo、包名、README 标题一致；没有多余的 `-orca`。
2. **简介有立场**：「每个插件，都该先体检，再上生产」不是功能描述，是一句可以单独转发的话。
3. **中英双语**：中文负责社区传播，英文负责 GitHub 搜索和海外用户；和 `dsh-desktop` / `dsh-web` 的 About 写法一致。
4. **话题精准**：`cordis` / `deepseek-harness` / `dsh-plugin` 是生态入口，`effect-leak` / `compatibility-matrix` 是差异化能力，不是泛标签。
5. **README 有证据**：截图、真实 CLI 输出、report schema、规则表、评分公式，都是可验证的东西，而不是形容词。

### 发布文案（可直接用）

**中文（X / 朋友圈 / 即刻）**

> 为 DSH 插件生态打造的插件质量与治理平台。
>
> 每个插件，都该先体检，再上生产。
>
> dshq：一条命令查依赖图、effect 泄漏、生命周期、HMR、DSH 版本矩阵，产出报告、README 徽章和 CI 门槛。
>
> 会写插件的人很多，敢让插件上生产的人很少。dshq 让后者变多。
>
> github.com/Seramys/dshq

**English（X / HN / Reddit）**

> dshq — plugin quality & governance for the DeepSeek Harness ecosystem.
>
> Every plugin gets a checkup before production.
>
> One command runs the dependency graph, effect-leak and lifecycle checks, HMR smoke tests, and the DSH version matrix — then outputs a report, a README badge, and a CI exit code.
>
> The external runner is the judge. The plugin is the dashboard. @dshq/core is the law.
>
> github.com/Seramys/dshq

---

## 9. README 文件对照

| 文件 | 语言 | 说明 |
|---|---|---|
| `README.md` | 中文 | GitHub 默认展示 |
| `README.en.md` | English | 完整英文版 |
| `README.ja.md` | 日本語 | 完整日文版 |
| `README.ko.md` | 한국어 | 完整韩文版 |
| `README.es.md` | Español | 完整西班牙文版 |

所有版本共享同一组 `assets/readme/` 图片，不需要为每种语言单独做图。

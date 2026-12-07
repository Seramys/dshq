# 发布与上架：让用户直接在「添加插件」里安装

> 目标：用户在 DSH 桌面版 **插件 → 添加插件** 里输入 `@dshq/dsh-plugin`，安装、重启、打开 **设置 → DSHQ** 就能用；插件市场负责发现和一键安装。

---

## 0. 两条路径先分清

| 路径 | 用户怎么装 | 我们做什么 |
|---|---|---|
| **npm（主路径）** | 添加插件 → 输入 `@dshq/dsh-plugin` → 安装 | 把 5 个包按依赖顺序发布到 npm |
| **插件市场（发现）** | 插件市场 → 搜索 DSHQ → 安装 | 发布 npm 后，向 dsh-market / 官方插件索引提交收录 |
| GitHub 仓库（可选） | 添加插件 → 输入 GitHub 地址 | 当前 monorepo 根不是插件包，暂不推荐；见第 5 节 |

插件市场的「安装」按钮本质上也是安装 `<npm>@<version>`，所以 **npm 发布是前置条件**。

---

## 1. 发布前检查

- [ ] 在 [npmjs.com](https://www.npmjs.com) 创建或加入 **`@dshq`** organization（或把 5 个包的 scope 改成你自己的 npm 用户名）。
- [ ] 在 GitHub 仓库 **Settings → Secrets and variables → Actions** 添加 `NPM_TOKEN`（npm Automation token，拥有 `@dshq/*` 发布权限）。
- [ ] 仓库地址已经写进 5 个包的 `repository`，npm 发布时会带 **provenance**，自动绑定 GitHub 仓库与 commit。
- [ ] `npm run build`（会构建 core → web → cli → registry → dsh-plugin，并把 `web/dist` 复制进 `packages/cli/dist/web`）。
- [ ] `npm test`：当前 **74 通过、1 跳过**。
- [ ] `npm run typecheck` 通过。
- [ ] `npm pack --dry-run -w @dshq/cli` 能看到 `dist/web/index.html`。
- [ ] `npm pack --dry-run -w @dshq/dsh-plugin` 能看到 `dist/index.js`、`dist/client.js`、`icon.svg`。

> `@dshq/dsh-plugin` 的 `dsh` 元数据已经带 `engines.dsh`、`client` 和 `icon`；CLI 的 `findWebDist` 会优先找发布包里的 `dist/web`。

---

## 2. 发布 npm（由 GitHub 自动发布）

**不要在本机 `npm publish`。** 仓库里的 `.github/workflows/release.yml` 会在打 tag 时自动发布：

```bash
# 1. 升版本（会同步 5 个包和内部依赖）
node scripts/release.mjs --bump patch   # 或 minor / major

# 2. 提交并打 tag
git add -A
git commit -m "release: v0.1.1"
git tag v0.1.1
git push origin main --tags
```

打 tag 后，Release 工作流会：

1. `npm ci` → build → test；
2. 校验 tag 与 `package.json` 版本一致；
3. 按 **probe → core → cli → registry → dsh-plugin** 顺序执行
   `npm publish --provenance --access public`；
4. 自动跳过 `private` 的 `@dshq/web`。

也可以手动触发（默认只 dry-run）：

> Actions → Release → Run workflow

### 本机手动发布（备用）

```bash
npm login --registry=https://registry.npmjs.org
npm run build
npm test
node scripts/release.mjs --publish
```

脚本会按依赖顺序发布，并跳过私有包。注意本机 npm 可能配置了国内镜像；
`publishConfig.registry` 已固定为 `https://registry.npmjs.org/`，不会发到镜像。

验证：

```bash
npm view @dshq/dsh-plugin version
npm view @dshq/cli version
```

### 想先小范围试？

npm 的同一个版本号不能重复发布。稳妥做法是先发预发布版：

- 把所有包的版本改成 `0.1.0-rc.1`，包间依赖也改成 `0.1.0-rc.1`；
- 用 `--tag next` 发布；
- 在干净的 DSH profile 里装 `@dshq/dsh-plugin@0.1.0-rc.1` 验证；
- 通过后再统一改成 `0.1.1`，用 `latest` 发布。

如果直接发 `0.1.1`，发现小问题就发 `0.1.1`，不要依赖撤销。

---

## 3. 在 DSH 里验证安装

### 桌面版（用户主路径）

1. 打开 **插件 → 添加插件**；
2. 输入 `@dshq/dsh-plugin`，点安装；
3. 重启 DeepSeek Harness；
4. 打开 **设置 → DSHQ**，点「运行体检」。

### CLI / Web profile

```bash
dsh plugin --profile desktop add @dshq/dsh-plugin
dsh plugin --profile web add @dshq/dsh-plugin
```

### 验证清单

- [ ] 设置里出现 DSHQ section；
- [ ] 面板自动拉起 `127.0.0.1:4322`；
- [ ] 概览、插件详情、版本矩阵、企业策略能打开；
- [ ] 「运行体检」能出分、出图、出 findings；
- [ ] 在没有 monorepo 的干净 profile 里同样可用（不要用本地路径兜底）。

> 如果面板空白，先看 `dshq inspect` 是否找到了 `dist/web`；`@dshq/cli` 的 tarball 必须包含 `dist/web`。

---

## 4. 插件市场收录

官方市场的「申请收录插件」入口在插件市场页右上角（截图里的位置）；dsh-market 的社区插件索引是它的数据源。

### 方式 A：点市场里的「申请收录插件」

按表单填写：插件名、npm 包名、GitHub 仓库、分类、描述、截图。市场审核后会出现在 Discover。

### 方式 B：向社区索引提 PR

仓库：<https://github.com/zhu1090093659/dsh-community-plugins>

在 `community.json` 增加一条（字段按仓库 README 的要求）：

```json
{
  "id": "dshq",
  "name": "DSHQ 插件体检中心",
  "nameEn": "DSHQ",
  "author": "your-github-name",
  "description": "DSH 插件的体检中心：依赖图、effect 泄漏、生命周期、HMR、版本矩阵、报告与徽章。",
  "descriptionEn": "Health-check center for DSH plugins: dependency graph, effect leaks, lifecycle, HMR, version matrix, reports and badges.",
  "repo": "https://github.com/Seramys/dshq",
  "npm": "@dshq/dsh-plugin",
  "version": "0.1.1",
  "category": "tools",
  "subcategory": "qa"
}
```

- `id` / `name` / `nameEn` / `author` / `repo` 必填；
- `npm` + `version` 是官方市场一键安装用的，`version` 必须是已发布的精确 SemVer；
- `category` 用 `tools`，`subcategory` 用 `qa`（质量/测试），与 `community.json` 的枚举一致；
- 提交 PR 后由维护者 review；合并后市场索引会更新（维护者会跑 `scripts/market-build` 并提交生成物）。

### 补充曝光

- 向 [awesome-dsh-plugins-2026](https://github.com/Herdeny/awesome-dsh-plugins-2026) 提 PR（按它的 CONTRIBUTING 格式）；
- 在 DSH 社区、X、即刻发一条「给 DSH 插件做一次全身体检」的帖子，附 README 的控制台截图。

---

## 5. GitHub 仓库安装（可选，不是主路径）

「添加插件」也接受 GitHub 地址，但它期望仓库根目录就是一个带 `dsh` 元数据的插件包，或者有标准 `dsh.bundle` 装配清单。

当前 `github.com/Seramys/dshq` 是 monorepo，根 `package.json` 是 `private: true`，**不能**直接把仓库根当成插件安装。两条路：

1. **推荐**：只走 npm，用户输入 `@dshq/dsh-plugin`；
2. 想要 GitHub 安装：新建一个 `dshq-plugin` 仓库，根目录放构建后的 `package.json` + `dist` + `icon.svg` + `dsh` 字段；或在 monorepo 根加标准 `dsh.bundle` 清单（参考 dsh-web 仓库的根 `dsh.bundle`）。

---

## 6. 上线顺序

1. npm 发布 `0.1.1`（或先 `0.1.0-rc.1` 验证）；
2. 干净 DSH profile 用「添加插件」装一遍；
3. 建 GitHub release / tag `v0.1.1`，上传社交预览，确认 topics；
4. 提交插件市场收录（申请表单或 community.json PR）；
5. 提交 awesome-dsh-plugins-2026；
6. 发社区帖；
7. 上线后盯 issue，小问题发 `0.1.1`。

---

## 7. 当前状态

- 构建：通过。
- 测试：74 通过、1 跳过。
- CLI tarball 已包含 `dist/web`。
- 插件 tarball 已包含 `dist` + `icon.svg`。
- 插件 `dsh` 元数据已带 `engines.dsh`、`client`、`icon`。
- 待办：npm `@dshq` org / 登录；替换 `Seramys`；市场收录。


---

## 附：版本矩阵要不要从控制台点一下就跑 GitHub？

**不建议。** GitHub runner 只能访问仓库里的代码；控制台里的插件是用户本机 `~/.dsh/profiles/...` 下的目录，GitHub 看不到，也不应该上传。

正确分工：

| 场景 | 用哪个 |
| --- | --- |
| 用户本机插件、马上要看结果 | 控制台「版本矩阵」→ 本机真实运行 |
| 仓库里的示例插件 / PR 回归 | GitHub Actions（CI 里的 matrix smoke，或手动 DSH matrix） |
| 大量版本、并行 | GitHub DSH matrix 工作流 |

CI 现在每次 push 都会跑一个 **mock 矩阵 smoke**，保证矩阵代码路径不被改坏；
需要真实安装多个 DSH 版本时，再手动触发 `DSH matrix`。

---

## 组合包必须有 dsh.bundle

DSH 的安装逻辑只看 `package.json` 的 `dsh.bundle`：

```json
{
  "files": ["dist", "cordis.patch.yml", "icon.svg"],
  "dsh": {
    "bundle": { "patch": "./cordis.patch.yml" }
  }
}
```

- 有 `dsh.bundle`：`dsh plugin add` 会把它写进 profile 的 `dsh.profile.bundles`，并应用 patch 层；
- 没有：只当普通依赖安装，打印警告，**不激活任何层**——用户会“安装成功但面板不出现”。

`cordis.patch.yml` 本身也要在 `files` 里，否则发布包不带它。

`scripts/release.mjs` 会在发布前检查这两点，缺了直接失败。

## 已发布（2026-12-08）

| 包 | 版本 | npm |
| --- | --- | --- |
| `@dshq/probe` | 0.1.1 | ✅ |
| `@dshq/core` | 0.1.1 | ✅ |
| `@dshq/cli` | 0.1.1 | ✅ |
| `@dshq/registry` | 0.1.1 | ✅ |
| `@dshq/dsh-plugin` | 0.1.1 | ✅ 自带 `dsh.bundle` |

用户在 DSH 里安装 `@dshq/dsh-plugin` 即可；其余 4 个包作为依赖自动装上。
已验证：干净目录 `npm i @dshq/dsh-plugin@0.1.1` 成功，`dshq --version` 输出 `0.1.1`，
`dshq doctor` 对示例插件给出 100 / clean。

> npm 上会同时看到 `0.0.0-stage` 占位版本，这是 npm 的 staged publishing 留下的，
> 不影响安装：`latest` 已经指向 `0.1.1`。
> 更早的 0.1.0 构建缺少 `dsh.bundle`，已在 npm 上弃用；请使用 0.1.1 或更高版本。

## 常见失败：npm 403 / 2FA

Release 工作流如果报：

```
npm error code E403
npm error 403 Forbidden - PUT https://registry.npmjs.org/@dshq%2fprobe
npm error 403 Two-factor authentication or granular access token with bypass 2fa enabled is required
```

说明 npm 账号开了 2FA，而 `NPM_TOKEN` 是**普通 token**。解决：

1. npm → **Access Tokens** → **Generate New Token** → 选 **Granular Access Token**；
2. 勾选 **Bypass two-factor authentication**（这是 CI 必需的）；
3. Permissions 选 **Read and write**，Packages 选 **All packages**（或至少 `@dshq/*`）；
4. 复制新 token，更新 GitHub 的 `NPM_TOKEN` secret；
5. 重新触发 Release（Actions → Release → Run workflow，或重新推 tag）。

Automation token（Classic）也可以，但 Granular + bypass 2FA 更可控。

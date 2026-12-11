# dshq v2.0.1

npm 上每个包的详情页，现在都是仓库里那份完整 README。

2.0.0 发布后 npm 上看到的是旧文案：`@dshq/dsh-plugin` 只有半页文字，没有截图；`@dshq/cli`、`@dshq/core`、`@dshq/registry`、`@dshq/probe` 更直接——详情页显示 `ERROR: No README data found!`。插件市场和应用内市场卡片读的是 npm 元数据，别人点进来看到的是一片空白。

这一版把 README 补齐了，做法和你其他插件一致：**仓库里的 README 直接当 npm 详情页用。**

## 插件包：根 README 原样同步

`@dshq/dsh-plugin` 的 README 由根 README 生成，不是另写一份：

```bash
npm run readme:plugin
```

脚本 `scripts/sync-plugin-readme.mjs` 只做两件事，其余内容一字不改：

- 图片改成绝对地址，走 jsDelivr（`cdn.jsdelivr.net/gh/Seramys/dshq@main/...`），npm 详情页能直接加载，国内也稳；
- 相对链接（`docs/cli.md`、`LICENSE`、其他语言 README）改成 GitHub 绝对地址。

于是 npm 页面上就是完整的那份：hero 大图、控制台巡览、插件详情、五个视图、CLI 输出、架构图、评分模型、徽章示例、路线图，和 GitHub 上看到的一样。

发布前会校验：根 README 改了但没同步，`node scripts/release.mjs` 直接失败，不会拿旧文案发版。

## 其余四个包：各自的说明页

`@dshq/cli`、`@dshq/core`、`@dshq/registry`、`@dshq/probe` 之前打包里根本没有 README。现在每个都有自己的：

- **`@dshq/cli`**：安装方式、最常用的一组命令（doctor / real / matrix / compose / report / badge / inspect）、指向完整文档的链接；
- **`@dshq/core`**：这是分析内核，说明它包含什么、一般不用直接装；
- **`@dshq/registry`**：怎么跑起来、发布报告、嵌徽章、企业策略；
- **`@dshq/probe`**：探针做什么、什么时候会被用到。

四个包都带同一张 hero 图，风格和主包一致。

## 升级

```bash
npm i -g @dshq/cli@latest
# DSH 面板：插件 → 添加插件，输入 @dshq/dsh-plugin
```

2.0.0 → 2.0.1 只有文档变化，代码、报告格式（`schemaVersion: 1`）和 CLI 行为都没动。

## 验证

- `npm run build`、`npm run typecheck`、`npm test`（212 通过 / 3 跳过）全部通过。
- `npm pack --dry-run` 确认 5 个包的 tarball 都带上了 README。
- README 里的图片地址逐个请求，均返回 200。

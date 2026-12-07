# 发布到 npm

> 维护者发布 npm 包与 GitHub Release 的步骤。
>
> 返回 [README](../README.md)。

## 发布到 npm

```powershell
node scripts/release.mjs              # 校验构建产物、元数据、npm pack 内容与体积
node scripts/release.mjs --bump patch # 可选：统一升版本并同步内部依赖
node scripts/release.mjs --publish    # 先 npm login，再真正发布
```

- 6 个包都会做 `npm pack --dry-run`：检查入口文件、包体积、`files`/`license`/`engines`/`publishConfig`；
- 任一项不通过会列出原因并以非零退出；
- 没有 `--publish` 时只做 dry-run，不会发布。

---


# dshq 品牌资产

**唯一主标：`dshq-qmark.png`（Q 环 + 鲸鱼，512×512，透明底）。**

- 一律使用 PNG。仓库里没有 SVG 主标，也不要再引入 SVG 图标——SVG 的渲染形状和这份 PNG 不一致，会造成市场图标显示错误。
- 所有尺寸都由 `dshq-qmark.png` 等比缩放得到，`png/qmark-*.png` 不要手改。

## 文件

| 文件 | 用途 |
|---|---|
| `dshq-qmark.png` | **主标母版（512px）**——所有图标都从它缩放 |
| `png/qmark-512.png` … `png/qmark-24.png` | 16–512px 导出 |
| `favicon.ico` | 16 / 32 / 48 多尺寸图标 |

## 接入位置

- **DSH 插件图标**：`packages/dsh-plugin/icon.png`（`package.json` 的 `icon` 指向它，市场按它渲染）
- **侧栏图标**：`packages/dsh-plugin/src/qmark-data.ts`，由 `node scripts/gen-qmark-data.mjs` 从 `png/qmark-96.png` 生成
- **Web 控制台**：`packages/web/public/brand/qmark-*.png`，`index.html` 的 favicon / apple-touch-icon，`TitleBar.tsx` 的 96px 图标
- **README / 社交预览**：`assets/readme/hero.png`、`assets/readme/social-preview.png`、`assets/readme/dshq-mark.png`

## 规则

- 安全留白：四周 ≥ 标识高度的 25%。
- 最小尺寸：主标 ≥ 24px。
- 不要旋转、拉伸、改色、加投影或描边。
- 改主标时：只替换 `dshq-qmark.png`，然后重新生成所有尺寸、`icon.png`、`qmark-data.ts` 和 Web 副本。

# dshq 品牌资产

dshq 是 DSH 插件的体检中心。主标「鲸鱼医生」沿用 DSH 的鲸鱼血统：心跳曲线从喷气孔升起、结尾收成上扬的勾，表示「诊断 → 通过」。视觉语言为扁平线稿：深藏青圆角描边、柔和紫/薄荷填充、四角星点缀。

## 文件

| 文件 | 用途 |
|---|---|
| `dshq-mark.svg` | 主标，彩色 / 浅色底 |
| `dshq-mark-small.svg` | 16–24px 简化稿（去星光与细节） |
| `dshq-mark-mono.svg` | 单色版（单色印刷 / 印章） |
| `dshq-mark-reversed.svg` | 深色底反白版 |
| `dshq-mark-small-reversed.svg` | 16–24px 反白简化稿 |
| `dshq-icon-q.svg` | q 图标：favicon / CLI / badge |
| `dshq-icon-window.svg` | 体检窗口：报告、文档辅助图形 |
| `dshq-logo-horizontal.svg` | 横向组合（主标 + 字标） |
| `dshq-logo-horizontal-dark.svg` | 深色底横向组合 |
| `dshq-logo-stacked.svg` | 纵向组合 |
| `png/` | 16–992px 导出（透明底） |
| `favicon.ico` | 16 / 32 / 48 多尺寸图标 |
| `brand-guide.html` | 品牌规范（浏览器打开） |

## 使用规则

- **安全留白**：四周 ≥ 标识高度的 25%，留白内不放文字、边框或其它图形。
- **最小尺寸**：主标 ≥ 32px；16–24px 用简化稿；q 图标 ≥ 16px；横向组合 ≥ 160px 宽。
- **颜色**：主色 `#635BFF → #8B7BFF`，描边 `#232B40`，薄荷 `#3ECFBE`，天空蓝 `#5B8BF0`。
- **不要**：旋转、拉伸、替换品牌色、给标识加投影或描边、在杂乱照片上直接叠加（深色场景用反白版）。

## 产品内接入

Web 控制台已接入：

- `packages/web/index.html`：`favicon.svg` + `favicon.ico` + `apple-touch-icon`。
- `packages/web/src/components/TitleBar.tsx`：标题栏使用 24px 简化稿，深色主题自动切反白版。
- 资产副本位于 `packages/web/public/brand/`。

## 重新生成

- 字标由 Inter 800（SIL Open Font License）转曲：`python -I brand/tools/make-wordmark.py <Inter-800.woff> brand/tools/wordmark.json`。
- 组合标：`python -I brand/tools/build-lockups.py`。
- PNG：安装 `@resvg/resvg-js` 后 `NODE_PATH=<node_modules> node brand/tools/render-png.mjs`。
- ICO：用 Pillow 从 `png/icon-q-512.png` 导出 16 / 32 / 48。

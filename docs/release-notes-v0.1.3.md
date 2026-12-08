# dshq v0.1.3

统一图标，清掉弃稿。

插件图标之前是 SVG，和 `dshq-qmark.png` 不是同一版形状，市场里缩小后看着像放大镜。现在改成 PNG，由 `brand/dshq/dshq-qmark.png` 等比生成。

- `packages/dsh-plugin/icon.png` 取代 `icon.svg`，`package.json` 的 `icon` 指向它
- 侧栏图标由 `node scripts/gen-qmark-data.mjs` 从 `png/qmark-96.png` 生成
- `brand/` 下所有弃稿（细环、单鲸鱼、窗口、q 气球等）和对应的 SVG 生成脚本都删了

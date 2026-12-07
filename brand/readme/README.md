# dshq README visuals

`assets/readme/` 里的 PNG 都由这个目录下的 HTML 渲染而来。改文案或配色后重新跑一遍即可，不需要设计软件。

## 文件对照

| 源文件 | 输出 | 尺寸（2x） | 用途 |
|---|---|---|---|
| `hero.html` | `assets/readme/hero.png` | 3200 × 1120 | README 顶部横幅 |
| `terminal.html` | `assets/readme/terminal.png` | 2800 × 1720 | 真实 CLI 输出卡片 |
| `architecture.html` | `assets/readme/architecture.png` | 3200 × 1800 | 三层架构图 |
| `quality-model.html` | `assets/readme/quality-model.png` | 3200 × 1520 | 权重 / 徽章 / 扣分规则 |
| `console-tour.html` | `assets/readme/console-tour.png` | 3200 × 2600 | 四页控制台巡览 |
| `social.html` | `assets/readme/social-preview.png` | 2560 × 1280 | GitHub Social preview |

`console-tour.html` 引用 `assets/readme/console-*.png`，这些是 `scripts/capture-readme.mjs` 从真实控制台截的图。先跑：

```bash
npm run dev:web          # 4321
node scripts/capture-readme.mjs
```

再渲染 tour。

## 渲染

需要 Google Chrome。PowerShell：

```powershell
$chrome = "C:/Program Files/Google/Chrome/Application/chrome.exe"

& $chrome --headless=new --disable-gpu --hide-scrollbars `
  --window-size=1600,560 --force-device-scale-factor=2 `
  --virtual-time-budget=2500 `
  --screenshot="D:/dshq/assets/readme/hero.png" `
  "file:///D:/dshq/brand/readme/hero.html"
```

其他文件只需替换 `--window-size`、输出路径和 HTML 路径：

| 文件 | window-size |
|---|---|
| `hero.html` | `1600,560` |
| `terminal.html` | `1400,860` |
| `architecture.html` | `1600,900` |
| `quality-model.html` | `1600,760` |
| `console-tour.html` | `1600,1300` |
| `social.html` | `1280,640` |

## 设计 token

来自 `brand/dshq/tokens.json`：

| Token | 值 | 用途 |
|---|---|---|
| 品牌紫 | `#635BFF` | 主色、正确性 |
| 浅紫 | `#8B7BFF` | 渐变、装饰 |
| 薄荷 | `#3ECFBE` | 性能、通过 |
| 天空蓝 | `#5B8BF0` | 兼容性 |
| 珊瑚 | `#F27D6B` | 安全 |
| 墨色 | `#17181C` | 正文、终端底 |
| 画布 | `#FBFBFE` | 图表底色 |
| 描边 | `#E9E7F8` | 卡片边框 |

字体：`Segoe UI` / `Microsoft YaHei` / `PingFang SC`；代码用 `Consolas` / `Cascadia Mono`。

状态色只用于状态，不拿去当分类色：clean `#12B76A`，warning `#B45408`，broken `#C9291D`。

## 原则

- 一张图只讲一件事：hero 讲定位，architecture 讲分层，quality-model 讲算法，tour 讲产品。
- 所有数字都来自 `examples/` 的真实输出或 demo report；不要手写一个不存在的分数。
- 图表里的文字保持可读：正文 ≥ 12px（2x 导出后 24px），直接标注，不依赖颜色区分。
- 深色终端卡片只用于「真实输出」，不要把所有页面都做成深色。

/**
 * 把根 README 同步成 npm 包 @dshq/dsh-plugin 的 README。
 *
 *   node scripts/sync-plugin-readme.mjs          # 写文件
 *   node scripts/sync-plugin-readme.mjs --check  # 只校验是否已同步（CI 用）
 *
 * 内容原样照搬，只做两件事：图片与链接改成绝对地址。
 * npm 详情页不解析相对路径，`assets/readme/hero.png` 会变成裂图，
 * `docs/cli.md` 会指向一个不存在的文件。
 */
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const source = path.join(root, 'README.md')
const target = path.join(root, 'packages', 'dsh-plugin', 'README.md')
const REPO = 'https://github.com/Seramys/dshq'
// 图片走 jsDelivr：它按 commit/branch 直接从仓库取文件，国内访问比 raw.githubusercontent 稳得多。
// npm 详情页会按 README 里的绝对地址加载图片，相对路径在那边解析不了。
const RAW = 'https://cdn.jsdelivr.net/gh/Seramys/dshq@main'
const BLOB = `${REPO}/blob/main`

function rewrite(markdown) {
  let out = markdown

  // <img src="assets/..."> → raw 绝对地址
  out = out.replace(/(src=")(?!https?:|data:)([^"]+)"/g, (_, prefix, href) => `${prefix}${RAW}/${href}"`)

  // 站内锚点](#xxx) → GitHub README 的锚点
  out = out.replace(/\]\(#([^)]+)\)/g, (_, anchor) => `](${REPO}#${anchor})`)

  // 相对文件链接 → GitHub blob 绝对地址
  out = out.replace(/\]\((?!https?:|#|mailto:)([^)]+)\)/g, (_, href) => `](${BLOB}/${href})`)

  // <a href="docs/..."> → 绝对地址
  out = out.replace(/(href=")(?!https?:|#|mailto:)([^"]+)"/g, (_, prefix, href) => `${prefix}${BLOB}/${href}"`)

  return out
}

const banner = `<!-- 由 scripts/sync-plugin-readme.mjs 从仓库根 README.md 生成，请改根 README，不要直接改这个文件。 -->\n\n`
const generated = banner + rewrite(readFileSync(source, 'utf8'))

if (process.argv.includes('--check')) {
  // Windows 检出时 git 会把 LF 换成 CRLF，比较前统一换行符，
  // 否则同一次提交在 Windows 上永远报「不同步」。
  const normalize = (text) => text.replace(/\r\n/g, '\n')
  const current = normalize(readFileSync(target, 'utf8'))
  if (current !== normalize(generated)) {
    console.error('packages/dsh-plugin/README.md 与根 README 不同步，运行：node scripts/sync-plugin-readme.mjs')
    process.exit(1)
  }
  console.log('packages/dsh-plugin/README.md 已与根 README 同步')
  process.exit(0)
}

writeFileSync(target, generated)
console.log(`已写入 packages/dsh-plugin/README.md（${generated.length} 字节）`)

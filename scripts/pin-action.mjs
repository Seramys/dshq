/**
 * 把 action.yml 里钉住的 @dshq/cli 版本和 tarball 摘要改成刚发布的那个版本。
 *
 *   node scripts/pin-action.mjs            # 用根 package.json 的版本
 *   node scripts/pin-action.mjs 0.2.0      # 指定版本
 *
 * release 工作流在发布成功后调用它，提交一次；这样
 * `uses: Seramys/dshq@<sha>` 同时钉住了 action 和它运行时下载的 CLI。
 */
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const actionFile = path.join(root, 'action.yml')
const version = process.argv[2] ?? JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version

const tarballUrl = execFileSync(
  'npm',
  ['view', `@dshq/cli@${version}`, 'dist.tarball', '--registry=https://registry.npmjs.org/'],
  { encoding: 'utf8', shell: process.platform === 'win32' },
).trim()
if (!tarballUrl) {
  console.error(`找不到 @dshq/cli@${version} 的 tarball；确认已发布`)
  process.exit(1)
}

const response = await fetch(tarballUrl)
if (!response.ok) {
  console.error(`下载 ${tarballUrl} 失败：HTTP ${response.status}`)
  process.exit(1)
}
const digest = createHash('sha512').update(Buffer.from(await response.arrayBuffer())).digest('hex')

const source = readFileSync(actionFile, 'utf8')
const next = source
  .replace(/^(\s*DSHQ_CLI_VERSION:\s*).*$/m, `$1${version}`)
  .replace(/^(\s*DSHQ_CLI_SHA512:\s*).*$/m, `$1${digest}`)

if (next === source) {
  console.error('action.yml 里没有找到 DSHQ_CLI_VERSION / DSHQ_CLI_SHA512 两行')
  process.exit(1)
}
writeFileSync(actionFile, next, 'utf8')
console.log(`action.yml → @dshq/cli@${version} sha512=${digest.slice(0, 16)}…`)

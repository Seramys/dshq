import { access, cp, mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const web = path.join(root, 'packages', 'web', 'dist')
const target = path.join(root, 'packages', 'cli', 'dist', 'web')

try {
  await access(path.join(web, 'index.html'))
} catch {
  console.warn('[copy-web-dist] packages/web/dist 还没构建，跳过（CLI 仍可用，只是控制台没有前端资源）')
  process.exit(0)
}

await rm(target, { recursive: true, force: true })
await mkdir(target, { recursive: true })
await cp(web, target, { recursive: true })
console.log(`[copy-web-dist] ${target}`)

/**
 * npm 发布准备。
 *
 *   node scripts/release.mjs                 # 校验：构建产物、package.json 元数据、npm pack 内容
 *   node scripts/release.mjs --bump patch    # 同时把 6 个包升到下一个 patch 版本
 *   node scripts/release.mjs --publish       # 校验通过后执行 npm publish（需要已登录）
 *
 * 不登录 npm 时只做 dry-run，不会真的发布。
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
// 发布顺序 = 依赖顺序：probe → core → cli/registry → dsh-plugin。
// web 是 private（只作为 CLI 的内置控制台），不发布。
const PACKAGES = [
  'packages/probe',
  'packages/core',
  'packages/cli',
  'packages/registry',
  'packages/dsh-plugin',
  'packages/web',
]

const args = process.argv.slice(2)
const bumpIndex = args.indexOf('--bump')
const bump = bumpIndex >= 0 ? args[bumpIndex + 1] : undefined
const publish = args.includes('--publish')

const REQUIRED_FIELDS = ['description', 'license', 'engines']
const problems = []

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'))
}

function writeJson(file, value) {
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
}

function nextVersion(version, kind) {
  const [major, minor, patch] = version.split('.').map(Number)
  if (kind === 'major') return `${major + 1}.0.0`
  if (kind === 'minor') return `${major}.${minor + 1}.0`
  return `${major}.${minor}.${patch + 1}`
}

// 可选：统一升版本，并同步内部依赖。
let targetVersion
if (bump) {
  if (!['patch', 'minor', 'major'].includes(bump)) {
    console.error('--bump 只支持 patch / minor / major')
    process.exit(2)
  }
  const rootPkg = readJson(path.join(root, 'package.json'))
  targetVersion = nextVersion(rootPkg.version, bump)
  rootPkg.version = targetVersion
  writeJson(path.join(root, 'package.json'), rootPkg)
  for (const dir of PACKAGES) {
    const file = path.join(root, dir, 'package.json')
    const pkg = readJson(file)
    pkg.version = targetVersion
    for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
      if (!pkg[field]) continue
      for (const name of Object.keys(pkg[field])) {
        if (name.startsWith('@dshq/')) pkg[field][name] = targetVersion
      }
    }
    writeJson(file, pkg)
  }
  console.log(`版本已升到 ${targetVersion}`)
}

for (const dir of PACKAGES) {
  const file = path.join(root, dir, 'package.json')
  const pkg = readJson(file)
  const label = pkg.name ?? dir

  for (const field of REQUIRED_FIELDS) {
    if (!pkg[field]) problems.push(`${label}: 缺少 ${field}`)
  }
  if (!pkg.files?.length) problems.push(`${label}: 缺少 files（会发布整个目录）`)
  if (pkg.name?.startsWith('@') && pkg.publishConfig?.access !== 'public') {
    problems.push(`${label}: scoped 包需要 publishConfig.access = "public"`)
  }
  if (dir !== 'packages/probe' && dir !== 'packages/web' && !existsSync(path.join(root, dir, 'dist'))) {
    problems.push(`${label}: 缺少 dist/，先运行 npm run build`)
  }
  if (dir === 'packages/probe' && !existsSync(path.join(root, dir, 'index.js'))) {
    problems.push(`${label}: 缺少 index.js`)
  }

  // DSH 只把声明了 dsh.bundle 的包当作组合包（会激活 patch 层）；
  // 没有这个字段，dsh plugin add 会把它当普通依赖，用户装了也不会出现面板。
  if (dir === 'packages/dsh-plugin') {
    const bundle = pkg.dsh?.bundle?.patch
    if (!bundle) {
      problems.push(`${label}: 缺少 dsh.bundle.patch —— DSH 会把它当普通依赖安装，面板不会激活`)
    } else {
      const patchFile = path.join(root, dir, bundle)
      if (!existsSync(patchFile)) {
        problems.push(`${label}: dsh.bundle.patch 指向的 ${bundle} 不存在`)
      }
      if (!pkg.files?.includes(bundle.replace(/^\.\//, ''))) {
        problems.push(`${label}: files 里缺少 ${bundle}，发布包里不会包含 patch 文件`)
      }
    }
  }
}

// 用 npm pack --dry-run 验证真实发布内容与体积。
for (const dir of PACKAGES) {
  const cwd = path.join(root, dir)
  const pkg = readJson(path.join(cwd, 'package.json'))
  try {
    const output = execFileSync('npm', ['pack', '--dry-run', '--json'], {
      cwd,
      encoding: 'utf8',
      shell: process.platform === 'win32',
    })
    const parsed = JSON.parse(output)
    const file = parsed[0]
    const sizeKb = Math.round(file.size / 1024)
    const files = file.files?.length ?? 0
    console.log(`${pkg.name}@${pkg.version} → ${files} 个文件, ${sizeKb} KB`)
    const hasEntry =
      file.files?.some((item) =>
        pkg.name === '@dshq/probe' ? item.path === 'index.js' : item.path.startsWith('dist/'),
      ) ?? false
    if (!hasEntry) problems.push(`${pkg.name}: 打包内容缺少入口文件`)
    if (sizeKb > 8192) problems.push(`${pkg.name}: 包体积 ${sizeKb} KB 超过 8 MB`)
  } catch (error) {
    problems.push(`${pkg.name}: npm pack 失败：${error instanceof Error ? error.message : error}`)
  }
}

// 额外：npm 详情页读的是包里的 README.md，它由根 README 同步而来。
// 没同步就用旧文案发版，用户看到的还是上一版的能力介绍。
try {
  execFileSync('node', [path.join(root, 'scripts', 'sync-plugin-readme.mjs'), '--check'], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
} catch {
  problems.push('packages/dsh-plugin/README.md 与根 README 不同步：先运行 npm run readme:plugin')
}

// 额外：确认 dsh.bundle 指向的 patch 文件真的进了 tarball（防止 files 漏项）。
{
  const dir = path.join(root, 'packages/dsh-plugin')
  const pkg = readJson(path.join(dir, 'package.json'))
  const patch = pkg.dsh?.bundle?.patch
  if (patch) {
    try {
      const output = execFileSync('npm', ['pack', '--dry-run', '--json'], {
        cwd: dir,
        encoding: 'utf8',
        shell: process.platform === 'win32',
      })
      const files = (JSON.parse(output)[0]?.files ?? []).map((item) => item.path)
      const relative = patch.replace(/^\.\//, '')
      if (!files.includes(relative)) {
        problems.push(`${pkg.name}: tarball 里没有 ${relative}，DSH 装上也激活不了面板`)
      }
    } catch (error) {
      problems.push(`${pkg.name}: 无法检查 tarball（${error.message}）`)
    }
  }
}

if (problems.length) {
  console.error('\n发布前检查未通过：')
  for (const problem of problems) console.error(` - ${problem}`)
  process.exit(1)
}

console.log('\n发布前检查通过。')

if (!publish) {
  console.log('未加 --publish，只做了 dry-run；实际发布请先 npm login，再运行：')
  console.log('  node scripts/release.mjs --publish')
  process.exit(0)
}

for (const dir of PACKAGES) {
  const cwd = path.join(root, dir)
  const pkg = readJson(path.join(cwd, 'package.json'))
  if (pkg.private) {
    console.log(`skip private ${pkg.name}@${pkg.version}`)
    continue
  }
  // 幂等：同一个版本已经发布过就跳过，避免重推 tag / 重跑 workflow 时 409。
  let existing = ''
  try {
    existing = execFileSync(
      'npm',
      ['view', `${pkg.name}@${pkg.version}`, 'version', '--registry=https://registry.npmjs.org/'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], shell: process.platform === 'win32' },
    ).trim()
  } catch {
    // 版本不存在时 npm view 会退出 1，这是正常情况。
    existing = ''
  }
  if (existing === pkg.version) {
    console.log(`skip already published ${pkg.name}@${pkg.version}`)
    continue
  }
  console.log(`publishing ${pkg.name}@${pkg.version} ...`)
  // --provenance 让 npm 把包和 GitHub 仓库/commit 绑定（需要 id-token: write）。
  try {
    execFileSync('npm', ['publish', '--provenance', '--access', 'public'], {
      cwd,
      encoding: 'utf8',
      stdio: ['inherit', 'pipe', 'pipe'],
      shell: process.platform === 'win32',
    })
    console.log(`  ok ${pkg.name}@${pkg.version}`)
  } catch (error) {
    const detail = [error.stdout, error.stderr]
      .filter(Boolean)
      .join('\n')
      .split('\n')
      .filter((line) => /error|ERR!|404|403|scope|auth/i.test(line))
      .slice(0, 12)
      .join('\n')
    // 把真实原因写进 Job Summary：CI 日志需要登录才能看，这里不登录也能看到。
    if (process.env.GITHUB_STEP_SUMMARY) {
      writeFileSync(
        process.env.GITHUB_STEP_SUMMARY,
        [
          `### npm publish failed: ${pkg.name}@${pkg.version}`,
          '',
          '```',
          detail || String(error.message).slice(0, 1500),
          '```',
          '',
          '常见原因：`@dshq` 组织不存在、token 没有该 scope 的发布权限，或版本号已存在。',
          '',
        ].join('\n'),
        { flag: 'a' },
      )
    }
    console.error(detail || error.message)
    process.exit(1)
  }
}
console.log('全部包已发布。')

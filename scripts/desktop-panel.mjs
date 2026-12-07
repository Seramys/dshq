import { existsSync } from 'node:fs'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execa } from 'execa'

/**
 * Install or remove the DSHQ panel in a DeepSeek Harness profile.
 *
 *   node scripts/desktop-panel.mjs install [--profile desktop] [--home ~/.dsh]
 *   node scripts/desktop-panel.mjs remove  [--profile desktop] [--home ~/.dsh]
 *
 * Everything it writes is inside $DSH_HOME/profiles/<profile>; cordis.patch.yml
 * is backed up to cordis.patch.yml.dshq-backup before the first edit.
 */

const ROW_ID = 'dshq-panel'
const PACKAGE = '@dshq/dsh-plugin'
const MARKER = '# dshq panel (managed by scripts/desktop-panel.mjs)'

const here = path.dirname(fileURLToPath(import.meta.url))
const pluginDir = path.resolve(here, '..', 'packages', 'dsh-plugin')

function parseArgs(argv) {
  const out = { action: argv[0], profile: 'desktop', home: path.join(os.homedir(), '.dsh') }
  for (let i = 1; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--profile') out.profile = argv[++i]
    else if (arg === '--home') out.home = argv[++i]
  }
  return out
}

function findDesktopDsh() {
  const candidates = []
  const appData = process.env.APPDATA
  if (process.platform === 'win32') {
    for (const root of [
      'C:\\Program Files\\DeepSeek Harness',
      'D:\\Harness',
      'E:\\Harness',
      path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'DeepSeek Harness'),
    ]) {
      candidates.push(path.join(root, 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd'))
    }
    if (appData) {
      candidates.push(path.join(appData, '..', 'Local', 'Programs', 'DeepSeek Harness', 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd'))
    }
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh')
  }
  return candidates.find((candidate) => existsSync(candidate))
}

function stripManagedBlock(text) {
  const lines = text.split(/\r?\n/)
  const out = []
  let skipping = false
  for (const line of lines) {
    if (line.trim() === MARKER) {
      skipping = true
      continue
    }
    if (skipping) {
      // The managed block is exactly: marker, "- insert:", two indented rows, blank line.
      if (line.startsWith('    - id:') || line.startsWith('      name:') || line.startsWith('- insert:') || line.trim() === '') {
        continue
      }
      skipping = false
    }
    out.push(line)
  }
  return out.join('\n')
}

const args = parseArgs(process.argv.slice(2))
if (args.action !== 'install' && args.action !== 'remove') {
  console.error('usage: node scripts/desktop-panel.mjs install|remove [--profile <name>] [--home <dir>]')
  process.exit(1)
}

const profileDir = path.join(args.home, 'profiles', args.profile)
const patchFile = path.join(profileDir, 'cordis.patch.yml')
const backupFile = `${patchFile}.dshq-backup`

if (!existsSync(profileDir)) {
  console.error(`profile not found: ${profileDir}`)
  console.error('Open the DeepSeek Harness desktop app once so it creates its profile, or pass --profile web.')
  process.exit(1)
}

const dsh = findDesktopDsh() ?? (process.platform === 'win32' ? 'dsh.cmd' : 'dsh')
const env = { ...process.env, DSH_HOME: args.home }

if (args.action === 'install') {
  if (!existsSync(path.join(pluginDir, 'dist', 'client.js'))) {
    console.error('build the plugin first: npm run build -w @dshq/dsh-plugin')
    process.exit(1)
  }

  if (!existsSync(backupFile)) {
    await copyFile(patchFile, backupFile)
    console.log(`backup → ${backupFile}`)
  }

  console.log(`installing ${PACKAGE} into profile "${args.profile}"…`)
  const install = await execa(dsh, ['plugin', '--profile', args.profile, 'add', pluginDir], {
    env,
    reject: false,
    all: true,
    shell: process.platform === 'win32',
  })
  if (install.exitCode !== 0) {
    console.error(install.all ?? 'install failed')
    process.exit(install.exitCode ?? 1)
  }

  const current = await readFile(patchFile, 'utf8')
  let bundleManaged = false
  try {
    const profilePkg = JSON.parse(await readFile(path.join(profileDir, 'package.json'), 'utf8'))
    bundleManaged =
      Array.isArray(profilePkg?.dsh?.profile?.bundles) &&
      profilePkg.dsh.profile.bundles.includes(PACKAGE)
  } catch {
    // No readable profile manifest: fall back to the manual patch row.
  }

  if (bundleManaged) {
    const cleaned = stripManagedBlock(current)
    if (cleaned !== current) {
      await writeFile(patchFile, cleaned, 'utf8')
      console.log('dsh.bundle now manages the row; removed the legacy manual patch row.')
    } else {
      console.log('dsh.bundle is active in the profile; no manual patch row needed.')
    }
  } else if (current.includes(`id: ${ROW_ID}`)) {
    console.log('patch row already present; nothing to add.')
  } else {
    const block = [
      '',
      MARKER,
      '- insert:',
      `    - id: ${ROW_ID}`,
      `      name: '${PACKAGE}'`,
      '',
    ].join('\n')
    await writeFile(patchFile, `${current.replace(/\s*$/, '')}\n${block}`, 'utf8')
    console.log(`patch row added → ${patchFile}`)
  }

  console.log('')
  console.log('Done. Restart the DeepSeek Harness desktop app, then open 设置 → DSHQ.')
  console.log('Rollback: node scripts/desktop-panel.mjs remove')
} else {
  console.log(`removing ${PACKAGE} from profile "${args.profile}"…`)
  const remove = await execa(dsh, ['plugin', '--profile', args.profile, 'remove', PACKAGE], {
    env,
    reject: false,
    all: true,
    shell: process.platform === 'win32',
  })
  if (remove.exitCode !== 0) console.log(remove.all ?? 'remove failed (the package may not be installed)')

  if (existsSync(patchFile)) {
    const current = await readFile(patchFile, 'utf8')
    const cleaned = stripManagedBlock(current)
    if (cleaned !== current) {
      await writeFile(patchFile, cleaned, 'utf8')
      console.log('patch row removed')
    }
  }
  if (existsSync(backupFile)) {
    console.log(`backup kept at ${backupFile} (delete it if you no longer need it)`)
  }
  console.log('Restart the DeepSeek Harness desktop app to finish.')
}

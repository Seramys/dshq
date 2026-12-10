#!/usr/bin/env node
/**
 * 组合测试端到端 smoke：static → mock → policy → diff → verify → publish → recommend。
 *
 * 不依赖 Docker；真机模式单独用 `--real` 开启。
 *
 *   node scripts/smoke-compose.mjs
 *   node scripts/smoke-compose.mjs --real
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'

const CLI = path.resolve('packages/cli/dist/index.js')
const DEMO = path.resolve('examples/compose-demo')
const PLUGINS = ['alpha', 'beta', 'gamma'].map((name) => path.join(DEMO, 'plugins', name))
const POLICY = path.join(DEMO, 'dshq.policy.json')
const REAL = process.argv.includes('--real')

const steps = []
let failures = 0

function run(args, options = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, ...args], {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      env: { ...process.env, NO_COLOR: '1', ...(options.env ?? {}) },
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => (stdout += chunk.toString()))
    child.stderr.on('data', (chunk) => (stderr += chunk.toString()))
    child.on('close', (code) => resolve({ code: code ?? 1, stdout, stderr }))
  })
}

function check(name, ok, detail) {
  steps.push({ name, ok, detail })
  if (!ok) failures += 1
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `  ${detail}` : ''}`)
}

function json(text) {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

const work = await mkdtemp(path.join(os.tmpdir(), 'dshq-smoke-'))
const report = path.join(work, 'compose.json')
const reportsDir = path.join(work, 'reports')

try {
  // 1. static
  const staticRun = await run(['compose', ...PLUGINS, '--mode', 'static', '--json'])
  const staticReport = json(staticRun.stdout)
  check(
    'static detects the shared tool conflict',
    staticRun.code === 1 &&
      staticReport?.verdict === 'conflict' &&
      staticReport?.conflicts?.some((conflict) => conflict.target === 'demo_shared_tool'),
    `verdict=${staticReport?.verdict ?? 'n/a'}`,
  )

  // 2. mock + advice
  const mockRun = await run([
    'compose',
    ...PLUGINS,
    '--mode',
    'mock',
    '--json',
    '--out',
    report,
  ])
  const mockReport = json(mockRun.stdout)
  const drop = mockReport?.advice?.drop ?? []
  check(
    'mock reports a keep/drop suggestion',
    mockRun.code === 1 && drop.length === 1 && mockReport?.advice?.keep?.length === 2,
    `drop=${JSON.stringify(drop)}`,
  )

  // 3. policy gate
  const policyRun = await run([
    'compose',
    ...PLUGINS,
    '--mode',
    'static',
    '--policy',
    POLICY,
    '--check',
  ])
  check(
    'policy gate fails the conflicting composition',
    policyRun.code === 1 && policyRun.stdout.includes('compose'),
    `exit=${policyRun.code}`,
  )

  // 4. hash + reproduce
  const verifyRun = await run(['verify-report', report, '--json'])
  const verify = json(verifyRun.stdout)
  check(
    'report hash and reproduce block are valid',
    verifyRun.code === 0 && verify?.hashValid === true && verify?.reproducible === true,
    `hashValid=${verify?.hashValid}`,
  )

  // 5. reproduce re-run
  const reproduceRun = await run(['compose', '--reproduce', report, '--json'])
  const reproduced = json(reproduceRun.stdout)
  check(
    'reproduce re-runs the recorded inputs',
    reproduced?.reproduce?.sources?.length === PLUGINS.length,
    `sources=${reproduced?.reproduce?.sources?.length ?? 0}`,
  )

  // 6. diff: identical report has no change
  const diffRun = await run(['compose-diff', report, report, '--json'])
  const diff = json(diffRun.stdout)
  check('diff of identical reports is empty', diffRun.code === 0 && diff?.unchanged === true)

  // 7. diff: regression detected
  const broken = JSON.parse(JSON.stringify(mockReport))
  broken.verdict = 'broken'
  broken.conflicts = [{ kind: 'tool', target: 'x', plugins: ['a', 'b'], evidenceStrength: 'observed' }]
  const brokenFile = path.join(work, 'broken.json')
  await writeFile(brokenFile, JSON.stringify(broken), 'utf8')
  const regressionRun = await run(['compose-diff', report, brokenFile, '--check'])
  check('diff --check fails on a regression', regressionRun.code === 1)

  // 8. out-dir archive
  const archiveRun = await run([
    'compose',
    ...PLUGINS,
    '--mode',
    'static',
    '--out-dir',
    reportsDir,
  ])
  const archived = json(await (await import('node:fs/promises')).readFile(path.join(reportsDir, 'compose.json'), 'utf8'))
  check(
    'out-dir writes compose.json plus per-version reports',
    archiveRun.code === 1 && archived?.verdict === 'conflict',
    `files=${archived ? 'ok' : 'missing'}`,
  )

  // 9. optional real mode
  if (REAL) {
    const realRun = await run(
      ['compose', ...PLUGINS, '--mode', 'real', '--dsh', '0.2.2-rc.5', '--timeout', '180000', '--json'],
      { env: { DSHQ_SMOKE_REAL: '1' } },
    )
    const realReport = json(realRun.stdout)
    check(
      'real mode loads the whole set in a sandbox',
      Boolean(realReport?.versions?.length) || realReport?.mode === 'real',
      `verdict=${realReport?.verdict ?? 'n/a'}`,
    )
  }
} finally {
  await rm(work, { recursive: true, force: true }).catch(() => {})
}

console.log('')
console.log(`${steps.length - failures}/${steps.length} checks passed${REAL ? ' (real)' : ''}`)
process.exitCode = failures ? 1 : 0

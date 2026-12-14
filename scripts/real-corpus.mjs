#!/usr/bin/env node
/**
 * 真实插件语料库回归（real, 会启动真实 DSH 进程）。
 *
 * 每次有真实插件暴露 dshq 的误判，就把它的最小复现加进 examples/corpus/，
 * 在 corpus.json 里写清「dshq 应该给出什么结论」。这里逐个真跑医生并断言。
 *
 *   node scripts/real-corpus.mjs
 *   node scripts/real-corpus.mjs --only missing-name
 *   node scripts/real-corpus.mjs --keep-temp --dsh-cache ./.dshq/cache
 *
 * 需要 Node ≥ 20 和可用的 DSH（首次会下载，后续走缓存）；CI 里用 Node 24。
 * 退出码：全部通过 0，有失败 1，环境问题（没有 DSH）2。
 */
import { spawn } from 'node:child_process'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..')
const CLI = path.join(ROOT, 'packages', 'cli', 'dist', 'index.js')
const CORPUS = path.join(ROOT, 'examples', 'corpus', 'corpus.json')
const OUT_DIR = path.join(ROOT, 'reports', 'real-corpus')

const argv = process.argv.slice(2)
const only = argv.includes('--only') ? argv[argv.indexOf('--only') + 1] : undefined
const keepTemp = argv.includes('--keep-temp')
const dshCache = argv.includes('--dsh-cache') ? argv[argv.indexOf('--dsh-cache') + 1] : undefined
const timeout = argv.includes('--timeout') ? argv[argv.indexOf('--timeout') + 1] : '120000'

function runDoctor(pluginDir, outFile) {
  return new Promise((resolve) => {
    const args = [
      CLI,
      'doctor',
      '--plugin',
      pluginDir,
      '--real',
      '--allow-untested',
      '--json',
      '--out',
      outFile,
      '--timeout',
      timeout,
    ]
    if (keepTemp) args.push('--keep-temp')
    if (dshCache) args.push('--dsh-cache', path.resolve(ROOT, dshCache))
    const child = spawn(process.execPath, args, {
      cwd: ROOT,
      env: { ...process.env, NO_COLOR: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => {
      stdout += chunk
    })
    child.stderr.on('data', (chunk) => {
      stderr += chunk
    })
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
    }, Number(timeout) + 60_000)
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ code, stdout, stderr })
    })
  })
}

function observedErrors(report) {
  return (report.findings ?? []).filter(
    (item) => item.severity === 'error' && item.evidenceStrength === 'observed',
  )
}

function check(fixture, report) {
  const problems = []
  const expect = fixture.expect ?? {}
  const rules = new Set((report.findings ?? []).map((item) => item.ruleId))

  if (report.runtime !== 'dsh') {
    problems.push(`runtime 是 ${report.runtime}，不是 dsh（真实模式没跑起来）`)
  }

  if (expect.noObservedErrors) {
    const errors = observedErrors(report)
    if (errors.length) {
      problems.push(
        `出现 ${errors.length} 条 observed error：${errors
          .map((item) => `${item.ruleId}（${item.message.slice(0, 80)}）`)
          .join('；')}`,
      )
    }
  }

  for (const ruleId of expect.forbidRules ?? []) {
    if (rules.has(ruleId)) {
      const hit = report.findings.find((item) => item.ruleId === ruleId)
      problems.push(`不该出现 ${ruleId}：${hit?.message?.slice(0, 100)}`)
    }
  }

  for (const ruleId of expect.requireRules ?? []) {
    if (!rules.has(ruleId)) problems.push(`缺少 ${ruleId}`)
  }

  if (typeof expect.minEffects === 'number') {
    const effects = report.stats?.effects ?? 0
    if (effects < expect.minEffects) {
      problems.push(`只观察到 ${effects} 个 effect，少于期望的 ${expect.minEffects}（插件可能没被加载）`)
    }
  }

  if (typeof expect.maxLoadTimeMs === 'number') {
    const loadTime = report.stats?.loadTimeMs ?? 0
    if (loadTime > expect.maxLoadTimeMs) {
      problems.push(
        `加载耗时 ${Math.round(loadTime)}ms 超过 ${expect.maxLoadTimeMs}ms（可能把宿主启动算进来了）`,
      )
    }
  }

  if (expect.scenarioMustPass) {
    const scenario = (report.scenarios ?? []).find((item) => item.id === 'auto/scenario')
    if (!scenario) problems.push('没有 auto/scenario 结果')
    else if (!scenario.passed) {
      problems.push(
        `auto/scenario 失败：${(scenario.assertions ?? [])
          .map((item) => item.message)
          .join('；')
          .slice(0, 160)}`,
      )
    }
  }

  if (expect.scenarioSkippedEvent) {
    const scenario = (report.scenarios ?? []).find((item) => item.id === 'auto/scenario')
    const text = (scenario?.assertions ?? []).map((item) => item.message).join('；')
    if (!text.includes(`跳过 ${expect.scenarioSkippedEvent}`)) {
      problems.push(`场景结果里没有说明跳过了 ${expect.scenarioSkippedEvent}`)
    }
  }

  return problems
}

const corpus = JSON.parse(await readFile(CORPUS, 'utf8'))
const fixtures = corpus.fixtures.filter((item) => !only || item.id === only)
if (!fixtures.length) {
  console.error(only ? `没有 id 为「${only}」的 fixture` : 'corpus.json 里没有 fixture')
  process.exit(1)
}

await mkdir(OUT_DIR, { recursive: true })
let failures = 0
const rows = []

for (const fixture of fixtures) {
  const pluginDir = path.resolve(ROOT, fixture.dir)
  const outFile = path.join(OUT_DIR, `${fixture.id}.json`)
  await rm(outFile, { force: true })
  process.stdout.write(`▶ ${fixture.id} · ${fixture.dir}\n`)
  const started = Date.now()
  const result = await runDoctor(pluginDir, outFile)

  let report
  try {
    report = JSON.parse(await readFile(outFile, 'utf8'))
  } catch {
    // 没有报告文件：区分「DSH 环境缺失」和「真的失败」。
    const detail = (result.stderr || result.stdout || '').trim().slice(-600)
    const environmentProblem = /no real DSH|ENOENT|Node 24|download|network|EAI_AGAIN/i.test(detail)
    failures += 1
    rows.push({ id: fixture.id, status: environmentProblem ? 'ENV' : 'FAIL', detail })
    console.error(`  ✗ ${environmentProblem ? '环境问题' : '没有产出报告'}（exit ${result.code}）`)
    if (detail) console.error(`    ${detail.replace(/\n/g, '\n    ')}`)
    if (environmentProblem) {
      console.error('\n需要可用的 DSH：设置 DSHQ_DSH_COMMAND / --dsh-command 指向 dsh.cmd，或允许下载。')
      process.exitCode = failures ? 1 : 2
    }
    continue
  }

  const problems = check(fixture, report)
  const seconds = ((Date.now() - started) / 1000).toFixed(1)
  if (problems.length) {
    failures += 1
    rows.push({ id: fixture.id, status: 'FAIL', detail: problems.join('；') })
    console.error(`  ✗ ${problems.join('\n  ✗ ')}`)
  } else {
    rows.push({ id: fixture.id, status: 'ok', detail: '' })
    console.log(
      `  ✓ score ${report.score} · ${report.badge} · load ${Math.round(report.stats?.loadTimeMs ?? 0)}ms · ${seconds}s`,
    )
  }
}

console.log('')
if (failures) {
  console.error(`真实语料库：${fixtures.length - failures}/${fixtures.length} 通过`)
  process.exitCode = 1
} else {
  console.log(`真实语料库：${fixtures.length}/${fixtures.length} 通过`)
  process.exitCode = 0
}
await writeFile(
  path.join(OUT_DIR, 'summary.json'),
  JSON.stringify({ at: new Date().toISOString(), rows }, null, 2),
  'utf8',
)

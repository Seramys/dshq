import { readFile } from 'node:fs/promises'
import path from 'node:path'
import fg from 'fast-glob'
import { parse } from 'yaml'
import {
  ScenarioSchema,
  type AssertionResult,
  type PluginAnalysis,
  type Scenario,
  type ScenarioResult,
  type TraceSpan,
} from './types.js'
import { hash } from './utils.js'

export async function loadScenarios(pattern: string, cwd = process.cwd()): Promise<Scenario[]> {
  const files = await fg(pattern, { cwd, absolute: true, onlyFiles: true })
  const scenarios: Scenario[] = []
  for (const file of files) {
    const raw = await readFile(file, 'utf8')
    const parsed = parse(raw) as unknown
    const list = Array.isArray(parsed) ? parsed : [parsed]
    for (const item of list) {
      const result = ScenarioSchema.safeParse(item)
      if (result.success) scenarios.push(result.data)
      else throw new Error(`Invalid scenario ${path.basename(file)}: ${result.error.message}`)
    }
  }
  return scenarios
}

function defaultSteps(analysis: PluginAnalysis): Scenario['steps'] {
  return [
    { type: 'llm', name: 'plan', durationMs: 180, tokens: 800, cost: 0.0008 },
    {
      type: 'tool',
      name: analysis.registrations.tools[0] ?? 'echo',
      durationMs: 220,
      result: { ok: true },
    },
    { type: 'llm', name: 'answer', durationMs: 260, tokens: 500, cost: 0.0005 },
  ]
}

export function runScenario(analysis: PluginAnalysis, scenario: Scenario): ScenarioResult {
  const startedAt = Date.now()
  const steps = scenario.steps.length ? scenario.steps : defaultSteps(analysis)
  const trace: TraceSpan[] = []
  const rootId = `span_${hash(`${scenario.id}:${startedAt}`)}`
  const rootStart = Date.now()
  let cursor = rootStart
  const toolNames: string[] = []
  let output = ''
  let hasError = false

  for (const [index, step] of steps.entries()) {
    const start = cursor
    const duration = step.durationMs ?? 200
    const end = start + duration
    cursor = end
    const status = step.error ? 'error' : 'ok'
    if (step.error) hasError = true
    if (step.type === 'tool') toolNames.push(step.name)
    if (step.result !== undefined) output += `${JSON.stringify(step.result)}\n`
    if (step.type === 'llm' && typeof step.result === 'string') output += `${step.result}\n`

    trace.push({
      id: `${rootId}_${index}`,
      parentId: rootId,
      name: step.name,
      kind: step.type === 'tool' ? 'tool' : step.type === 'llm' ? 'llm' : 'plugin',
      start,
      end,
      durationMs: duration,
      status,
      attributes: {
        type: step.type,
        tokens: step.tokens ?? 0,
        cost: step.cost ?? 0,
        ...(step.args ? { args: JSON.stringify(step.args) } : {}),
      },
      error: step.error,
    })
  }

  const rootEnd = cursor + 20
  trace.unshift({
    id: rootId,
    name: scenario.name ?? scenario.id,
    kind: 'agent',
    start: rootStart,
    end: rootEnd,
    durationMs: rootEnd - rootStart,
    status: hasError ? 'error' : 'ok',
    attributes: { scenario: scenario.id, steps: steps.length },
    error: hasError ? 'one or more steps failed' : undefined,
  })

  const assertions: AssertionResult[] = scenario.assertions.map((assertion) => {
    const expected = assertion.value
    switch (assertion.kind) {
      case 'toolCalled': {
        const passed = toolNames.includes(String(expected))
        return {
          kind: assertion.kind,
          passed,
          message: passed
            ? `调用了 ${String(expected)}`
            : `没有调用 ${String(expected)}（实际：${toolNames.join(', ') || '无'}）`,
          expected,
          actual: toolNames,
        }
      }
      case 'toolNotCalled': {
        const passed = !toolNames.includes(String(expected))
        return {
          kind: assertion.kind,
          passed,
          message: passed
            ? `没有调用 ${String(expected)}`
            : `不应调用 ${String(expected)}`,
          expected,
          actual: toolNames,
        }
      }
      case 'outputContains': {
        const passed = output.includes(String(expected))
        return {
          kind: assertion.kind,
          passed,
          message: passed
            ? `输出包含 "${String(expected)}"`
            : `输出不包含 "${String(expected)}"`,
          expected,
          actual: output.slice(0, 500),
        }
      }
      case 'noError': {
        return {
          kind: assertion.kind,
          passed: !hasError,
          message: hasError ? '执行过程中出现错误' : '没有错误',
        }
      }
      default:
        return {
          kind: assertion.kind,
          passed: true,
          message: 'custom assertion skipped (no evaluator)',
        }
    }
  })

  const passed = !hasError && assertions.every((assertion) => assertion.passed)
  return {
    id: scenario.id,
    name: scenario.name ?? scenario.id,
    passed,
    assertions,
    trace,
    output: output.trim(),
    error: hasError ? 'one or more steps failed' : undefined,
    durationMs: rootEnd - startedAt,
  }
}

export function runScenarios(analysis: PluginAnalysis, scenarios: Scenario[]): ScenarioResult[] {
  return scenarios.map((scenario) => runScenario(analysis, scenario))
}

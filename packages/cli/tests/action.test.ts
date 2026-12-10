import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')

describe('github action', () => {
  it('passes fail-on: never from badge.yml and lets its own step decide the exit code', async () => {
    const workflow = parse(
      await readFile(path.join(root, '.github/workflows/badge.yml'), 'utf8'),
    ) as {
      jobs: {
        scan: {
          steps: Array<{ name?: string; uses?: string; with?: Record<string, unknown> }>
        }
      }
    }
    const gate = workflow.jobs.scan.steps.find((step) => step.name === 'Run the static gate')
    // action 的 fail-on 默认是 error；badge.yml 不传的话，一个 error finding
    // 就会让 gate 步骤先失败，调用方设置的 fail-on 完全失效。
    expect(gate?.with?.['fail-on']).toBe('never')
    expect(
      workflow.jobs.scan.steps.some((step) => step.name === 'Decide the exit code'),
    ).toBe(true)
  })

  it('exposes a compose mode with sources, versions, policy and baseline', async () => {
    const action = parse(await readFile(path.join(root, 'action.yml'), 'utf8')) as {
      inputs: Record<string, unknown>
      runs: { steps: Array<{ name: string; if?: string; run?: string }> }
    }
    for (const name of [
      'mode',
      'sources',
      'dsh-versions',
      'compose-mode',
      'policy',
      'registry',
      'baseline',
    ]) {
      expect(action.inputs[name], `missing input ${name}`).toBeTruthy()
    }
    const composeStep = action.runs.steps.find((step) => step.name === 'Run dshq compose')
    expect(composeStep?.if).toContain("inputs.mode == 'compose'")
    expect(composeStep?.run).toContain('compose --mode')
    const diffStep = action.runs.steps.find((step) => step.name === 'Compare with baseline')
    expect(diffStep?.run).toContain('compose-diff')
    const enforce = action.runs.steps.find((step) => step.name === 'Enforce compose result')
    expect(enforce?.run).toContain('COMPOSE_CODE')
  })
})

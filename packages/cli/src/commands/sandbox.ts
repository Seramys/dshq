import { detectSandbox, type SandboxAvailability } from '@dshq/core'
import { printError } from '../lib/output.js'

export interface SandboxDoctorOptions {
  json?: boolean
  timeout?: string
}

function printAvailability(availability: SandboxAvailability): void {
  const ladder = availability.ladder ?? 'none'
  console.log(`sandbox: ${ladder === 'container' ? 'container' : ladder === 'wsl' ? 'wsl2' : 'none'}`)
  console.log(`backend: ${availability.backend ?? 'none'}`)
  console.log(`available: ${availability.available}`)
  if (availability.reason) console.log(`reason: ${availability.reason}`)
  if (availability.note) console.log(`note: ${availability.note}`)
  console.log('')
  for (const check of availability.checks ?? []) {
    console.log(`  [${check.ok ? 'ok' : '--'}] ${check.layer}: ${check.detail}`)
  }
}

/**
 * `dshq sandbox doctor`：三层阶梯检测。
 *
 *  1. Docker / Podman（硬容器）
 *  2. WSL2 + bubblewrap（VM 边界）
 *  3. 兜底：明确失败，不静默降级
 */
export async function sandboxDoctorCommand(options: SandboxDoctorOptions): Promise<void> {
  try {
    const timeoutMs = options.timeout ? Number(options.timeout) : undefined
    const availability = await detectSandbox({ timeoutMs })
    if (options.json) {
      console.log(JSON.stringify(availability, null, 2))
    } else {
      printAvailability(availability)
    }
    if (!availability.available) process.exitCode = 1
  } catch (error) {
    printError(error instanceof Error ? error.message : String(error))
    process.exitCode = 2
  }
}
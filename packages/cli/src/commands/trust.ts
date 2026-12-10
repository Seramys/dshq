import {
  addTrustEntry,
  classifySourceTrust,
  defaultTrustFile,
  digestSourceDir,
  digestSourceFile,
  loadTrustStore,
  removeTrustEntry,
  resolvePluginSources,
  saveTrustStore,
  cleanupSources,
} from '@dshq/core'
import pc from 'picocolors'
import { printError } from '../lib/output.js'

export interface TrustCliOptions {
  digest?: string
  note?: string
  json?: boolean
  file?: string
}

export async function trustAddCommand(
  spec: string,
  options: TrustCliOptions,
): Promise<void> {
  try {
    const file = options.file ?? defaultTrustFile()
    const store = await loadTrustStore(file)
    let digest = options.digest

    if (!digest) {
      // 没给摘要就现场解析一次来源并计算内容摘要（npm/gh 会下载到临时目录）。
      const [resolved] = await resolvePluginSources([spec])
      if (!resolved) throw new Error(`无法解析来源：${spec}`)
      try {
        digest =
          resolved.archive && resolved.kind === 'tarball'
            ? await digestSourceFile(resolved.archive)
            : await digestSourceDir(resolved.dir)
      } finally {
        await cleanupSources([resolved])
      }
    }
    if (!/^sha256:[0-9a-f]{64}$/.test(digest)) {
      throw new Error('digest 必须是 sha256:<64 位十六进制>')
    }

    const next = addTrustEntry(store, { spec, digest, ...(options.note ? { note: options.note } : {}) })
    await saveTrustStore(next, file)
    if (options.json) {
      console.log(JSON.stringify(next, null, 2))
    } else {
      console.log(`${pc.green('trusted')} ${spec}`)
      console.log(pc.dim(`digest ${digest}`))
      console.log(pc.dim(`store  ${file}`))
    }
  } catch (error) {
    printError(error instanceof Error ? error.message : String(error))
    process.exitCode = 2
  }
}

export async function trustListCommand(options: TrustCliOptions): Promise<void> {
  try {
    const store = await loadTrustStore(options.file ?? defaultTrustFile())
    if (options.json) {
      console.log(JSON.stringify(store, null, 2))
      return
    }
    if (!store.entries.length) {
      console.log('信任库为空。用 `dshq trust add <spec>` 添加。')
      return
    }
    console.log('')
    for (const entry of store.entries) {
      console.log(`${pc.bold(entry.spec)}`)
      console.log(`  ${pc.dim(entry.digest)}  ${pc.dim(entry.addedAt.slice(0, 10))}${entry.note ? `  ${entry.note}` : ''}`)
    }
    console.log('')
  } catch (error) {
    printError(error instanceof Error ? error.message : String(error))
    process.exitCode = 2
  }
}

export async function trustRemoveCommand(spec: string, options: TrustCliOptions): Promise<void> {
  try {
    const file = options.file ?? defaultTrustFile()
    const store = await loadTrustStore(file)
    const next = removeTrustEntry(store, spec)
    await saveTrustStore(next, file)
    if (options.json) {
      console.log(JSON.stringify(next, null, 2))
    } else {
      console.log(`${pc.yellow('removed')} ${spec}`)
    }
  } catch (error) {
    printError(error instanceof Error ? error.message : String(error))
    process.exitCode = 2
  }
}

/** 供 compose 复用的轻量查询。 */
export async function describeTrust(spec: string, dir: string, kind: 'dir' | 'npm' | 'git' | 'tarball', file?: string) {
  const store = await loadTrustStore(file ?? defaultTrustFile())
  return classifySourceTrust({ spec, dir, kind, store })
}

import { listProfiles, scanProfile } from '@dshq/core'
import pc from 'picocolors'
import { printError } from '../lib/output.js'
import { saveJson } from '../lib/report.js'

export interface ScanCliOptions {
  home?: string
  profile?: string
  json?: boolean
  out?: string
  includeCore?: boolean
  listProfiles?: boolean
}

export async function scanCommand(options: ScanCliOptions): Promise<void> {
  try {
    if (options.listProfiles) {
      const profiles = await listProfiles(options.home)
      if (options.json) {
        console.log(JSON.stringify(profiles, null, 2))
        return
      }
      if (!profiles.length) {
        console.log(pc.dim('no profiles found'))
        return
      }
      for (const name of profiles) console.log(`  ${name}`)
      return
    }

    const result = await scanProfile({
      home: options.home,
      profile: options.profile,
      includeCore: options.includeCore,
    })

    if (options.json) {
      console.log(JSON.stringify(result, null, 2))
    } else {
      console.log('')
      console.log(
        `${pc.bold('dshq scan')}  ${result.profile}  ${pc.dim(result.profileDir)}`,
      )
      if (!result.plugins.length) {
        console.log(pc.dim('  no third-party plugins installed'))
      }
      for (const plugin of result.plugins) {
        const tag = plugin.mounted ? pc.green('mounted') : pc.yellow('installed')
        console.log(`  ${tag.padEnd(18)} ${plugin.name.padEnd(34)} ${pc.dim(plugin.dir)}`)
      }
      console.log('')
    }

    if (options.out) {
      const file = await saveJson(options.out, result)
      if (!options.json) console.log(`scan → ${file}`)
    }
  } catch (error) {
    printError(error instanceof Error ? error.message : String(error))
    process.exitCode = 2
  }
}

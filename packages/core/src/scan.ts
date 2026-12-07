import { existsSync } from 'node:fs'
import { readFile, readdir, realpath } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { parse } from 'yaml'

export interface InstalledPlugin {
  /** Package name, e.g. `@acme/dsh-weather`. */
  name: string
  /** Absolute directory of the installed package. */
  dir: string
  /** Where the name came from. */
  source: 'dependencies' | 'patch' | 'bundle'
  /** Whether the profile patch mounts a row for it. */
  mounted: boolean
}

export interface ScanOptions {
  /** DSH home; defaults to $DSH_HOME or ~/.dsh. */
  home?: string
  /** Profile name; defaults to `desktop`. */
  profile?: string
  /** Include @deepseek-ai/* packages (the harness itself). */
  includeCore?: boolean
}

const CORE_SCOPE = '@deepseek-ai/'

export function resolveDshHome(explicit?: string): string {
  return explicit ?? process.env.DSH_HOME ?? path.join(os.homedir(), '.dsh')
}

async function readJsonSafe<T>(file: string): Promise<T | undefined> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as T
  } catch {
    return undefined
  }
}

/** Resolve a package name to its real directory inside the profile. */
async function resolvePackageDir(profileDir: string, name: string): Promise<string | undefined> {
  const direct = path.join(profileDir, 'node_modules', ...name.split('/'))
  if (existsSync(path.join(direct, 'package.json'))) {
    try {
      return await realpath(direct)
    } catch {
      return direct
    }
  }
  return undefined
}

function collectPatchNames(text: string): string[] {
  const names: string[] = []
  try {
    const rows = parse(text) as unknown
    if (!Array.isArray(rows)) return names
    for (const row of rows) {
      if (!row || typeof row !== 'object') continue
      const record = row as Record<string, unknown>
      if (typeof record.name === 'string') names.push(record.name)
      const insert = record.insert
      if (Array.isArray(insert)) {
        for (const entry of insert) {
          if (entry && typeof entry === 'object' && typeof (entry as { name?: unknown }).name === 'string') {
            names.push((entry as { name: string }).name)
          }
        }
      }
    }
  } catch {
    // A malformed patch is reported elsewhere; scanning should not fail on it.
  }
  return names
}

/**
 * List the third-party plugins installed in a DSH profile.
 *
 * A profile's composition comes from three places: `package.json` dependencies,
 * the `dsh.profile.bundles` list, and `cordis.patch.yml` rows. Core
 * `@deepseek-ai/*` packages are excluded unless `includeCore` is set.
 */
export async function scanProfile(options: ScanOptions = {}): Promise<{
  home: string
  profile: string
  profileDir: string
  plugins: InstalledPlugin[]
}> {
  const home = resolveDshHome(options.home)
  const profile = options.profile ?? 'desktop'
  const profileDir = path.join(home, 'profiles', profile)

  if (!existsSync(profileDir)) {
    throw new Error(
      `profile not found: ${profileDir}. Open DeepSeek Harness once so it creates the profile, or pass --profile <name>.`,
    )
  }

  const pkg = await readJsonSafe<{
    dependencies?: Record<string, string>
    dsh?: { profile?: { bundles?: string[] } }
  }>(path.join(profileDir, 'package.json'))

  const names = new Map<string, InstalledPlugin['source']>()
  for (const name of Object.keys(pkg?.dependencies ?? {})) names.set(name, 'dependencies')
  for (const name of pkg?.dsh?.profile?.bundles ?? []) {
    if (!names.has(name)) names.set(name, 'bundle')
  }

  const patchFile = path.join(profileDir, 'cordis.patch.yml')
  let patchNames: string[] = []
  if (existsSync(patchFile)) {
    patchNames = collectPatchNames(await readFile(patchFile, 'utf8'))
    for (const name of patchNames) {
      if (!names.has(name) && !name.startsWith('.')) names.set(name, 'patch')
    }
  }

  const mounted = new Set(patchNames)
  const plugins: InstalledPlugin[] = []

  for (const [name, source] of names) {
    if (!options.includeCore && name.startsWith(CORE_SCOPE)) continue
    const dir = await resolvePackageDir(profileDir, name)
    if (!dir) continue
    plugins.push({ name, dir, source, mounted: mounted.has(name) })
  }

  plugins.sort((a, b) => a.name.localeCompare(b.name))
  return { home, profile, profileDir, plugins }
}

/** List profile names under a DSH home. */
export async function listProfiles(home?: string): Promise<string[]> {
  const root = path.join(resolveDshHome(home), 'profiles')
  try {
    const entries = await readdir(root, { withFileTypes: true })
    return entries
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('node_modules'))
      .map((entry) => entry.name)
      .sort()
  } catch {
    return []
  }
}

import { readFile } from 'node:fs/promises'
import path from 'node:path'
import fg from 'fast-glob'
import { analyzeAst } from './ast.js'
import { DSH_SERVICES } from './dsh-services.js'
import { GraphBuilder, nodeId } from './graph.js'
import type {
  LeakRisk,
  PluginAnalysis,
  PluginManifest,
  SpawnSite,
} from './types.js'
import { fileExists, lineAt, readJson, toPosix, unique } from './utils.js'

export const BASE_SERVICES = DSH_SERVICES

const CTX_METHODS = new Set([
  'on',
  'once',
  'off',
  'emit',
  'parallel',
  'bail',
  'waterfall',
  'set',
  'provide',
  'plugin',
  'effect',
  'inject',
  'command',
  'root',
  'scope',
  'fiber',
  'dispose',
  'get',
  'has',
  'access',
  'extend',
])

interface Match {
  value: string
  index: number
  line: number
}

function matches(re: RegExp, content: string, group = 1): Match[] {
  const out: Match[] = []
  re.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(content))) {
    const value = m[group] ?? m[0]
    if (value) out.push({ value, index: m.index, line: lineAt(content, m.index) })
    if (m.index === re.lastIndex) re.lastIndex += 1
  }
  return out
}

function nearbyName(content: string, index: number, window = 900): string | undefined {
  const slice = content.slice(index, index + window)
  const m = slice.match(/\bname\s*:\s*['"`]([^'"`]+)['"`]/)
  return m?.[1]
}

/**
 * A file belongs to the browser half when it sits beside a `client` entry or is
 * itself the `dsh.client` module. Those run in the page, not in a Cordis fiber.
 */
function isClientHalf(rel: string): boolean {
  return (
    /(^|\/)client(\/|\.)/.test(rel) ||
    /\/client\.(js|mjs|cjs|ts|tsx)$/.test(rel) ||
    /^client\.(js|mjs|cjs|ts|tsx)$/.test(rel)
  )
}

/**
 * Cordis labels a fiber with the plugin's exported `name`, not the package name.
 * Source uses `export const name = '…'`; a bundled entry uses `var name = "…"`
 * plus a trailing `export { …, name }`, so both shapes are accepted.
 */
function scanPluginName(content: string): string | undefined {
  // 只认普通字符串字面量。模板字符串里的 `${name}` 是生成器源码（例如
  // `dshq init` 生成的骨架），把它当成真的插件名会让后续按名字匹配全部错位。
  const direct = content.match(/export\s+(?:const|let|var)\s+name\s*=\s*(['"])([^'"]+)\1/)
  if (direct?.[2] && !direct[2].includes('${')) return direct[2]

  // A bundled entry re-exports it in a block. Two shapes occur:
  //   `export { name }`                        (unminified)
  //   `export { kt as Config, Tt as name }`    (minified: the local is renamed)
  // In both cases the local binding is what holds the literal.
  const block = content.match(/export\s*\{([^}]*)\}/g)
  if (!block) return undefined

  let localName: string | undefined
  for (const group of block) {
    const parts = group
      .slice(group.indexOf('{') + 1, group.lastIndexOf('}'))
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
    for (const part of parts) {
      const aliased = part.match(/^([A-Za-z_$][\w$]*)\s+as\s+name$/)
      if (aliased) {
        localName = aliased[1]
        break
      }
      if (part === 'name') {
        localName = 'name'
        break
      }
    }
    if (localName) break
  }
  if (!localName) return undefined

  // The local binding holds the literal: `var name = "x"` or, after
  // minification, `Tt="x"` / `Tt = "x"`. 同样排除模板字符串。
  const escaped = localName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const assigned = content.match(
    new RegExp(`(?:^|[\\s;{,])${escaped}\\s*=\\s*(['"])([^'"]+)\\1`),
  )
  const value = assigned?.[2]
  return value && !value.includes('${') ? value : undefined
}

function scanInject(content: string): string[] {
  const names: string[] = []
  const re = /(?:export\s+const\s+inject|inject)\s*[:=]\s*\[([^\]]*)\]/g
  let m: RegExpExecArray | null
  while ((m = re.exec(content))) {
    const body = m[1] ?? ''
    for (const q of body.matchAll(/['"`]([^'"`]+)['"`]/g)) {
      if (q[1]) names.push(q[1])
    }
  }
  return names
}

function scanSpawns(content: string, file: string): SpawnSite[] {
  const out: SpawnSite[] = []
  // 不要匹配 `regex.exec()` / `obj.exec()`：只有独立的 exec( 或 child_process.exec(
  // 才是进程调用。前面的字符不能是标识符字符、`.` 或 `$`。
  const re = /(?<![\w.$])(?:child_process\.)?(?:spawn|exec|execFile)Sync?\s*\(/g
  let m: RegExpExecArray | null
  while ((m = re.exec(content))) {
    const line = lineAt(content, m.index)
    const snippet = content.split(/\r?\n/)[line - 1]?.trim() ?? ''
    out.push({ file, line, snippet })
  }
  return out
}

function scanLeakRisks(content: string, file: string): LeakRisk[] {
  const out: LeakRisk[] = []
  const lines = content.split(/\r?\n/)
  const push = (index: number, kind: LeakRisk['kind']) => {
    const line = lineAt(content, index)
    out.push({ file, line, snippet: lines[line - 1]?.trim() ?? '', kind })
  }
  for (const m of matches(/\bsetInterval\s*\(/g, content, 0)) push(m.index, 'timer')
  for (const m of matches(/\bglobalThis\s*\./g, content, 0)) push(m.index, 'global')
  for (const m of matches(/\baddEventListener\s*\(/g, content, 0)) {
    // { once: true } 触发一次就自动移除；AbortSignal 监听器随 signal 生命周期回收。
    // 这两类再报“可能泄漏”只会制造噪音。
    const source = lines[lineAt(content, m.index) - 1] ?? ''
    if (/\{\s*once\s*:\s*true\s*\}/i.test(source)) continue
    if (/\bsignal\b/i.test(source)) continue
    push(m.index, 'listener')
  }
  for (const m of matches(/\bnew\s+Worker\s*\(/g, content, 0)) push(m.index, 'worker')
  for (const m of matches(/\bprocess\.on\s*\(/g, content, 0)) push(m.index, 'process')
  return out
}

function scanImports(content: string): string[] {
  const out: string[] = []
  for (const m of matches(/import\s+(?:[^'"]+?\s+from\s+)?['"]([^'"]+)['"]/g, content)) out.push(m.value)
  for (const m of matches(/require\s*\(\s*['"]([^'"]+)['"]\s*\)/g, content)) out.push(m.value)
  return out
}

function scanUsedServices(content: string): string[] {
  const out: string[] = []
  // Matches `ctx.tools`, `ctx?.tools`, and `ctx['tools']`.
  const re = /ctx\s*\??\.\s*([A-Za-z_$][\w$]*)|ctx\s*\??\.\s*\[\s*['"`]([^'"`]+)['"`]\s*\]/g
  let m: RegExpExecArray | null
  while ((m = re.exec(content))) {
    const name = m[1] ?? m[2]
    if (name && !name.startsWith('_') && !CTX_METHODS.has(name)) out.push(name)
  }
  // Destructured reads: `const { slots, tools } = ctx`
  for (const destructured of content.matchAll(/(?:const|let|var)\s*\{([^}]+)\}\s*=\s*ctx\b/g)) {
    const body = destructured[1] ?? ''
    for (const part of body.split(',')) {
      const name = part.split(':')[0]?.trim()
      if (name && /^[A-Za-z_$][\w$]*$/.test(name) && !CTX_METHODS.has(name)) out.push(name)
    }
  }
  return out
}

export async function readManifest(pluginDir: string): Promise<PluginManifest> {
  const pkgPath = path.join(pluginDir, 'package.json')
  if (!fileExists(pkgPath)) {
    return {
      name: path.basename(pluginDir),
      version: '0.0.0',
      path: pluginDir,
    }
  }
  const raw = await readJson<Record<string, unknown>>(pkgPath)
  return {
    name: String(raw.name ?? path.basename(pluginDir)),
    version: String(raw.version ?? '0.0.0'),
    description: typeof raw.description === 'string' ? raw.description : undefined,
    path: pluginDir,
    main: typeof raw.main === 'string' ? raw.main : undefined,
    module: typeof raw.module === 'string' ? raw.module : undefined,
    exports: raw.exports,
    dsh: typeof raw.dsh === 'object' && raw.dsh ? (raw.dsh as PluginManifest['dsh']) : undefined,
    dependencies:
      typeof raw.dependencies === 'object' && raw.dependencies
        ? (raw.dependencies as Record<string, string>)
        : undefined,
    peerDependencies:
      typeof raw.peerDependencies === 'object' && raw.peerDependencies
        ? (raw.peerDependencies as Record<string, string>)
        : undefined,
    engines:
      typeof raw.engines === 'object' && raw.engines
        ? (raw.engines as Record<string, string>)
        : undefined,
  }
}

function findEntry(manifest: PluginManifest, pluginDir: string): string | undefined {
  const candidates = [
    manifest.main,
    manifest.module,
    'src/index.ts',
    'src/index.tsx',
    'src/index.js',
    'index.ts',
    'index.tsx',
    'index.js',
    'dist/index.js',
  ].filter(Boolean) as string[]
  for (const candidate of candidates) {
    const absolute = path.resolve(pluginDir, candidate)
    if (fileExists(absolute)) return absolute
  }
  return undefined
}

export async function analyzePlugin(pluginDir: string): Promise<PluginAnalysis> {
  const root = path.resolve(pluginDir)
  const manifest = await readManifest(root)
  const warnings: string[] = []

  const files = await fg(
    [
      'src/**/*.{ts,tsx,js,jsx,mjs,cjs}',
      'lib/**/*.{ts,tsx,js,jsx,mjs,cjs}',
      'dist/**/*.{ts,tsx,js,jsx,mjs,cjs}',
      '*.{ts,tsx,js,jsx,mjs,cjs}',
    ],
    {
      cwd: root,
      onlyFiles: true,
      absolute: true,
      // `dist/` is scanned on purpose: published plugins ship only built files.
      ignore: ['**/node_modules/**', '**/.git/**', '**/coverage/**'],
    },
  )

  const tools: Array<{ name: string; file: string; line: number }> = []
  const commands: Array<{ name: string; file: string; line: number }> = []
  const events: Array<{ name: string; file: string; line: number }> = []
  const services: Array<{ name: string; file: string; line: number }> = []
  const ui: Array<{ name: string; file: string; line: number }> = []
  const imports: string[] = []
  const injections: string[] = []
  const pluginDeps: string[] = []
  const usedServices: string[] = []
  const spawns: SpawnSite[] = []
  const envReads: string[] = []
  const leakRisks: LeakRisk[] = []
  let pluginName: string | undefined

  for (const absolute of files) {
    let content = ''
    try {
      content = await readFile(absolute, 'utf8')
    } catch {
      continue
    }
    if (content.length > 2_000_000) {
      warnings.push(`跳过超大文件：${toPosix(path.relative(root, absolute))}`)
      continue
    }
    const rel = toPosix(path.relative(root, absolute))

    // `ctx.tools.register(...)` 和 `const tools = ctx.tools; tools.register(...)` 都算。
    for (const call of matches(/\btools\.register\s*\(/g, content, 0)) {
      const name = nearbyName(content, call.index)
      if (name) tools.push({ name, file: rel, line: call.line })
    }
    for (const call of matches(/defineTool\s*\(\s*\{/g, content, 0)) {
      const name = nearbyName(content, call.index)
      if (name) tools.push({ name, file: rel, line: call.line })
    }

    for (const m of matches(/ctx\.(?:command|commands\.register)\s*\(\s*['"`]([^'"`]+)['"`]/g, content)) {
      commands.push({ name: m.value, file: rel, line: m.line })
    }
    for (const m of matches(/ctx\.command\s*\(\s*\{[\s\S]{0,300}?name\s*:\s*['"`]([^'"`]+)['"`]/g, content)) {
      commands.push({ name: m.value, file: rel, line: m.line })
    }
    // `ctx.commands.register({ name: 'x' })`：与 tools.register 同一套对象写法。
    for (const m of matches(/ctx\.commands\.register\s*\(\s*\{[\s\S]{0,300}?name\s*:\s*['"`]([^'"`]+)['"`]/g, content)) {
      commands.push({ name: m.value, file: rel, line: m.line })
    }

    // AST 能解析常量/拼接事件名，比正则多覆盖 `ctx.on(CONST, ...)`。
    const ast = analyzeAst(content, rel)
    const astEvents = new Set(ast.events.map((event) => event.name))
    for (const m of matches(/ctx\.on(?:ce)?\s*\(\s*['"`]([^'"`]+)['"`]/g, content)) {
      events.push({ name: m.value, file: rel, line: m.line })
    }
    for (const event of ast.events) {
      if (astEvents.has(event.name) && !events.some((item) => item.name === event.name && item.file === rel)) {
        events.push({ name: event.name, file: rel, line: event.line })
      }
    }

    for (const m of matches(/ctx\.(?:provide|set)\s*\(\s*['"`]([^'"`]+)['"`]/g, content)) {
      services.push({ name: m.value, file: rel, line: m.line })
    }

    for (const m of matches(/ctx\.slots\.register\s*\(\s*\{[\s\S]{0,400}?name\s*:\s*['"`]([^'"`]+)['"`]/g, content)) {
      ui.push({ name: m.value, file: rel, line: m.line })
    }

    // `inject` in the browser half declares client services, which the host
    // profile does not provide; checking it against host providers is noise.
    if (!isClientHalf(rel)) {
      for (const name of scanInject(content)) injections.push(name)
    }
    for (const m of matches(/ctx\.plugin\s*\(\s*['"`]([^'"`]+)['"`]/g, content)) {
      pluginDeps.push(m.value)
    }
    for (const imp of scanImports(content)) imports.push(imp)
    for (const used of scanUsedServices(content)) usedServices.push(used)
    // 环境变量读取：`process.env.KEY` 和 `process.env['KEY']` 都算。
    for (const m of matches(/process\.env\.([A-Za-z_][A-Za-z0-9_]*)/g, content)) {
      envReads.push(m.value)
    }
    for (const m of matches(/process\.env\[\s*['"]([^'"]+)['"]\s*\]/g, content)) {
      envReads.push(m.value)
    }
    // AST 优先：能排除 `regex.exec()`、按作用域识别清理、识别 { once } / AbortSignal。
    // 解析失败（例如只发布了压缩产物）时才退回正则。
    const astOk = !ast.failed
    if (astOk) {
      for (const spawn of ast.spawns) spawns.push(spawn)
    } else {
      for (const spawn of scanSpawns(content, rel)) spawns.push(spawn)
    }

    // The client half runs in the browser and has no Cordis fiber to unload;
    // its timers/listeners belong to the page, not to a server plugin. Scanning
    // it for server-side leaks produces noise, so only the host half counts.
    if (!isClientHalf(rel)) {
      if (astOk) {
        for (const risk of ast.leakRisks) leakRisks.push(risk)
      } else {
        for (const risk of scanLeakRisks(content, rel)) leakRisks.push(risk)
      }
    }
  }

  const entry = findEntry(manifest, root)

  // Cordis labels the fiber with the entry module's exported `name`; a client
  // half may export its own name, so only the entry file is authoritative.
  if (entry) {
    try {
      pluginName = scanPluginName(await readFile(entry, 'utf8'))
    } catch {
      pluginName = undefined
    }
  }
  if (!entry) warnings.push('未找到入口文件（main/module/src/index）')
  if (!manifest.dsh) warnings.push('package.json 缺少 dsh 字段；DSH 可能不会把它识别为插件')
  // A published plugin ships only `lib/`; scanning that is fine, so say which
  // files were used instead of warning about missing `src/`.
  if (!files.length) {
    warnings.push('没有找到可扫描的源码文件（插件可能只发布了构建产物）')
  }

  const uniqTools = unique(tools.map((t) => t.name))
  const uniqCommands = unique(commands.map((c) => c.name))
  const uniqEvents = unique(events.map((e) => e.name))
  const uniqServices = unique(services.map((s) => s.name))
  const uniqUi = unique(ui.map((u) => u.name))
  const uniqInjections = unique(injections)
  const uniqUsed = unique(usedServices)
  const pluginId = nodeId('plugin', manifest.name)

  const builder = new GraphBuilder()
  builder.addNode({
    id: pluginId,
    kind: 'plugin',
    name: manifest.name,
    plugin: manifest.name,
    meta: { version: manifest.version, path: toPosix(root) },
  })

  for (const tool of tools) {
    const id = nodeId('tool', tool.name)
    builder.addNode({ id, kind: 'tool', name: tool.name, plugin: manifest.name, file: tool.file, line: tool.line })
    builder.addEdge(pluginId, id, 'registers')
  }
  for (const command of commands) {
    const id = nodeId('command', command.name)
    builder.addNode({ id, kind: 'command', name: command.name, plugin: manifest.name, file: command.file, line: command.line })
    builder.addEdge(pluginId, id, 'registers')
  }
  for (const event of events) {
    const id = nodeId('event', event.name)
    builder.addNode({ id, kind: 'event', name: event.name, plugin: manifest.name, file: event.file, line: event.line })
    builder.addEdge(pluginId, id, 'subscribes')
  }
  for (const service of services) {
    const id = nodeId('service', service.name)
    builder.addNode({ id, kind: 'service', name: service.name, plugin: manifest.name, file: service.file, line: service.line })
    builder.addEdge(pluginId, id, 'provides')
  }
  for (const dep of uniqInjections) {
    const id = nodeId('service', dep)
    builder.addNode({ id, kind: 'service', name: dep, meta: { external: !uniqServices.includes(dep) } })
    builder.addEdge(pluginId, id, 'dependsOn')
  }
  for (const dep of unique(pluginDeps)) {
    const id = nodeId('plugin', dep)
    builder.addNode({ id, kind: 'plugin', name: dep })
    builder.addEdge(pluginId, id, 'dependsOn')
  }
  for (const uiName of uniqUi) {
    const id = nodeId('ui', uiName)
    builder.addNode({ id, kind: 'ui', name: uiName, plugin: manifest.name })
    builder.addEdge(pluginId, id, 'registers')
  }
  if (manifest.dsh?.client) {
    const id = nodeId('ui', 'client')
    builder.addNode({ id, kind: 'ui', name: 'client', plugin: manifest.name, meta: { path: manifest.dsh.client } })
    builder.addEdge(pluginId, id, 'registers')
  }

  return {
    manifest,
    graph: builder.build(),
    files: files.map((f) => toPosix(path.relative(root, f))),
    imports: unique(imports),
    injections: uniqInjections,
    provided: uniqServices,
    registrations: {
      tools: uniqTools,
      commands: uniqCommands,
      events: uniqEvents,
      services: uniqServices,
      ui: uniqUi,
    },
    spawns,
    leakRisks,
    envReads: [...new Set(envReads)],
    usedServices: uniqUsed,
    pluginName,
    entry,
    warnings,
  }
}

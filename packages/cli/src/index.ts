import { createRequire } from 'node:module'
import { Command } from 'commander'
import { badgeCommand } from './commands/badge.js'
import { checkCommand } from './commands/check.js'
import { composeCommand } from './commands/compose.js'
import { composeDiffCommand } from './commands/compose-diff.js'
import { composeRecommendCommand } from './commands/compose-recommend.js'
import { policyShowCommand, policyValidateCommand } from './commands/policy.js'
import { verifyReportCommand } from './commands/verify-report.js'
import { runComposeWorker } from './lib/compose-worker.js'
import { initCommand } from './commands/init.js'
import { devCommand } from './commands/dev.js'
import { contractCommand } from './commands/contract.js'
import { publishCheckCommand } from './commands/publish-check.js'
import {
  trustAddCommand,
  trustListCommand,
  trustRemoveCommand,
} from './commands/trust.js'
import { doctorCommand } from './commands/doctor.js'
import { inspectCommand } from './commands/inspect.js'
import { matrixCommand } from './commands/matrix.js'
import { profileCommand } from './commands/profile.js'
import {
  registryAuthorizeCommand,
  registryListCommand,
  registryPublishCommand,
} from './commands/registry.js'
import { reportCommand } from './commands/report.js'
import { sandboxDoctorCommand } from './commands/sandbox.js'
import { scanCommand } from './commands/scan.js'
import { testCommand } from './commands/test.js'

// 版本号从 package.json 读，避免发版时忘记同步常量（0.1.1 曾因此显示 0.1.0）。
const require = createRequire(import.meta.url)
const cliPackage = require('../package.json') as { version: string }

const program = new Command()

program
  .name('dshq')
  .description(
    'DSHQ — DSH plugin quality platform: doctor, test, compose, inspect, profile, certify',
  )
  .version(cliPackage.version)

program
  .command('doctor')
  .description('diagnose a plugin: graph, effects, lifecycle, compatibility')
  .option('-p, --plugin <path>', 'plugin directory', '.')
  .option('--profile <name>', 'DSH profile name', 'web')
  .option('--json', 'print the report as JSON')
  .option('--out <file>', 'write report JSON to a file')
  .option('--no-runtime', 'skip runtime simulation')
  .option('--runtime-mode <mode>', 'mock | auto | dsh', 'mock')
  .option('--real', 'use a real DSH process (installs @deepseek-ai/dsh into the cache if needed)')
  .option('--dsh-bin <path>', 'path to @deepseek-ai/dsh/lib/bin.js')
  .option('--dsh-command <path>', 'a dsh executable (e.g. the desktop app dsh.cmd)')
  .option('--dsh-cache <dir>', 'cache directory for DSH installs')
  .option('--keep-temp', 'keep the temporary DSH home for debugging (auto-cleaned after 24h)')
  .option('--timeout <ms>', 'real DSH boot timeout in milliseconds', '60000')
  .option('--strict', 'treat inferred findings more strictly')
  .option('--allow-network', 'allow plugin network / child process usage')
  .option('--allow-untested', 'allow a clean badge without a version matrix')
  .option('--matrix <versions>', 'comma separated DSH versions, e.g. 0.2.3,0.3.0')
  .option('--scenario <glob>', 'scenario YAML glob')
  .option('--dsh-version <version>', 'label the DSH version in the report')
  .option('--sandbox', 'alias for --isolation auto (Docker → WSL2 → best-effort)')
  .option('--isolation <mode>', 'auto | docker | wsl | best-effort (default: auto)')
  .option(
    '--profile-template <name>',
    'DSH profile template for the real run: web | headless | acp | sdk | sdk-minimal (default: pick by inject)',
  )
  .option(
    '--accept <rule:target>',
    'accept a finding for this run (repeatable), e.g. security/no-unsafe-spawn:lib/agy.js',
    (value: string, list: string[] = []) => [...list, value],
  )
  .action((options) => void doctorCommand(options))

program
  .command('sandbox')
  .description('run the real DSH runtime inside a sandbox (Docker / WSL2)')
  .command('doctor')
  .description('detect which sandbox backend is available')
  .option('--json', 'print JSON')
  .option('--timeout <ms>', 'timeout')
  .action((options) => void sandboxDoctorCommand(options))

program
  .command('scan')
  .description('list the third-party plugins installed in a DSH profile')
  .option('--home <dir>', 'DSH home (default: $DSH_HOME or ~/.dsh)')
  .option('--profile <name>', 'profile name', 'desktop')
  .option('--list-profiles', 'list profile names instead')
  .option('--include-core', 'include @deepseek-ai/* packages')
  .option('--json', 'print JSON')
  .option('--out <file>', 'write the scan result to a file')
  .action((options) => void scanCommand(options))

program
  .command('check')
  .description('scan a DSH profile and run doctor on every installed plugin')
  .option('--home <dir>', 'DSH home (default: $DSH_HOME or ~/.dsh)')
  .option('--profile <name>', 'profile name', 'desktop')
  .option('--real', 'use a real DSH process')
  .option('--runtime-mode <mode>', 'mock | auto | dsh', 'mock')
  .option('--dsh-command <path>', 'a dsh executable (e.g. the desktop app dsh.cmd)')
  .option('--dsh-bin <path>', 'path to @deepseek-ai/dsh/lib/bin.js')
  .option('--dsh-cache <dir>', 'cache directory for DSH installs')
  .option('--keep-temp', 'keep temporary DSH homes for debugging (auto-cleaned after 24h)')
  .option('--timeout <ms>', 'real DSH boot timeout in milliseconds', '60000')
  .option('--matrix <versions>', 'comma separated DSH versions')
  .option('--sandbox', 'alias for --isolation auto (Docker → WSL2 → best-effort)')
  .option('--isolation <mode>', 'auto | docker | wsl | best-effort (default: auto)')
  .option('--allow-untested', 'allow a clean badge without a version matrix')
  .option('--strict', 'treat inferred findings more strictly')
  .option('--allow-network', 'allow plugin network / child process usage')
  .option('--include-core', 'include @deepseek-ai/* packages')
  .option('--fail-on <level>', 'error | warning | never', 'error')
  .option('--json', 'print all reports as JSON')
  .option('--out <file>', 'write all reports to a file')
  .action((options) => void checkCommand(options))

program
  .command('test')
  .description('run scenario YAML files against a plugin')
  .option('-p, --plugin <path>', 'plugin directory', '.')
  .option('-s, --scenario <glob>', 'scenario YAML glob', 'scenarios/*.yaml')
  .option('--json', 'print results as JSON')
  .action((options) => void testCommand(options))

program
  .command('matrix')
  .description('run a plugin against multiple DSH versions')
  .option('-p, --plugin <path>', 'plugin directory', '.')
  .option('--dsh <versions>', 'comma separated DSH versions')
  .option('--real', 'run each version as a real DSH process (installs each version)')
  .option('--runtime-mode <mode>', 'mock | auto | dsh', 'mock')
  .option('--dsh-bin <path>', 'path to @deepseek-ai/dsh/lib/bin.js')
  .option('--dsh-command <path>', 'a dsh executable (e.g. the desktop app dsh.cmd)')
  .option('--dsh-cache <dir>', 'cache directory for DSH installs')
  .option('--keep-temp', 'keep temporary DSH homes for debugging (auto-cleaned after 24h)')
  .option('--timeout <ms>', 'real DSH boot timeout in milliseconds', '60000')
  .option('--sandbox', 'alias for --isolation auto (Docker → WSL2 → best-effort)')
  .option('--isolation <mode>', 'auto | docker | wsl | best-effort (default: auto)')
  .option('--json', 'print matrix as JSON')
  .option('--out <file>', 'write report JSON to a file')
  .action((options) => void matrixCommand(options))

program
  .command('init')
  .description('scaffold a DSH plugin that passes doctor and contract tests')
  .argument('[dir]', 'target directory', '.')
  .option('--force', 'write into a non-empty directory')
  .option('--name <name>', 'package name (default: directory name)')
  .action((dir, options) => void initCommand(dir, options))

program
  .command('dev')
  .description('watch a plugin and re-run doctor on every save')
  .option('-p, --plugin <path>', 'plugin directory', '.')
  .option('--debounce <ms>', 'debounce interval in milliseconds', '350')
  .action((options) => void devCommand(options))

program
  .command('test:contract')
  .description('check the minimum DSH plugin contract (manifest, apply, unload, duplicates)')
  .option('-p, --plugin <path>', 'plugin directory', '.')
  .option('--json', 'print checks as JSON')
  .action((options) => void contractCommand(options))

program
  .command('publish:check')
  .description('one command to decide whether a plugin is ready to publish')
  .option('-p, --plugin <path>', 'plugin directory', '.')
  .option('--require-matrix', 'also require at least one matrix version')
  .option('--json', 'print checks as JSON')
  .action((options) => void publishCheckCommand(options))

program
  .command('compose')
  .description('test a set of plugins together: static surfaces, mock, or a real DSH process')
  .argument('[dirs...]', 'plugin directories, npm:pkg@ver, gh:owner/repo#ref, or .tgz sources')
  .option('--from-profile <name>', 'compose every third-party plugin installed in a DSH profile')
  .option('--home <dir>', 'DSH home for --from-profile (default: $DSH_HOME or ~/.dsh)')
  .option('--include-core', 'include @deepseek-ai/* packages (not recommended)')
  .option('--dry-run', 'static only: compare declared registration surfaces (no plugin code runs)')
  .option('--mode <mode>', 'static | mock | real（默认 mock；远程源默认 static）')
  .option('--json', 'print the composition report as JSON')
  .option('--out <file>', 'write composition report JSON to a file')
  .option('--minimize', 'shrink a failing set to its minimal failing subset (default: mock only)')
  .option('--no-minimize', 'do not shrink a failing set to its minimal failing subset')
  .option('--grow', 'greedily find a passing subset (minimum viable set)')
  .option('--timeout <ms>', 'real DSH boot timeout in milliseconds', '120000')
  .option('--dsh-bin <path>', 'path to @deepseek-ai/dsh/lib/bin.js')
  .option('--dsh-command <path>', 'a dsh executable (e.g. the desktop app dsh.cmd)')
  .option('--dsh-cache <dir>', 'cache directory for DSH installs')
  .option('--keep-temp', 'keep temporary DSH homes for debugging (auto-cleaned after 24h)')
  .option('--sandbox', 'alias for --isolation auto (Docker → WSL2+bwrap；远程源无后端则拒绝)')
  .option('--isolation <mode>', 'auto | docker | wsl | best-effort | none (default: auto)')
  .option('--dsh-version <version>', 'target DSH version to install in the sandbox (e.g. the desktop app version)')
  .option('--dsh <versions>', 'comma separated DSH versions or dist-tags for a real-mode matrix, e.g. latest,alpha')
  .option('--allow-network', 'allow plugin network / child process usage')
  .option('--allow-degraded', 'allow remote plugins to run on the host (interactive confirmation)')
  .option('--yes-i-understand', 'non-interactive opt-in for --allow-degraded (CI only)')
  .option('--out-dir <dir>', 'write one report per DSH version plus compose.json')
  .option('--badge', 'write compose-badge.svg next to --out')
  .option('--check', 'CI gate: exit non-zero unless the composition passes')
  .option('--policy <file>', 'policy file (default: ./dshq.policy.json when present)')
  .option('--policy-preset <name>', 'strict | balanced | permissive')
  .option('--reproduce <report>', 're-run using the inputs recorded in a previous report')
  .option('--chunk <n>', 'split a large composition into batches of N plugins')
  .option('--profile-scan', 'compose every third-party plugin in the local web profile')
  .option('--trust-file <file>', 'trust store file (default: ~/.dshq/trust.json)')
  .option('--no-audit', 'do not append to ~/.dshq/audit/compose.jsonl')
  .option('--sign <key>', 'sign the --out report with an Ed25519 private key (PEM)')
  .option('--publish <registry>', 'publish the composition report to a registry and print share/badge URLs')
  .option('--no-cache', 'do not reuse cached composition results')
  .option('--cache-dir <dir>', 'composition cache directory (default: ~/.dshq/cache/compose)')
  .option('--concurrency <n>', 'run up to N DSH versions in parallel (default: 1)', '1')
  .option('--registry-token <token>', 'registry bearer token (default: $DSHQ_REGISTRY_TOKEN)')
  .action((dirs, options) => void composeCommand(dirs, options))

const policy = program.command('policy').description('inspect and validate compose policies')

policy
  .command('show')
  .description('show the effective policy and where it came from')
  .option('--preset <name>', 'strict | balanced | permissive')
  .option('--project <file>', 'project policy file')
  .option('--user <file>', 'user policy file')
  .option('--json', 'print policy and sources as JSON')
  .action((options) => void policyShowCommand(options))

policy
  .command('validate')
  .description('validate a policy file')
  .argument('[file]', 'policy file (default: ./dshq.policy.json)')
  .option('--json', 'print the result as JSON')
  .action((file, options) => void policyValidateCommand(file, options))

const trust = program.command('trust').description('review remote plugin sources')

trust
  .command('add')
  .description('trust a source spec + content digest')
  .argument('<spec>', 'npm:pkg@ver, gh:owner/repo#ref, or a .tgz path')
  .option('--digest <sha256>', 'content digest (computed when omitted)')
  .option('--note <text>', 'why this source is trusted')
  .option('--file <path>', 'trust store file')
  .option('--json', 'print the updated store')
  .action((spec, options) => void trustAddCommand(spec, options))

trust
  .command('list')
  .description('list trusted sources')
  .option('--file <path>', 'trust store file')
  .option('--json', 'print the store as JSON')
  .action((options) => void trustListCommand(options))

trust
  .command('remove')
  .description('remove a trusted source')
  .argument('<spec>')
  .option('--file <path>', 'trust store file')
  .option('--json', 'print the updated store')
  .action((spec, options) => void trustRemoveCommand(spec, options))

program
  .command('compose-worker')
  .description('(internal) run one composition job and stream JSONL progress on stdout')
  .argument('<request>', 'JSON encoded ComposeRequest')
  .action((request) => void runComposeWorker(JSON.parse(request)))

program
  .command('cache')
  .description('inspect or clear the composition result cache')
  .command('clear')
  .description('delete cached composition results')
  .option('--dir <dir>', 'cache directory')
  .option('--json', 'print the number of removed entries as JSON')
  .action(async (options) => {
    const { clearComposeCache, defaultComposeCacheDir } = await import('@dshq/core')
    const removed = await clearComposeCache(options.dir ?? defaultComposeCacheDir())
    console.log(options.json ? JSON.stringify({ removed }) : `cleared ${removed} cached composition(s)`)
  })

program
  .command('verify-report')
  .description('verify a composition report hash and compare its environment with this machine')
  .argument('<report>', 'composition report JSON')
  .option('--hash-only', 'only verify the content hash')
  .option('--json', 'print the result as JSON')
  .action((file, options) => void verifyReportCommand(file, options))

program
  .command('compose-recommend')
  .description('find verified combinations containing the given plugins')
  .option('--plugins <names>', 'comma separated plugin names')
  .option('--registry <url>', 'registry URL', 'http://127.0.0.1:4323')
  .option('--token <token>', 'registry read token (default: $DSHQ_REGISTRY_TOKEN)')
  .option('--limit <n>', 'number of results', '5')
  .option('--json', 'print results as JSON')
  .action((options) => void composeRecommendCommand(options))

program
  .command('compose-diff')
  .description('compare two composition reports and highlight regressions')
  .argument('<before>', 'earlier compose report JSON')
  .argument('<after>', 'later compose report JSON')
  .option('--json', 'print the diff as JSON')
  .option('--check', 'exit non-zero when something regressed')
  .action((before, after, options) => void composeDiffCommand(before, after, options))

program
  .command('profile')
  .description('aggregate trace spans from a report')
  .option('-r, --report <file>', 'report JSON')
  .option('--top <n>', 'number of buckets', '20')
  .option('--json', 'print buckets as JSON')
  .action((options) => void profileCommand(options))

program
  .command('report')
  .description('render a standalone HTML report')
  .option('-r, --report <file>', 'report JSON')
  .option('-o, --out <file>', 'output HTML')
  .action((options) => void reportCommand(options))

program
  .command('badge')
  .description('print a hosted badge URL, or render an SVG when there is no registry')
  .option('-r, --report <file>', 'report JSON')
  .option('-o, --out <file>', 'output SVG (only used without a registry)')
  .option('--registry <url>', 'registry base URL; prints its hosted badge address')
  .action((options) => void badgeCommand(options))

program
  .command('inspect')
  .description('open the dshq console; without --report it scans a live DSH profile')
  .option('-r, --report <file>', 'serve this report JSON instead of scanning')
  .option('--home <dir>', 'DSH home (default: $DSH_HOME or ~/.dsh)')
  .option('--profile <name>', 'profile to scan', 'desktop')
  .option('--real', 'use a real DSH process (default for the live console)')
  .option('--runtime-mode <mode>', 'mock | auto | dsh', 'dsh')
  .option('--matrix <versions>', 'comma separated DSH versions for the live matrix')
  .option('--sandbox', 'alias for --isolation auto (Docker → WSL2 → best-effort)')
  .option('--isolation <mode>', 'auto | docker | wsl | best-effort (default: auto)')
  .option('--scenario <pattern>', 'real scenario YAML pattern for tool-call smoke tests')
  .option('--dsh-command <path>', 'a dsh executable (e.g. the desktop app dsh.cmd)')
  .option('--dsh-bin <path>', 'path to @deepseek-ai/dsh/lib/bin.js')
  .option('--dsh-cache <dir>', 'cache directory for DSH installs')
  .option('--keep-temp', 'keep temporary DSH homes for debugging (auto-cleaned after 24h)')
  .option('--timeout <ms>', 'real DSH boot timeout in milliseconds', '60000')
  .option('--strict', 'treat inferred findings more strictly')
  .option('--allow-network', 'allow plugin network / child process usage')
  .option('--port <port>', 'port', '4322')
  .option('--no-open', 'do not open the browser')
  .action((options) => void inspectCommand(options))

const registry = program.command('registry').description('talk to a dshq registry')

registry
  .command('publish')
  .description('publish a report to a registry')
  .option('-r, --report <file>', 'report JSON')
  .option('-u, --url <url>', 'registry URL', 'http://127.0.0.1:4323')
  .option('-t, --token <token>', 'bearer token')
  .action((options) => void registryPublishCommand(options))

registry
  .command('authorize')
  .description('ask the registry whether an action is allowed by policy')
  .option('-a, --action <action>', 'publish | deploy | run-real', 'deploy')
  .option('-e, --environment <name>', 'target environment, e.g. production')
  .option('-p, --plugin <name>', 'plugin name')
  .option('--score <score>', 'report score')
  .option('--badge <badge>', 'clean | warning | broken')
  .option('-u, --url <url>', 'registry URL', 'http://127.0.0.1:4323')
  .option('-t, --token <token>', 'bearer token')
  .option('--json', 'print JSON')
  .action((options) => void registryAuthorizeCommand(options))

registry
  .command('list')
  .description('list plugins in a registry')
  .option('-u, --url <url>', 'registry URL', 'http://127.0.0.1:4323')
  .option('--json', 'print JSON')
  .action((options) => void registryListCommand(options))

program.parseAsync(process.argv).catch((error) => {
  console.error(error)
  process.exit(1)
})

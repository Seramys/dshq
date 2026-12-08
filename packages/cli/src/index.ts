import { createRequire } from 'node:module'
import { Command } from 'commander'
import { badgeCommand } from './commands/badge.js'
import { checkCommand } from './commands/check.js'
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
  .description('DSHQ — DSH plugin quality platform: doctor, test, inspect, profile, certify')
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
  .option('--keep-temp', 'keep the temporary DSH home for debugging')
  .option('--timeout <ms>', 'real DSH boot timeout in milliseconds', '60000')
  .option('--strict', 'treat inferred findings more strictly')
  .option('--allow-network', 'allow plugin network / child process usage')
  .option('--allow-untested', 'allow a clean badge without a version matrix')
  .option('--matrix <versions>', 'comma separated DSH versions, e.g. 0.2.3,0.3.0')
  .option('--scenario <glob>', 'scenario YAML glob')
  .option('--dsh-version <version>', 'label the DSH version in the report')
  .option('--sandbox', 'run the real DSH runtime inside a container (Docker/Podman)')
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
  .option('--keep-temp', 'keep temporary DSH homes for debugging')
  .option('--timeout <ms>', 'real DSH boot timeout in milliseconds', '60000')
  .option('--matrix <versions>', 'comma separated DSH versions')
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
  .option('--keep-temp', 'keep temporary DSH homes for debugging')
  .option('--timeout <ms>', 'real DSH boot timeout in milliseconds', '60000')
  .option('--json', 'print matrix as JSON')
  .option('--out <file>', 'write report JSON to a file')
  .action((options) => void matrixCommand(options))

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
  .option('--scenario <pattern>', 'real scenario YAML pattern for tool-call smoke tests')
  .option('--dsh-command <path>', 'a dsh executable (e.g. the desktop app dsh.cmd)')
  .option('--dsh-bin <path>', 'path to @deepseek-ai/dsh/lib/bin.js')
  .option('--dsh-cache <dir>', 'cache directory for DSH installs')
  .option('--keep-temp', 'keep temporary DSH homes for debugging')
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

/**
 * Capture high-resolution README screenshots from the running web console.
 *
 * Usage:
 *   1. npm run dev:web   (http://127.0.0.1:4321)
 *   2. node scripts/capture-readme.mjs
 *
 * Requires Google Chrome and Node 22+ (global WebSocket). Outputs 2x PNGs into assets/readme/.
 */
import { spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const PORT = 9333
const BASE = process.env.DSHQ_WEB || 'http://127.0.0.1:4321'
const OUT = join(process.cwd(), 'assets', 'readme')
const VIEWPORT = { width: 1440, height: 900 }
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const clickTab = (label) => `(() => {
  const tab = [...document.querySelectorAll('[role="tab"]')].find((node) => node.textContent.includes(${JSON.stringify(label)}));
  tab?.click();
  return tab?.textContent ?? 'missing';
})()`

const shots = [
  { name: 'console-overview', url: `${BASE}/#/overview` },
  { name: 'console-plugins', url: `${BASE}/#/plugins` },
  { name: 'console-plugin-detail', url: `${BASE}/#/plugins/rep_clean_demo` },
  { name: 'console-graph', url: `${BASE}/#/plugins/rep_clean_demo`, after: clickTab('依赖图') },
  { name: 'console-effects', url: `${BASE}/#/plugins/rep_clean_demo`, after: clickTab('副作用') },
  { name: 'console-matrix', url: `${BASE}/#/matrix` },
  { name: 'console-registry', url: `${BASE}/#/registry` },
  { name: 'console-enterprise', url: `${BASE}/#/enterprise` },
]

mkdirSync(OUT, { recursive: true })
const profileDir = mkdtempSync(join(tmpdir(), 'dshq-readme-'))
const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    `--remote-debugging-port=${PORT}`,
    `--window-size=${VIEWPORT.width},${VIEWPORT.height}`,
    `--user-data-dir=${profileDir}`,
    'about:blank',
  ],
  { stdio: 'ignore' },
)

async function waitForDevtools() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json`)
      if (res.ok) return res.json()
    } catch {
      // still starting
    }
    await sleep(250)
  }
  throw new Error('Chrome DevTools endpoint did not start')
}

function connect(url) {
  const ws = new WebSocket(url)
  let nextId = 0
  const pending = new Map()
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data)
    if (message.id && pending.has(message.id)) {
      pending.get(message.id)(message)
      pending.delete(message.id)
    }
  })
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const id = ++nextId
      pending.set(id, resolve)
      ws.send(JSON.stringify({ id, method, params }))
    })
  const opened = new Promise((resolve) => ws.addEventListener('open', resolve, { once: true }))
  return { ws, send, opened }
}

try {
  const targets = await waitForDevtools()
  const page = targets.find((target) => target.type === 'page')
  if (!page) throw new Error('No page target found')
  const { ws, send, opened } = connect(page.webSocketDebuggerUrl)
  await opened
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', {
    width: VIEWPORT.width,
    height: VIEWPORT.height,
    deviceScaleFactor: 2,
    mobile: false,
  })
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `try { localStorage.setItem('dshq.reduceMotion', '1') } catch {}`,
  })

  for (const shot of shots) {
    process.stdout.write(`capture ${shot.name} ... `)
    await send('Page.navigate', { url: shot.url })
    await sleep(2400)
    if (shot.after) {
      await send('Runtime.evaluate', { expression: shot.after, awaitPromise: true })
      await sleep(1000)
    }
    const { result } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
    writeFileSync(join(OUT, `${shot.name}.png`), Buffer.from(result.data, 'base64'))
    console.log('ok')
  }
  ws.close()
} finally {
  chrome.kill()
  await sleep(500)
  try {
    rmSync(profileDir, { recursive: true, force: true })
  } catch {
    // Chrome may still hold the folder; harmless.
  }
}

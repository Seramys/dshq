/**
 * 深色模式逐像素视觉回归。
 *
 *   node scripts/visual-regression.mjs [--update] [--url http://127.0.0.1:4322] [--dark|--light|--both]
 *
 * 用本机 Chrome 的无头模式对每个页面截图，和 scripts/visual-baselines/ 下的基线做
 * 逐像素比较。超过容差的像素比例会失败并写出差异图，便于人工确认。
 * 基线缺失时（或 --update）会写入新基线。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { inflateSync } from 'node:zlib'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const baselineDir = path.join(here, 'visual-baselines')
const diffDir = path.join(here, 'visual-diffs')

const args = process.argv.slice(2)
const update = args.includes('--update')
const modeArg = args.includes('--dark') ? 'dark' : args.includes('--light') ? 'light' : 'both'
const urlArgIndex = args.indexOf('--url')
const baseUrl = urlArgIndex >= 0 ? args[urlArgIndex + 1] : 'http://127.0.0.1:4322'
const CHROME =
  process.env.CHROME_PATH ??
  [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].find((candidate) => existsSync(candidate))

if (!CHROME) {
  console.error('找不到 Chrome/Edge，可用 CHROME_PATH 指定可执行文件')
  process.exit(2)
}

// 每个目标 = 一个 hash + 可选视口/交互；覆盖主页面、详情页、弹窗和移动端。
const PAGES = [
  { name: 'overview', hash: '#/overview' },
  { name: 'plugins', hash: '#/plugins' },
  { name: 'matrix', hash: '#/matrix' },
  { name: 'registry', hash: '#/registry' },
  { name: 'enterprise', hash: '#/enterprise' },
  { name: 'settings', hash: '#/settings' },
  { name: 'detail', hash: '#/plugins/%40dshq%2Fdsh-plugin' },
  { name: 'palette', hash: '#/overview', palette: true },
  { name: 'mobile-overview', hash: '#/overview', width: 375, height: 812 },
  { name: 'mobile-plugins', hash: '#/plugins', width: 375, height: 812 },
  { name: 'mobile-detail', hash: '#/plugins/%40dshq%2Fdsh-plugin', width: 375, height: 812 },
]
const DEFAULT_VIEWPORT = { width: 1440, height: 900 }
const WIDTH = 1440
const HEIGHT = 900
// 允许 0.4% 的像素不同（抗锯齿、字体渲染、时间文本）。
const MAX_DIFF_RATIO = Number(process.env.VISUAL_MAX_DIFF ?? 0.004)
// 含实时扫描进度/列表的页面允许稍大一点的容差（内容本身会变）。
const PAGE_TOLERANCE = {
  plugins: 0.02,
  matrix: 0.02,
  registry: 0.02,
  enterprise: 0.02,
}

const CDP_PORT = Number(process.env.CDP_PORT ?? 9333)
const PROFILE_DIR = path.join(root, 'scripts', 'visual-baselines', '.chrome-profile')
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * 用 Chrome DevTools Protocol 截图：等页面导航完成后再拍，
 * 避免 `--screenshot` 在字体/图表还没稳定时抓到半成品。
 */
async function withCdp(fn) {
  const chrome = spawn(
    CHROME,
    [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      '--disable-extensions',
      '--disable-background-networking',
      '--font-render-hinting=none',
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${PROFILE_DIR}`,
      `--window-size=${WIDTH},${HEIGHT}`,
      'about:blank',
    ],
    { stdio: 'ignore', windowsHide: true },
  )
  try {
    let version
    for (let attempt = 0; attempt < 40; attempt += 1) {
      try {
        version = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`)).json()
        break
      } catch {
        await sleep(250)
      }
    }
    if (!version) throw new Error('Chrome CDP 未就绪')

    const ws = new WebSocket(version.webSocketDebuggerUrl)
    let id = 0
    const pending = new Map()
    ws.onmessage = (event) => {
      const data = JSON.parse(event.data)
      if (data.id && pending.has(data.id)) {
        pending.get(data.id)(data.result ?? data.error)
        pending.delete(data.id)
      }
    }
    const send = (method, params = {}, sessionId) =>
      new Promise((resolve) => {
        const msgId = ++id
        pending.set(msgId, resolve)
        ws.send(JSON.stringify({ id: msgId, method, params, sessionId }))
      })
    await new Promise((resolve) => (ws.onopen = resolve))

    const targetId = (await send('Target.createTarget', { url: 'about:blank' })).targetId
    const sessionId = (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId
    await send('Page.enable', {}, sessionId)
    await send('Emulation.setDeviceMetricsOverride',
      { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, mobile: false }, sessionId)

    await fn({
      async shot(options, legacyFile) {
        const config =
          typeof options === 'string' ? { url: options, file: legacyFile } : options
        const width = config.width ?? DEFAULT_VIEWPORT.width
        const height = config.height ?? DEFAULT_VIEWPORT.height
        await send(
          'Emulation.setDeviceMetricsOverride',
          { width, height, deviceScaleFactor: 1, mobile: width < 768 },
          sessionId,
        )
        await send('Page.navigate', { url: config.url }, sessionId)
        await sleep(Number(process.env.VISUAL_SETTLE_MS ?? 3000))
        if (config.palette) {
          // Ctrl+K 打开命令面板（Windows/Linux）。
          await send(
            'Input.dispatchKeyEvent',
            { type: 'keyDown', modifiers: 2, key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75 },
            sessionId,
          )
          await send(
            'Input.dispatchKeyEvent',
            { type: 'keyUp', modifiers: 2, key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75 },
            sessionId,
          )
          await sleep(600)
        }
        const result = await send(
          'Page.captureScreenshot',
          { format: 'png', captureBeyondViewport: false },
          sessionId,
        )
        writeFileSync(config.file, Buffer.from(result.data, 'base64'))
      },
    })
    ws.close()
  } finally {
    chrome.kill()
    await sleep(300)
  }
}

// ---------- 最小 PNG 解码器（仅支持 Chrome 输出的 8-bit RGB/RGBA，无隔行） ----------
function decodePng(buffer) {
  if (buffer.readUInt32BE(0) !== 0x89504e47) throw new Error('不是 PNG')
  let offset = 8
  let width = 0
  let height = 0
  let bitDepth = 0
  let colorType = 0
  const idat = []
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset)
    const type = buffer.toString('ascii', offset + 4, offset + 8)
    const data = buffer.subarray(offset + 8, offset + 8 + length)
    if (type === 'IHDR') {
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      bitDepth = data[8]
      colorType = data[9]
      if (data[12] !== 0) throw new Error('不支持隔行 PNG')
    } else if (type === 'IDAT') {
      idat.push(data)
    } else if (type === 'IEND') {
      break
    }
    offset += 12 + length
  }
  if (bitDepth !== 8) throw new Error(`不支持 bitDepth=${bitDepth}`)
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : 0
  if (!channels) throw new Error(`不支持 colorType=${colorType}`)
  const raw = inflateSync(Buffer.concat(idat))
  const stride = width * channels
  const out = Buffer.alloc(height * stride)
  let pos = 0
  for (let y = 0; y < height; y += 1) {
    const filter = raw[pos]
    pos += 1
    const rowStart = y * stride
    for (let x = 0; x < stride; x += 1) {
      const value = raw[pos + x]
      const left = x >= channels ? out[rowStart + x - channels] : 0
      const up = y > 0 ? out[rowStart - stride + x] : 0
      const upLeft = y > 0 && x >= channels ? out[rowStart - stride + x - channels] : 0
      let result = value
      switch (filter) {
        case 0:
          break
        case 1:
          result = (value + left) & 0xff
          break
        case 2:
          result = (value + up) & 0xff
          break
        case 3:
          result = (value + ((left + up) >> 1)) & 0xff
          break
        case 4: {
          const p = left + up - upLeft
          const pa = Math.abs(p - left)
          const pb = Math.abs(p - up)
          const pc = Math.abs(p - upLeft)
          const predictor = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft
          result = (value + predictor) & 0xff
          break
        }
        default:
          throw new Error(`未知 PNG 过滤类型 ${filter}`)
      }
      out[rowStart + x] = result
    }
    pos += stride
  }
  return { width, height, channels, data: out }
}

function diffPng(a, b) {
  if (a.width !== b.width || a.height !== b.height) {
    return { ratio: 1, reason: `尺寸不同 ${a.width}x${a.height} vs ${b.width}x${b.height}` }
  }
  const channels = Math.min(a.channels, b.channels)
  const pixels = a.width * a.height
  let changed = 0
  const diff = Buffer.alloc(pixels * 3)
  for (let index = 0; index < pixels; index += 1) {
    const ao = index * a.channels
    const bo = index * b.channels
    let delta = 0
    for (let c = 0; c < 3 && c < channels; c += 1) {
      delta = Math.max(delta, Math.abs(a.data[ao + c] - b.data[bo + c]))
    }
    if (delta > 12) changed += 1
    diff[index * 3] = delta > 12 ? 255 : 0
    diff[index * 3 + 1] = delta > 12 ? 0 : 0
    diff[index * 3 + 2] = delta > 12 ? 0 : 0
  }
  return { ratio: changed / pixels, diff, width: a.width, height: a.height }
}

/** 把差异图写成 PPM（无需 PNG 编码器，方便用看图软件打开）。 */
function writePpm(file, width, height, rgb) {
  const header = Buffer.from(`P6\n${width} ${height}\n255\n`, 'ascii')
  writeFileSync(file, Buffer.concat([header, rgb]))
}

const themes = modeArg === 'both' ? ['light', 'dark'] : [modeArg]
mkdirSync(baselineDir, { recursive: true })
const failures = []

await withCdp(async ({ shot }) => {
  for (const theme of themes) {
    for (const page of PAGES) {
      const name = `${theme}-${page.name}.png`
      const current = path.join(baselineDir, `${name}.current`)
      await shot({
        url: `${baseUrl}/?theme=${theme}&freeze=1${page.hash}`,
        width: page.width ?? DEFAULT_VIEWPORT.width,
        height: page.height ?? DEFAULT_VIEWPORT.height,
        palette: page.palette === true,
        file: current,
      })
      const baseline = path.join(baselineDir, name)
      if (update || !existsSync(baseline)) {
        writeFileSync(baseline, readFileSync(current))
        console.log(`基线写入 ${name}`)
        continue
      }
      const result = diffPng(decodePng(readFileSync(baseline)), decodePng(readFileSync(current)))
      const percent = (result.ratio * 100).toFixed(3)
      const tolerance = Math.max(MAX_DIFF_RATIO, PAGE_TOLERANCE[page.name] ?? 0)
      if (result.ratio > tolerance) {
        mkdirSync(diffDir, { recursive: true })
        if (result.diff) {
          writePpm(
            path.join(diffDir, `${theme}-${page.name}.ppm`),
            result.width,
            result.height,
            result.diff,
          )
        }
        failures.push({ theme, page: page.name, percent, reason: result.reason })
        console.log(`✗ ${theme}/${page.name} 差异 ${percent}%${result.reason ? ` (${result.reason})` : ''}`)
      } else {
        console.log(`✓ ${theme}/${page.name} 差异 ${percent}%`)
      }
    }
  }
})

if (failures.length) {
  console.error(`\n视觉回归失败 ${failures.length} 项；差异图在 ${diffDir}`)
  process.exit(1)
}
console.log('\n视觉回归通过')

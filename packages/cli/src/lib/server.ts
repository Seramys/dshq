import { existsSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execa } from 'execa'

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.map': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
}

function findWebDist(): string | undefined {
  const here = path.dirname(fileURLToPath(import.meta.url))
  const candidates = [
    // 发布包里 web/dist 会复制到 CLI 的 dist/web；开发仓库仍用 packages/web/dist。
    path.join(here, 'web'),
    path.resolve(process.cwd(), 'packages/web/dist'),
    path.resolve(here, '../../web/dist'),
    path.resolve(here, '../../../web/dist'),
    path.resolve(here, '../../../../web/dist'),
  ]
  return candidates.find((candidate) => existsSync(path.join(candidate, 'index.html')))
}

function fallbackHtml(message: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>dshq</title>
  <style>body{font-family:Inter,Segoe UI,sans-serif;background:#f5f6fa;color:#17181c;display:grid;place-items:center;height:100vh;margin:0}
  .card{background:#fff;border:1px solid #ecedf2;border-radius:14px;padding:32px 40px;max-width:560px;box-shadow:0 1px 3px rgba(16,24,40,.05)}
  h1{font-size:18px;margin:0 0 10px}p{color:#667085;line-height:1.7;font-size:13px}
  code{background:#f5f6fa;border:1px solid #ecedf2;border-radius:6px;padding:2px 6px;font-size:12px}</style></head>
  <body><div class="card"><h1>dshq web 还没构建</h1><p>${message}</p>
  <p>先运行 <code>npm run build:web</code>，再执行 <code>dshq inspect</code>。</p></div></body></html>`
}

export interface ServeOptions {
  port: number
  reportPath?: string
  open?: boolean
  /**
   * Scan a live DSH profile instead of serving a fixed file. Called for every
   * `/api/report` request, so a plugin installed after the server started still
   * shows up on refresh.
   */
  profile?: { home?: string; name?: string }
  /** Produces reports for a profile. Injected to keep this module dependency-free. */
  loadProfileReports?: (options: { home?: string; name?: string }) => Promise<unknown>
  /** Cached reports from the live engine (preferred over re-scanning per request). */
  getReports?: () => Promise<unknown> | unknown
  /** Live scan status for the web UI. */
  getStatus?: () => unknown
  /** Queue a run and return the new status. */
  run?: (body: unknown) => Promise<unknown> | unknown
  /** Probe one isolation backend before the UI starts a run. */
  checkIsolation?: (backend: string) => Promise<unknown> | unknown
  /** 本机有哪些 DSH profile，以及各自装了哪些第三方插件。 */
  listProfiles?: () => Promise<unknown> | unknown
  /** 版本更新检查（只读 npm，不安装）。 */
  checkUpdate?: (force?: boolean) => Promise<unknown> | unknown
  /** 执行更新（仅在用户点击时调用）。 */
  applyUpdate?: () => Promise<unknown> | unknown
  /** 更新进度（界面轮询它画进度条）。 */
  updateProgress?: () => unknown
  /** Registry 组合列表代理（避免前端跨源与 token 暴露）。 */
  registryUrl?: string
  /** 组合测试任务队列（可视化下发，外部子进程执行）。 */
  compose?: {
    submit: (request: unknown) => unknown
    list: () => unknown
    get: (id: string) => unknown
    cancel: (id: string) => unknown
  }
}

async function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > 64 * 1024) throw new Error('request body too large')
    chunks.push(buffer)
  }
  if (!size) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

export async function serveWeb(
  options: ServeOptions,
): Promise<{ url: string; close: () => Promise<void> }> {
  const webDist = findWebDist()
  let reportBody: string | undefined
  if (options.reportPath) {
    reportBody = await readFile(path.resolve(options.reportPath), 'utf8')
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', `http://127.0.0.1:${options.port}`)
    const headers = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      'Access-Control-Allow-Headers': 'content-type',
      'Cache-Control': 'no-store',
    }

    if (req.method === 'OPTIONS') {
      res.writeHead(204, headers)
      res.end()
      return
    }

    if (url.pathname === '/api/status' && options.getStatus) {
      try {
        res.writeHead(200, { ...headers, 'Content-Type': 'application/json; charset=utf-8' })
        res.end(JSON.stringify(await options.getStatus()))
      } catch (error) {
        res.writeHead(500, { ...headers, 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }))
      }
      return
    }

    if (url.pathname === '/api/isolation' && options.checkIsolation) {
      try {
        const backend = url.searchParams.get('backend') ?? 'auto'
        res.writeHead(200, { ...headers, 'Content-Type': 'application/json; charset=utf-8' })
        res.end(JSON.stringify(await options.checkIsolation(backend)))
      } catch (error) {
        res.writeHead(500, { ...headers, 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }))
      }
      return
    }

    if (url.pathname.startsWith('/compose/') && options.registryUrl) {
      try {
        const response = await fetch(`${options.registryUrl}${url.pathname}`)
        const body = await response.text()
        res.writeHead(response.status, { ...headers, 'Content-Type': 'text/html; charset=utf-8' })
        res.end(body)
      } catch (error) {
        res.writeHead(502, { ...headers, 'Content-Type': 'text/plain; charset=utf-8' })
        res.end(error instanceof Error ? error.message : String(error))
      }
      return
    }

    if (url.pathname === '/api/profiles' && options.listProfiles) {
      try {
        res.writeHead(200, { ...headers, 'Content-Type': 'application/json; charset=utf-8' })
        res.end(JSON.stringify(await options.listProfiles()))
      } catch (error) {
        res.writeHead(500, { ...headers, 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }))
      }
      return
    }

    if (url.pathname === '/api/update' && options.checkUpdate) {
      try {
        const force = url.searchParams.get('force') === '1'
        res.writeHead(200, { ...headers, 'Content-Type': 'application/json; charset=utf-8' })
        res.end(JSON.stringify(await options.checkUpdate(force)))
      } catch (error) {
        res.writeHead(500, { ...headers, 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }))
      }
      return
    }

    if (url.pathname === '/api/update/apply' && options.applyUpdate && req.method === 'POST') {
      // 立刻返回「已开始」，安装可能要好几分钟；界面轮询 /api/update/progress。
      res.writeHead(202, { ...headers, 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: true, started: true }))
      void Promise.resolve(options.applyUpdate()).catch(() => {
        // 进度对象里已经记录了失败原因，这里不再二次处理。
      })
      return
    }

    if (url.pathname === '/api/update/progress' && options.updateProgress) {
      try {
        res.writeHead(200, { ...headers, 'Content-Type': 'application/json; charset=utf-8' })
        res.end(JSON.stringify(options.updateProgress()))
      } catch (error) {
        res.writeHead(500, { ...headers, 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }))
      }
      return
    }

    if (url.pathname === '/api/registry/compose' && options.registryUrl) {
      try {
        const target = new URL('/api/compose', options.registryUrl)
        const plugins = url.searchParams.get('plugins')
        if (plugins) target.searchParams.set('plugins', plugins)
        const response = await fetch(target, { headers: { accept: 'application/json' } })
        const body = await response.text()
        res.writeHead(response.status, {
          ...headers,
          'Content-Type': 'application/json; charset=utf-8',
        })
        res.end(body)
      } catch (error) {
        res.writeHead(502, { ...headers, 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }))
      }
      return
    }

    if (url.pathname.startsWith('/api/compose') && options.compose) {
      const respond = (status: number, body: unknown) => {
        res.writeHead(status, { ...headers, 'Content-Type': 'application/json; charset=utf-8' })
        res.end(JSON.stringify(body))
      }
      try {
        if (url.pathname === '/api/compose' && req.method === 'POST') {
          respond(202, await options.compose.submit(await readJsonBody(req)))
          return
        }
        if (url.pathname === '/api/compose' && req.method === 'GET') {
          respond(200, await options.compose.list())
          return
        }
        const streamMatch = /^\/api\/compose\/([^/]+)\/stream$/.exec(url.pathname)
        if (streamMatch) {
          const id = decodeURIComponent(streamMatch[1])
          res.writeHead(200, {
            ...headers,
            'Content-Type': 'text/event-stream; charset=utf-8',
            Connection: 'keep-alive',
            'Cache-Control': 'no-store',
          })
          let closed = false
          let sentLogs = 0
          const tick = async () => {
            if (closed) return
            const job = (await options.compose!.get(id)) as
              | { state?: string; logs?: Array<{ at: string; phase: string; detail: string }>; report?: unknown; error?: string; refused?: boolean }
              | undefined
            if (!job) {
              res.write(`event: error\ndata: {"error":"job not found"}\n\n`)
              closed = true
              res.end()
              return
            }
            const logs = job.logs ?? []
            for (const entry of logs.slice(sentLogs)) {
              res.write(`event: log\ndata: ${JSON.stringify(entry)}\n\n`)
            }
            sentLogs = logs.length
            if (job.state && job.state !== 'running' && job.state !== 'queued') {
              res.write(
                `event: done\ndata: ${JSON.stringify({
                  state: job.state,
                  report: job.report,
                  error: job.error,
                  refused: job.refused,
                })}\n\n`,
              )
              closed = true
              res.end()
              return
            }
            setTimeout(() => void tick(), 400)
          }
          void tick()
          req.on('close', () => {
            closed = true
          })
          return
        }

        const match = /^\/api\/compose\/([^/]+)$/.exec(url.pathname)
        if (match) {
          const id = decodeURIComponent(match[1])
          if (req.method === 'DELETE') {
            respond(200, (await options.compose.cancel(id)) ?? { error: 'not found' })
            return
          }
          const job = await options.compose.get(id)
          if (!job) {
            respond(404, { error: 'job not found' })
            return
          }
          respond(200, job)
          return
        }
        respond(404, { error: 'unknown compose endpoint' })
      } catch (error) {
        respond(400, { error: error instanceof Error ? error.message : String(error) })
      }
      return
    }

    if (url.pathname === '/api/run' && options.run && req.method === 'POST') {
      try {
        const body = await readJsonBody(req)
        const result = await options.run(body)
        res.writeHead(202, { ...headers, 'Content-Type': 'application/json; charset=utf-8' })
        res.end(JSON.stringify(result ?? { ok: true }))
      } catch (error) {
        res.writeHead(400, { ...headers, 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }))
      }
      return
    }

    if (url.pathname === '/api/report' || url.pathname === '/report.json') {
      let body = reportBody

      // The live engine serves cached reports instantly; the per-request
      // profile scan stays as a fallback for older callers.
      if (options.getReports) {
        try {
          body = JSON.stringify(await options.getReports())
        } catch (error) {
          res.writeHead(500, { ...headers, 'Content-Type': 'application/json' })
          res.end(
            JSON.stringify({ error: error instanceof Error ? error.message : String(error) }),
          )
          return
        }
      } else if (options.profile && options.loadProfileReports) {
        try {
          const reports = await options.loadProfileReports(options.profile)
          body = JSON.stringify(reports)
        } catch (error) {
          res.writeHead(500, { ...headers, 'Content-Type': 'application/json' })
          res.end(
            JSON.stringify({ error: error instanceof Error ? error.message : String(error) }),
          )
          return
        }
      }

      if (!body) {
        res.writeHead(404, { ...headers, 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: 'no report' }))
        return
      }
      res.writeHead(200, { ...headers, 'Content-Type': 'application/json; charset=utf-8' })
      res.end(body)
      return
    }

    if (!webDist) {
      res.writeHead(200, { ...headers, 'Content-Type': 'text/html; charset=utf-8' })
      res.end(fallbackHtml('没有找到 packages/web/dist/index.html。'))
      return
    }

    let filePath = path.resolve(webDist, `.${decodeURIComponent(url.pathname)}`)
    if (!filePath.startsWith(webDist)) {
      res.writeHead(403, headers)
      res.end('forbidden')
      return
    }

    try {
      const info = await stat(filePath)
      if (info.isDirectory()) filePath = path.join(webDist, 'index.html')
    } catch {
      filePath = path.join(webDist, 'index.html')
    }

    try {
      const body = await readFile(filePath)
      const ext = path.extname(filePath).toLowerCase()
      res.writeHead(200, {
        ...headers,
        'Content-Type': MIME[ext] ?? 'application/octet-stream',
      })
      res.end(body)
    } catch {
      res.writeHead(404, headers)
      res.end('not found')
    }
  })

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(options.port, '127.0.0.1', () => resolve())
  })

  const url = `http://127.0.0.1:${options.port}`
  if (options.open !== false) {
    const platform = process.platform
    const child =
      platform === 'win32'
        ? execa('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' })
        : platform === 'darwin'
          ? execa('open', [url], { detached: true, stdio: 'ignore' })
          : execa('xdg-open', [url], { detached: true, stdio: 'ignore' })
    child.catch(() => {})
  }

  return {
    url,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve())
      }),
  }
}

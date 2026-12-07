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

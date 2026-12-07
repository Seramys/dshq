import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { Report } from '@dshq/core'

export interface StoredReport {
  report: Report
  receivedAt: string
}

export type Store = Record<string, Record<string, StoredReport>>

export interface StoreAdapter {
  readonly kind: 'file' | 'postgres'
  load(): Promise<Store>
  save(store: Store): Promise<void>
  /** 策略/审计等小对象；文件存储写 JSON 文件，Postgres 写 kv 表。 */
  readJson<T>(key: string, fallback: T): Promise<T>
  writeJson(key: string, value: unknown): Promise<void>
  close(): Promise<void>
}

/** 现有 JSON 文件存储；原子写入，保持向后兼容。 */
export class FileStore implements StoreAdapter {
  readonly kind = 'file' as const
  constructor(private readonly file: string) {}

  async load(): Promise<Store> {
    try {
      return JSON.parse(await readFile(this.file, 'utf8')) as Store
    } catch {
      return {}
    }
  }

  async save(store: Store): Promise<void> {
    await mkdir(path.dirname(this.file), { recursive: true })
    const temp = `${this.file}.tmp`
    await writeFile(temp, `${JSON.stringify(store, null, 2)}\n`, 'utf8')
    await rename(temp, this.file)
  }

  async readJson<T>(key: string, fallback: T): Promise<T> {
    try {
      return JSON.parse(
        await readFile(path.join(path.dirname(this.file), `${key}.json`), 'utf8'),
      ) as T
    } catch {
      return fallback
    }
  }

  async writeJson(key: string, value: unknown): Promise<void> {
    const dir = path.dirname(this.file)
    await mkdir(dir, { recursive: true })
    const target = path.join(dir, `${key}.json`)
    const temp = `${target}.tmp`
    await writeFile(temp, `${JSON.stringify(value, null, 2)}
`, 'utf8')
    await rename(temp, target)
  }

  async close(): Promise<void> {
    // 文件存储无需关闭
  }
}

type PgPool = {
  query: (text: string, values?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>
  end: () => Promise<void>
}

type PgPoolOptions = {
  connectionString: string
  connectionTimeoutMillis?: number
}

/**
 * Postgres 存储：表结构简单，一条报告一行。
 *
 *   CREATE TABLE dshq_reports (
 *     plugin text NOT NULL,
 *     version text NOT NULL,
 *     received_at timestamptz NOT NULL,
 *     report jsonb NOT NULL,
 *     PRIMARY KEY (plugin, version)
 *   );
 *
 * 驱动按需加载（`pg`），没装依赖时给出明确错误，而不是悄悄退回文件。
 */
export class PostgresStore implements StoreAdapter {
  readonly kind = 'postgres' as const
  private pool?: PgPool

  constructor(private readonly connectionString: string) {}

  private async getPool(): Promise<PgPool> {
    if (this.pool) return this.pool
    let pg: { default?: { Pool: new (options: PgPoolOptions) => PgPool } }
    try {
      // 动态导入：没装 pg 时不应影响文件存储；用变量绕过 TS 的静态解析。
      const moduleName = 'pg'
      pg = (await import(moduleName)) as unknown as typeof pg
    } catch {
      throw new Error(
        'Postgres 存储需要安装 pg 依赖：npm install pg（或设置 DSHQ_STORE=file 退回文件存储）',
      )
    }
    const Pool = pg.default?.Pool
    if (!Pool) throw new Error('pg 模块没有导出 Pool')
    const pool = new Pool({
      connectionString: this.connectionString,
      // 默认不设超时；网络被防火墙 DROP 时会一直挂住。10 秒足够本地/内网连接。
      connectionTimeoutMillis: Number(process.env.DSHQ_PG_CONNECT_TIMEOUT ?? 10_000),
    })
    this.pool = pool
    try {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS dshq_reports (
          plugin text NOT NULL,
          version text NOT NULL,
          received_at timestamptz NOT NULL,
          report jsonb NOT NULL,
          PRIMARY KEY (plugin, version)
        )
      `)
      // 策略与审计：小对象，统一放 kv 表，避免再开两套表结构。
      await pool.query(`
        CREATE TABLE IF NOT EXISTS dshq_kv (
          key text PRIMARY KEY,
          value jsonb NOT NULL
        )
      `)
    } catch (error) {
      // 初始化失败时把连接池关掉，避免测试/CLI 进程被悬空的连接句柄挂住。
      await pool.end().catch(() => {})
      this.pool = undefined
      throw error
    }
    return pool
  }

  async load(): Promise<Store> {
    const pool = await this.getPool()
    const { rows } = await pool.query(
      'SELECT plugin, version, received_at, report FROM dshq_reports',
    )
    const store: Store = {}
    for (const row of rows) {
      const plugin = String(row.plugin)
      const version = String(row.version)
      store[plugin] ??= {}
      store[plugin][version] = {
        receivedAt:
          row.received_at instanceof Date
            ? row.received_at.toISOString()
            : String(row.received_at),
        report:
          typeof row.report === 'string'
            ? (JSON.parse(row.report) as Report)
            : (row.report as Report),
      }
    }
    return store
  }

  async save(store: Store): Promise<void> {
    const pool = await this.getPool()
    // 报告数量不大（每插件每版本一条），用事务内的 upsert 保证一致性。
    await pool.query('BEGIN')
    try {
      for (const [plugin, versions] of Object.entries(store)) {
        for (const [version, entry] of Object.entries(versions)) {
          await pool.query(
            `INSERT INTO dshq_reports (plugin, version, received_at, report)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (plugin, version) DO UPDATE
               SET received_at = EXCLUDED.received_at, report = EXCLUDED.report`,
            [plugin, version, entry.receivedAt, JSON.stringify(entry.report)],
          )
        }
      }
      await pool.query('COMMIT')
    } catch (error) {
      await pool.query('ROLLBACK').catch(() => {})
      throw error
    }
  }

  async readJson<T>(key: string, fallback: T): Promise<T> {
    const pool = await this.getPool()
    const { rows } = await pool.query('SELECT value FROM dshq_kv WHERE key = $1', [key])
    const row = rows[0]
    if (!row) return fallback
    return (typeof row.value === 'string' ? JSON.parse(row.value) : row.value) as T
  }

  async writeJson(key: string, value: unknown): Promise<void> {
    const pool = await this.getPool()
    await pool.query(
      `INSERT INTO dshq_kv (key, value) VALUES ($1, $2)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [key, JSON.stringify(value)],
    )
  }

  async close(): Promise<void> {
    await this.pool?.end().catch(() => {})
    this.pool = undefined
  }
}

export function createStore(options: {
  file: string
  connectionString?: string
  kind?: 'file' | 'postgres'
}): StoreAdapter {
  const kind = options.kind ?? (options.connectionString ? 'postgres' : 'file')
  if (kind === 'postgres') {
    if (!options.connectionString) {
      throw new Error('DSHQ_STORE=postgres 需要 DSHQ_DATABASE_URL')
    }
    return new PostgresStore(options.connectionString)
  }
  return new FileStore(options.file)
}

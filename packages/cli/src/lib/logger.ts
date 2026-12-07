import { appendFileSync, existsSync, mkdirSync, renameSync, statSync, unlinkSync } from 'node:fs'
import path from 'node:path'

export interface RotatingLoggerOptions {
  /** 日志文件；不传则只输出到 stderr。 */
  file?: string
  /** 单个文件上限（字节），默认 5 MB。 */
  maxBytes?: number
  /** 保留的历史文件数量，默认 3（即 app.log.1 … app.log.3）。 */
  maxFiles?: number
  /** 进程内标签，写进每一行。 */
  label?: string
}

/**
 * 极简轮转日志：超过 maxBytes 就把 app.log 挪到 app.log.1，依次后移，
 * 最旧的删掉。同步写，避免异步队列在进程退出时丢日志。
 */
export class RotatingLogger {
  private readonly file?: string
  private readonly maxBytes: number
  private readonly maxFiles: number
  private readonly label: string

  constructor(options: RotatingLoggerOptions = {}) {
    this.file = options.file
    this.maxBytes = options.maxBytes ?? 5 * 1024 * 1024
    this.maxFiles = Math.max(1, options.maxFiles ?? 3)
    this.label = options.label ?? 'dshq'
    if (this.file) {
      try {
        mkdirSync(path.dirname(this.file), { recursive: true })
      } catch {
        // 目录不可写时退化为只输出 stderr
      }
    }
  }

  private rotate(): void {
    if (!this.file || !existsSync(this.file)) return
    try {
      if (statSync(this.file).size < this.maxBytes) return
    } catch {
      return
    }
    try {
      const oldest = `${this.file}.${this.maxFiles}`
      if (existsSync(oldest)) unlinkSync(oldest)
      for (let index = this.maxFiles - 1; index >= 1; index -= 1) {
        const from = `${this.file}.${index}`
        if (existsSync(from)) renameSync(from, `${this.file}.${index + 1}`)
      }
      renameSync(this.file, `${this.file}.1`)
    } catch {
      // 轮转失败时继续追加，宁可超限也不丢日志
    }
  }

  private write(level: string, message: string): void {
    const line = `${new Date().toISOString()} [${this.label}] ${level} ${message}\n`
    if (level === 'ERROR' || level === 'WARN') process.stderr.write(line)
    else process.stdout.write(line)
    if (!this.file) return
    this.rotate()
    try {
      appendFileSync(this.file, line, 'utf8')
    } catch {
      // 写日志失败不能影响主流程
    }
  }

  info(message: string): void {
    this.write('INFO', message)
  }

  warn(message: string): void {
    this.write('WARN', message)
  }

  error(message: string): void {
    this.write('ERROR', message)
  }

  /** 记录一次未捕获异常或拒绝。 */
  fatal(error: unknown): void {
    this.write('ERROR', error instanceof Error ? (error.stack ?? error.message) : String(error))
  }
}

export function createLogger(options: RotatingLoggerOptions = {}): RotatingLogger {
  return new RotatingLogger(options)
}

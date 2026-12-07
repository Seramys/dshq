import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

export async function readJson<T = unknown>(file: string): Promise<T> {
  const raw = await readFile(file, 'utf8')
  return JSON.parse(raw) as T
}

export function fileExists(file: string): boolean {
  try {
    return existsSync(file)
  } catch {
    return false
  }
}

export function hash(input: string): string {
  return createHash('sha1').update(input).digest('hex').slice(0, 12)
}

export function nowIso(): string {
  return new Date().toISOString()
}

export function osName(): string {
  return `${os.platform()}-${os.arch()}`
}

export function nodeVersion(): string {
  return process.version.replace(/^v/, '')
}

export function formatMs(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '—'
  if (ms < 1000) return `${Math.round(ms)}ms`
  return `${(ms / 1000).toFixed(1)}s`
}

export function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || 'plugin'
}

export function toPosix(file: string): string {
  return file.split(path.sep).join('/')
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function lineAt(content: string, index: number): number {
  let line = 1
  for (let i = 0; i < index && i < content.length; i += 1) {
    if (content.charCodeAt(i) === 10) line += 1
  }
  return line
}

export function unique<T>(values: T[]): T[] {
  return Array.from(new Set(values))
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

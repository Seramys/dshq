import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { ReportSchema, type Report } from '@dshq/core'

export async function loadReport(file: string): Promise<Report> {
  const raw = await readFile(path.resolve(file), 'utf8')
  return ReportSchema.parse(JSON.parse(raw))
}

export async function saveJson(file: string, data: unknown): Promise<string> {
  const absolute = path.resolve(file)
  await mkdir(path.dirname(absolute), { recursive: true })
  await writeFile(absolute, `${JSON.stringify(data, null, 2)}\n`, 'utf8')
  return absolute
}

export async function saveText(file: string, text: string): Promise<string> {
  const absolute = path.resolve(file)
  await mkdir(path.dirname(absolute), { recursive: true })
  await writeFile(absolute, text, 'utf8')
  return absolute
}

import type { CompositionReport } from '@dshq/core'

export type ComposeJobState = 'queued' | 'running' | 'done' | 'failed' | 'cancelled'

export interface ComposeJobLog {
  at: string
  phase: string
  detail: string
}

export interface ComposeJob {
  id: string
  state: ComposeJobState
  createdAt: string
  startedAt?: string
  finishedAt?: string
  request: ComposeRequest
  logs: ComposeJobLog[]
  versions: Array<{ requested: string; dshVersion: string }>
  report?: CompositionReport
  error?: string
  refused?: boolean
}

export interface ComposeRequest {
  sources?: string[]
  fromProfile?: string
  home?: string
  includeCore?: boolean
  mode?: 'static' | 'mock' | 'real'
  dshVersions?: string[]
  isolation?: 'auto' | 'docker' | 'wsl' | 'best-effort' | 'none'
  allowNetwork?: boolean
  allowDegraded?: boolean
  minimize?: boolean
  grow?: boolean
  timeoutMs?: number
}

export async function submitCompose(request: ComposeRequest): Promise<ComposeJob> {
  const response = await fetch('/api/compose', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(request),
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string }
    throw new Error(body.error ?? `HTTP ${response.status}`)
  }
  return (await response.json()) as ComposeJob
}

export async function fetchComposeJob(id: string): Promise<ComposeJob | null> {
  try {
    const response = await fetch(`/api/compose/${encodeURIComponent(id)}`, {
      cache: 'no-store',
    })
    if (!response.ok) return null
    return (await response.json()) as ComposeJob
  } catch {
    return null
  }
}

export async function fetchComposeJobs(): Promise<ComposeJob[]> {
  try {
    const response = await fetch('/api/compose', { cache: 'no-store' })
    if (!response.ok) return []
    return (await response.json()) as ComposeJob[]
  } catch {
    return []
  }
}

export async function cancelComposeJob(id: string): Promise<ComposeJob | null> {
  try {
    const response = await fetch(`/api/compose/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    })
    if (!response.ok) return null
    return (await response.json()) as ComposeJob
  } catch {
    return null
  }
}

export function isComposeJobActive(job: ComposeJob | null): boolean {
  return Boolean(job && (job.state === 'queued' || job.state === 'running'))
}

import type { Report } from '@dshq/core'
import { demoReports } from './demo'

declare global {
  interface Window {
    __DSHQ_REPORT__?: Report | Report[]
  }
}

export async function loadReports(): Promise<Report[]> {
  if (typeof window !== 'undefined' && window.__DSHQ_REPORT__) {
    return Array.isArray(window.__DSHQ_REPORT__) ? window.__DSHQ_REPORT__ : [window.__DSHQ_REPORT__]
  }

  const params = new URLSearchParams(window.location.search)
  const url = params.get('report') ?? '/api/report'
  try {
    const response = await fetch(url, { cache: 'no-store' })
    if (!response.ok) throw new Error('no report')
    const data = (await response.json()) as Report | Report[] | { reports?: Report[] }
    if (Array.isArray(data)) return data
    if (Array.isArray((data as { reports?: Report[] }).reports)) {
      return (data as { reports: Report[] }).reports
    }
    return [data as Report]
  } catch {
    return demoReports
  }
}

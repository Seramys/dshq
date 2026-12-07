import type { Report, ScenarioResult, TraceSpan } from './types.js'

export interface ProfileBucket {
  key: string
  kind: string
  count: number
  totalMs: number
  avgMs: number
  tokens: number
  cost: number
  errors: number
}

function bucketKey(span: TraceSpan): string {
  return `${span.kind}:${span.name}`
}

export function profileSpans(spans: TraceSpan[]): ProfileBucket[] {
  const buckets = new Map<string, ProfileBucket>()
  for (const span of spans) {
    if (span.kind === 'agent' || span.kind === 'scenario' || span.kind === 'session') continue
    const key = bucketKey(span)
    const current =
      buckets.get(key) ??
      ({
        key,
        kind: span.kind,
        count: 0,
        totalMs: 0,
        avgMs: 0,
        tokens: 0,
        cost: 0,
        errors: 0,
      } satisfies ProfileBucket)
    current.count += 1
    current.totalMs += span.durationMs
    current.avgMs = current.totalMs / current.count
    current.tokens += Number(span.attributes.tokens ?? 0)
    current.cost += Number(span.attributes.cost ?? 0)
    if (span.status === 'error') current.errors += 1
    buckets.set(key, current)
  }
  return Array.from(buckets.values()).sort((a, b) => b.totalMs - a.totalMs)
}

export function profileScenarios(scenarios: ScenarioResult[]): ProfileBucket[] {
  return profileSpans(scenarios.flatMap((scenario) => scenario.trace))
}

export function totalCost(scenarios: ScenarioResult[]): number {
  return scenarios
    .flatMap((scenario) => scenario.trace)
    .reduce((sum, span) => sum + Number(span.attributes.cost ?? 0), 0)
}

export interface FindingDiff {
  ruleId: string
  target?: string
  message: string
  severity: string
}

export interface ReportDiff {
  scoreDelta: number
  newFindings: FindingDiff[]
  fixedFindings: FindingDiff[]
  unchanged: number
}

export function diffReports(before: Report, after: Report): ReportDiff {
  const key = (f: { ruleId: string; target?: string }) => `${f.ruleId}:${f.target ?? ''}`
  const beforeMap = new Map(before.findings.map((f) => [key(f), f]))
  const afterMap = new Map(after.findings.map((f) => [key(f), f]))
  const newFindings: FindingDiff[] = []
  const fixedFindings: FindingDiff[] = []
  let unchanged = 0

  for (const [k, f] of afterMap) {
    if (!beforeMap.has(k)) {
      newFindings.push({ ruleId: f.ruleId, target: f.target, message: f.message, severity: f.severity })
    } else {
      unchanged += 1
    }
  }
  for (const [k, f] of beforeMap) {
    if (!afterMap.has(k)) {
      fixedFindings.push({ ruleId: f.ruleId, target: f.target, message: f.message, severity: f.severity })
    }
  }

  return {
    scoreDelta: after.score - before.score,
    newFindings,
    fixedFindings,
    unchanged,
  }
}

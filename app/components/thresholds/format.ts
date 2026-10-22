/** Shared types + formatting for the detected-thresholds UI. */

export type ThresholdMetric = 'ftp' | 'css' | 'run_threshold_pace' | 'lthr'

export type ThresholdSuggestion = {
  id: number
  metric: ThresholdMetric
  currentValue: number | null
  proposedValue: number
  confidence: 'high' | 'medium' | 'low'
  evidence: {
    method?: string
    summary?: string
    lowerBound?: boolean
    flags?: string[]
    activities?: { externalId: string; date: string | null; label: string }[]
    efforts?: { label: string; value: string }[]
    storedAgeDays?: number | null
    storedDate?: string | null
  }
  createdAt: string
}

export const METRIC_LABEL: Record<ThresholdMetric, string> = {
  ftp: 'Bike FTP',
  css: 'Swim CSS',
  run_threshold_pace: 'Run threshold pace',
  lthr: 'Lactate threshold HR',
}

function mmss(sec: number): string {
  const s = Math.round(sec)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function formatThreshold(metric: ThresholdMetric, value: number | null): string {
  if (value === null || value === undefined) return '—'
  switch (metric) {
    case 'ftp':
      return `${Math.round(value)} W`
    case 'css':
      return `${mmss(value)} /100m`
    case 'run_threshold_pace':
      return `${mmss(value)} /km`
    case 'lthr':
      return `${Math.round(value)} bpm`
  }
}

export function confidenceTone(c: ThresholdSuggestion['confidence']): 'positive' | 'accent' | 'warn' {
  return c === 'high' ? 'positive' : c === 'medium' ? 'accent' : 'warn'
}

export function ageText(days: number | null | undefined): string | null {
  if (days === null || days === undefined) return null
  if (days < 14) return `${days} d old`
  if (days < 60) return `${Math.round(days / 7)} wk old`
  return `${Math.round(days / 30)} mo old`
}

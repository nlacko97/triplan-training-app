/**
 * Format helpers for the calendar/stats/health pages. All UI display logic
 * runs through these so units stay consistent.
 */
export function formatDuration(seconds: number | null | undefined): string {
  if (!seconds || seconds <= 0) return '—'
  const total = Math.round(seconds)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  if (h === 0) return `${m}m`
  if (m === 0) return `${h}h`
  return `${h}h ${m}m`
}

export function formatDistance(meters: number | null | undefined): string {
  if (!meters || meters <= 0) return '—'
  const km = meters / 1000
  if (km < 10) return `${km.toFixed(2)} km`
  return `${km.toFixed(1)} km`
}

export function formatDistanceShort(meters: number | null | undefined): string {
  if (!meters || meters <= 0) return '—'
  const km = meters / 1000
  if (km < 10) return `${km.toFixed(1)}km`
  return `${Math.round(km)}km`
}

export function formatPace(secondsPerKm: number | null | undefined): string {
  if (!secondsPerKm || !Number.isFinite(secondsPerKm) || secondsPerKm <= 0) return '—'
  // Round once up front so 119.6 s renders 2:00, not 1:60.
  const total = Math.round(secondsPerKm)
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${s.toString().padStart(2, '0')}`
}

export function formatSwimPacePer100m(speedMps: number | null | undefined): string {
  if (!speedMps || speedMps <= 0) return '—'
  const secondsPer100m = 100 / speedMps
  return formatPace(secondsPer100m) // formatPace only renders seconds as m:ss
}

export function formatRelativeDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  const target = new Date(iso)
  const now = new Date()
  const diffMs = now.getTime() - target.getTime()
  const days = Math.floor(diffMs / 86400000)
  if (days === 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 7) return `${days}d ago`
  if (days < 30) return `${Math.floor(days / 7)}w ago`
  return target.toLocaleDateString('en-US', { day: 'numeric', month: 'short' })
}

export function isoToLocalDate(iso: string): Date {
  // intervals.icu stores YYYY-MM-DD — treat as local date, not UTC
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y!, (m ?? 1) - 1, d ?? 1)
}

export function todayIso(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function addDays(iso: string, days: number): string {
  const d = isoToLocalDate(iso)
  d.setDate(d.getDate() + days)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

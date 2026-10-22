import type { RecordCard, RecordUnit } from '~~/server/services/records/types'

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

/** Seconds → m:ss or h:mm:ss. */
export function fmtDuration(sec: number): string {
  const s = Math.round(sec)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return h > 0 ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`
}

/** Seconds per km / per 100 m → m:ss. */
export function fmtPace(secPerUnit: number): string {
  const s = Math.round(secPerUnit)
  return `${Math.floor(s / 60)}:${pad(s % 60)}`
}

export function fmtRecordValue(unit: RecordUnit, v: number): string {
  switch (unit) {
    case 'watts':
      return `${Math.round(v)} W`
    case 'duration':
      return fmtDuration(v)
    case 'distance':
      return v >= 1000 ? `${(v / 1000).toFixed(1)} km` : `${Math.round(v)} m`
    case 'hours':
      return `${(v / 3600).toFixed(1)} h`
    case 'load':
      return `${Math.round(v)}`
    case 'days':
      return `${Math.round(v)} d`
    case 'ctl':
      return v.toFixed(1)
  }
}

/** Secondary line: pace for timed run/swim records. */
export function fmtRecordSub(card: RecordCard, v: number): string | null {
  if (card.unit !== 'duration' || !card.distanceM) return null
  return card.category === 'swim'
    ? `${fmtPace((v / card.distanceM) * 100)} /100m`
    : `${fmtPace((v / card.distanceM) * 1000)} /km`
}

export function fmtShortDate(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(`${iso}T00:00:00Z`)
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}

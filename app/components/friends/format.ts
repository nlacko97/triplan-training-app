import { formatDistance, formatDuration, formatPace } from '~/composables/useFormat'
import type { ApiFeedItem } from '~~/shared/friends'

/** Display helpers for the friends timeline. Pure, so they can't leak anything the API didn't send. */

const DAY = 86_400_000
const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function dayNumber(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number)
  return Math.round(Date.UTC(y!, (m ?? 1) - 1, d ?? 1) / DAY)
}

/** "Today", "Yesterday", "Tue", or "7 Nov", relative to the viewer's local today. */
export function dayLabel(date: string, todayIso: string): string {
  const diff = dayNumber(todayIso) - dayNumber(date)
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Yesterday'
  const [y, m, d] = date.split('-').map(Number)
  if (diff > 1 && diff < 7) return WEEKDAY[new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1)).getUTCDay()]!
  return `${d} ${MONTH[(m ?? 1) - 1]}`
}

/** "Today · morning". */
export function whenLabel(item: Pick<ApiFeedItem, 'date' | 'timeOfDay'>, todayIso: string): string {
  const day = dayLabel(item.date, todayIso)
  return item.timeOfDay ? `${day} · ${item.timeOfDay}` : day
}

/** Mon 9 Nov, for upcoming sessions. */
export function dateLabel(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  const wd = WEEKDAY[new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1)).getUTCDay()]!
  return `${wd} ${d} ${MONTH[(m ?? 1) - 1]}`
}

export type Stat = { label: string; value: string }

function speedPace(mps: number | null, sport: string): string | null {
  if (!mps || mps <= 0) return null
  if (sport === 'swim') return `${formatPace(100 / mps)} /100m`
  if (sport === 'run' || sport === 'other') return `${formatPace(1000 / mps)} /km`
  return `${(mps * 3.6).toFixed(1)} km/h`
}

/** The big number on a card, then up to three small ones. */
export function cardStats(item: ApiFeedItem): { big: { value: string; unit: string; label: string }; small: Stat[] } {
  const km = item.distanceM ? item.distanceM / 1000 : 0
  const time = formatDuration(item.movingTimeSec)
  const isSwim = item.sport === 'swim'
  const hasDist = km >= 0.1
  const big = hasDist
    ? isSwim
      ? { value: String(Math.round(item.distanceM!)), unit: 'm', label: 'Distance' }
      : { value: km < 10 ? km.toFixed(1) : String(Math.round(km * 10) / 10), unit: 'km', label: 'Distance' }
    : { value: time === '—' ? '—' : time, unit: '', label: 'Time' }
  const small: Stat[] = []
  if (hasDist && time !== '—') small.push({ label: 'Time', value: time })
  const pace = hasDist ? speedPace(item.avgSpeedMps, item.sport) : null
  if (pace) small.push({ label: item.sport === 'bike' ? 'Speed' : 'Pace', value: pace })
  if (item.elevationGainM && item.elevationGainM >= 10) small.push({ label: 'Climb', value: `${Math.round(item.elevationGainM)} m` })
  if (item.trainingLoad != null) small.push({ label: 'Load', value: String(Math.round(item.trainingLoad)) })
  if (item.intensity != null) small.push({ label: 'IF', value: item.intensity.toFixed(2) })
  return { big, small: small.slice(0, 4) }
}

export { formatDistance }

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name
}

/** "Emma", "Emma and Tom", "Emma, Tom and 2 others". */
export function namesList(names: string[], max = 2): string {
  if (names.length <= max) return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : (names[0] ?? '')
  const rest = names.length - max
  return `${names.slice(0, max).join(', ')} and ${rest} other${rest === 1 ? '' : 's'}`
}

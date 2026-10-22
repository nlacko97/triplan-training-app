export function hms(sec: number | null | undefined, opts: { short?: boolean } = {}): string {
  if (sec === null || sec === undefined || !Number.isFinite(sec)) return '-'
  const t = Math.round(Math.abs(sec))
  const h = Math.floor(t / 3600)
  const m = Math.floor((t % 3600) / 60)
  const s = t % 60
  const body = h > 0 || !opts.short ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`
  return sec < 0 ? `-${body}` : body
}

export function pace(secPerKm: number | null | undefined): string {
  if (!secPerKm || !Number.isFinite(secPerKm)) return '-'
  const t = Math.round(secPerKm)
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`
}

export function signed(sec: number | null | undefined): string {
  if (sec === null || sec === undefined || !Number.isFinite(sec)) return '-'
  const s = Math.round(sec)
  return `${s > 0 ? '+' : s < 0 ? '-' : ''}${hms(Math.abs(s), { short: true })}`
}

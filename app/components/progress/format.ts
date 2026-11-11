/** Small pure helpers shared by the Progress charts. */
import type { SeriesPoint } from '~~/shared/progress'

export type SmallSeries = {
  id: string
  label: string
  kind: 'step' | 'line'
  points: SeriesPoint[]
  /** Primary series drives the delta and is drawn in the accent colour. */
  primary?: boolean
  color: string
}


export const clock = (sec: number) => {
  const s = Math.round(sec)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
export const dayMs = 86_400_000
export const toMs = (iso: string) => Date.parse(`${iso}T00:00:00Z`)
/** Monthly points sit mid-month on a time axis. */
export const monthMid = (ym: string) => `${ym}-15`
export const fmtDay = (iso: string, year = true) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', year ? { day: 'numeric', month: 'short', year: '2-digit' } : { day: 'numeric', month: 'short' })
export const fmtMonth = (iso: string) => new Date(`${iso.slice(0, 7)}-01T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', year: '2-digit' })

/** Month ticks across [from, to], thinned to at most `max`. */
export function monthTicks(from: string, to: string, max = 6): string[] {
  const out: string[] = []
  let y = Number(from.slice(0, 4))
  let m = Number(from.slice(5, 7)) + 1
  if (m > 12) {
    m = 1
    y++
  }
  for (let i = 0; i < 60; i++) {
    const d = `${y}-${String(m).padStart(2, '0')}-01`
    if (d > to) break
    out.push(d)
    m++
    if (m > 12) {
      m = 1
      y++
    }
  }
  const step = Math.max(1, Math.ceil(out.length / max))
  return out.filter((_, i) => i % step === 0)
}

export function niceRange(lo: number, hi: number, pad = 0.08): [number, number] {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [0, 1]
  if (lo === hi) return [lo - 1, hi + 1]
  const p = (hi - lo) * pad
  return [lo - p, hi + p]
}

/** Ordered opacity ramp (old → new) for one hue, so "newer" always reads darker. */
export const ramp = (t: number, lo = 0.2) => lo + (1 - lo) * Math.max(0, Math.min(1, t))

/**
 * Tooltip placement that can never clip: the tooltip's left edge sits at p% of
 * the chart and it is shifted back by p% of its OWN width, so at 0% it is
 * flush left, at 100% flush right, and it slides smoothly between. Use it
 * instead of `left: p%` + `-translate-x-1/2` + a magic clamp (which overflowed
 * the chart on a 390px phone). Give the tooltip an explicit width
 * (`tipWidth`), otherwise shrink-to-fit would squeeze it near the right edge.
 */
export function tipStyle(pct: number, top?: string): Record<string, string> {
  const p = Math.max(0, Math.min(100, pct))
  return { left: `${p}%`, transform: `translateX(-${p}%)`, width: tipWidth, ...(top ? { top } : {}) }
}
export const tipWidth = 'min(218px, 100%)'
/** Classes every chart tooltip shares: opaque card above the SVG, markers and legends. */
export const TIP_CLASS = 'absolute z-30 card-tight shadow-lift px-2.5 py-1.5 text-[10.5px] font-mono leading-tight pointer-events-none'

/** One-line text for an annotation: "13 Sep 26 · Zell am See 70.3". */
export function markerText(m: { date: string; end: string | null; label: string }): string {
  return `${fmtDay(m.date)}${m.end && m.end !== m.date ? `–${fmtDay(m.end)}` : ''} · ${m.label}`
}
/** Annotations that fall on `date` (single-day ones, or inside a multi-day span). */
export function markersOn<T extends { date: string; end: string | null }>(markers: T[], date: string): T[] {
  return markers.filter((m) => m.date <= date && (m.end ?? m.date) >= date)
}

/**
 * Side placement for a tooltip that must not cover the crosshair: in the left
 * half of the chart it opens to the right of the cursor, in the right half to
 * the left. Width is capped at half the chart, so it can't clip either edge,
 * even on a 390px phone.
 */
export function tipSideStyle(pct: number, top = '30px'): Record<string, string> {
  const p = Math.max(0, Math.min(100, pct))
  const width = 'min(228px, calc(50% - 14px))'
  return p < 50 ? { left: `calc(${p}% + 14px)`, width, top } : { right: `calc(${100 - p}% + 14px)`, width, top }
}

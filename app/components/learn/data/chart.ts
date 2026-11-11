/** Small helpers shared by the Learn "In your data" charts (pixel-space SVG sized to the container). */

export function useElementWidth(fallback = 600) {
  const el = ref<HTMLElement | null>(null)
  const width = ref(fallback)
  let ro: ResizeObserver | null = null
  // The element usually appears after data loads, so attach when it does.
  watch(el, (node) => {
    ro?.disconnect()
    ro = null
    if (!node) return
    width.value = Math.max(240, node.clientWidth || fallback)
    ro = new ResizeObserver(([e]) => {
      if (e) width.value = Math.max(240, Math.round(e.contentRect.width))
    })
    ro.observe(node)
  })
  onBeforeUnmount(() => ro?.disconnect())
  return { el, width }
}

const DAY = 86_400_000
const utc = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`)

export function dayIndex(iso: string, start: string): number {
  return Math.round((utc(iso) - utc(start)) / DAY)
}

export function fmtDay(iso: string, withWeekday = false): string {
  return new Date(utc(iso)).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', ...(withWeekday ? { weekday: 'short' } : {}) })
}

/** 3–5 round tick values covering [min, max]. */
export function niceTicks(min: number, max: number, count = 4): number[] {
  if (!(max > min)) return [min]
  const raw = (max - min) / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag
  const out: number[] = []
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(Math.round(v * 100) / 100)
  return out
}

export function pathOf(pts: Array<[number, number] | null>): string {
  let d = ''
  let pen = false
  for (const p of pts) {
    if (!p) {
      pen = false
      continue
    }
    d += `${pen ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`
    pen = true
  }
  return d
}

export const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(Math.round(v))}`

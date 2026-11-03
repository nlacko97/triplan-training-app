<script setup lang="ts">
/**
 * Season river — one zoomable SVG timeline, lanes sharing a single x-axis
 * (small multiples instead of a dual axis):
 *
 *   top      phase bands + race flags
 *   load     actual load stacked by sport, planned load as a dashed ghost
 *   fitness  CTL (+ ATL) with the projection to race day dashed
 *   form     TSB above/below zero (on demand)
 *   events   test / key-session markers, HRV status dots
 *
 * Zoom: wheel / trackpad pinch (wheel + ctrlKey) / two-finger pinch, drag to
 * pan, ←/→ and +/− on the keyboard, preset level buttons, and the mini-map
 * brush underneath. Bars aggregate to weeks below DAILY_MIN_PX per day and
 * only the visible slice is rendered.
 */
import type { SeasonDay, SeasonResponse, SeasonSport, SeasonWeek } from '~~/server/services/season/types'
import {
  DAILY_MIN_PX,
  DAY_LABEL_PX,
  HRV_FILL,
  HRV_LABEL,
  LEVEL_SPAN,
  MIN_SPAN,
  PHASE_FILL,
  PHASE_TEXT,
  centerOn,
  clampView,
  dayIndex,
  fmtDate,
  fmtMinutes,
  isoAt,
  levelOf,
  niceMax,
  panBy,
  roundedTopBar,
  zoomAt,
  type SeasonLayers,
  type SeasonMetric,
  type SeasonSelection,
  type SeasonView,
  type ZoomLevel,
} from './scale'
import { PHASE_LABELS, type PlanPhase } from '~~/shared/schemas/plan'

const props = defineProps<{
  data: SeasonResponse
  layers: SeasonLayers
  metric: SeasonMetric
  selected: SeasonSelection | null
}>()
const emit = defineEmits<{ select: [SeasonSelection | null] }>()

const SPORTS: SeasonSport[] = ['swim', 'bike', 'run', 'strength', 'other']
const SPORT_FILL: Record<SeasonSport, string> = {
  swim: 'var(--sport-swim)',
  bike: 'var(--sport-bike)',
  run: 'var(--sport-run)',
  strength: 'var(--sport-strength)',
  other: 'var(--sport-other)',
}
const SPORT_NAME: Record<SeasonSport, string> = {
  swim: 'Swim',
  bike: 'Bike',
  run: 'Run',
  strength: 'Strength',
  other: 'Other',
}

/* ───────────── size ───────────── */
const wrap = ref<HTMLElement | null>(null)
const svgEl = ref<SVGSVGElement | null>(null)
const width = ref(720)
let ro: ResizeObserver | null = null

const L = 34
const R = 10
const plotW = computed(() => Math.max(120, width.value - L - R))
const narrow = computed(() => width.value < 560)

const total = computed(() => props.data.days.length)
const todayIdx = computed(() => dayIndex(props.data.today, props.data.start))

/* ───────────── view ───────────── */
const view = ref<SeasonView>({ start: 0, span: 1 })
const ppd = computed(() => plotW.value / view.value.span)
const daily = computed(() => ppd.value >= DAILY_MIN_PX)
const level = computed<ZoomLevel>(() => levelOf(view.value.span, total.value))
const xOf = (i: number) => L + (i - view.value.start) * ppd.value

function setView(v: SeasonView) {
  view.value = clampView(v, total.value)
}

let raf = 0
function animateTo(target: SeasonView) {
  cancelAnimationFrame(raf)
  const to = clampView(target, total.value)
  const reduce = import.meta.client && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  if (reduce) {
    view.value = to
    return
  }
  const from = { ...view.value }
  const t0 = performance.now()
  const step = (t: number) => {
    const k = Math.min(1, (t - t0) / 240)
    const e = 1 - (1 - k) ** 3
    view.value = clampView(
      { start: from.start + (to.start - from.start) * e, span: from.span + (to.span - from.span) * e },
      total.value,
    )
    if (k < 1) raf = requestAnimationFrame(step)
  }
  raf = requestAnimationFrame(step)
}

function goLevel(l: ZoomLevel) {
  if (l === 'season') return animateTo({ start: 0, span: total.value })
  const sel = props.selected ? dayIndex(props.selected.start, props.data.start) : null
  const centre = hoverIdx.value ?? sel ?? Math.min(todayIdx.value, total.value - 1)
  animateTo(centerOn(view.value, centre, LEVEL_SPAN[l], total.value))
}

/** Frame [from, to] (ISO dates) — used when a race is picked. */
function focusRange(from: string, to: string) {
  const a = Math.max(0, dayIndex(from, props.data.start))
  const b = Math.min(total.value - 1, dayIndex(to, props.data.start))
  animateTo(clampView({ start: a, span: Math.max(MIN_SPAN, b - a + 1) }, total.value))
}

function resetView() {
  view.value = { start: 0, span: total.value }
}
watch(() => [props.data.start, props.data.end], resetView, { immediate: true })

defineExpose({ goLevel, focusRange, view })

/* ───────────── lanes ───────────── */
const lanes = computed(() => {
  const TOP_H = props.layers.phases || props.layers.races ? 34 : 6
  let y = TOP_H
  const loadOn = props.layers.plan || props.layers.actual
  const load = loadOn ? { y: y + 14, h: narrow.value ? 118 : 150 } : null
  if (load) y = load.y + load.h
  const fitOn = props.layers.ctl || props.layers.atl
  const fit = fitOn ? { y: y + 20, h: narrow.value ? 88 : 104 } : null
  if (fit) y = fit.y + fit.h
  const tsb = props.layers.tsb ? { y: y + 18, h: narrow.value ? 46 : 54 } : null
  if (tsb) y = tsb.y + tsb.h
  const markers = props.layers.markers ? { y: y + 14 } : null
  if (markers) y = markers.y + 6
  const wellness = props.layers.wellness ? { y: y + 14 } : null
  if (wellness) y = wellness.y + 6
  const axisY = y + 10
  return { load, fit, tsb, markers, wellness, axisY, bottom: axisY, height: axisY + 18 }
})

/* ───────────── visible slices ───────────── */
const visible = computed(() => {
  const i0 = Math.max(0, Math.floor(view.value.start) - 1)
  const i1 = Math.min(total.value - 1, Math.ceil(view.value.start + view.value.span) + 1)
  return { i0, i1 }
})

type Slot = {
  key: string
  idx: number
  len: number
  x: number
  w: number
  bx: number
  bw: number
  start: string
  end: string
  actual: Record<SeasonSport, number>
  actualTotal: number
  planned: number
}

const weekIdx = computed(() => props.data.weeks.map((w) => dayIndex(w.weekStart, props.data.start)))

const slots = computed<Slot[]>(() => {
  const { i0, i1 } = visible.value
  const m = props.metric
  const scale = m === 'time' ? 1 / 60 : 1
  const out: Slot[] = []
  const mk = (idx: number, len: number, key: string, start: string, end: string, row: SeasonDay | SeasonWeek): Slot => {
    const x = xOf(idx)
    const w = len * ppd.value
    const bw = Math.max(1.5, Math.min(24, w * 0.7))
    const by = m === 'time' ? row.minBySport : row.loadBySport
    const actual = { swim: 0, bike: 0, run: 0, strength: 0, other: 0 } as Record<SeasonSport, number>
    for (const s of SPORTS) actual[s] = by[s] * scale
    return {
      key,
      idx,
      len,
      x,
      w,
      bx: x + (w - bw) / 2,
      bw,
      start,
      end,
      actual,
      actualTotal: (m === 'time' ? row.actualMin : row.load) * scale,
      planned: (m === 'time' ? row.plannedMin : row.plannedLoad) * scale,
    }
  }
  if (daily.value) {
    for (let i = i0; i <= i1; i++) {
      const d = props.data.days[i]!
      out.push(mk(i, 1, d.date, d.date, d.date, d))
    }
  } else {
    props.data.weeks.forEach((w, k) => {
      const wi = weekIdx.value[k]!
      if (wi + 7 < i0 || wi > i1) return
      const s = Math.max(0, wi)
      const e = Math.min(total.value - 1, wi + 6)
      out.push(mk(s, e - s + 1, w.weekStart, props.data.days[s]!.date, props.data.days[e]!.date, w))
    })
  }
  return out
})

/* ───────────── load lane ───────────── */
const loadScale = computed(() => {
  let mx = 0
  for (const s of slots.value) {
    if (props.layers.actual) mx = Math.max(mx, s.actualTotal)
    if (props.layers.plan) mx = Math.max(mx, s.planned)
  }
  const max = niceMax(mx * 1.05)
  return { max, ticks: [0, max / 2, max] }
})
const loadY = (v: number) => {
  const ln = lanes.value.load
  if (!ln) return 0
  return ln.y + ln.h - (Math.min(v, loadScale.value.max) / loadScale.value.max) * ln.h
}

const GAP = 2
const bars = computed(() => {
  const ln = lanes.value.load
  if (!ln || !props.layers.actual) return []
  const base = ln.y + ln.h
  const out: Array<{ key: string; d: string; fill: string }> = []
  for (const s of slots.value) {
    if (s.actualTotal <= 0) continue
    const present = SPORTS.filter((k) => s.actual[k] > 0)
    let cum = 0
    present.forEach((k, j) => {
      const h = (s.actual[k] / loadScale.value.max) * ln.h
      const top = base - cum - h
      cum += h
      const isTop = j === present.length - 1
      const gap = !isTop && h > GAP + 1 ? GAP : 0
      const d = isTop
        ? roundedTopBar(s.bx, Math.max(ln.y, top), s.bw, Math.min(h, base - ln.y), Math.min(4, s.bw / 3))
        : `M${s.bx},${top + gap}h${s.bw}v${h - gap}h${-s.bw}Z`
      if (d) out.push({ key: `${s.key}-${k}`, d, fill: SPORT_FILL[k] })
    })
  }
  return out
})

const ghosts = computed(() => {
  const ln = lanes.value.load
  if (!ln || !props.layers.plan) return []
  const base = ln.y + ln.h
  return slots.value
    .filter((s) => s.planned > 0)
    .map((s) => {
      const top = loadY(s.planned)
      const pad = 1.5
      return { key: s.key, d: `M${s.bx - pad},${base}V${top}H${s.bx + s.bw + pad}V${base}` }
    })
})

/* ───────────── day-level session labels ───────────── */
const plannedByDate = computed(() => {
  const m = new Map<string, SeasonResponse['planned']>()
  for (const p of props.data.planned) {
    if (p.type === 'rest') continue
    const l = m.get(p.date) ?? []
    l.push(p)
    m.set(p.date, l)
  }
  return m
})
const actsByDate = computed(() => {
  const m = new Map<string, SeasonResponse['activities']>()
  for (const a of props.data.activities) {
    const l = m.get(a.date) ?? []
    l.push(a)
    m.set(a.date, l)
  }
  return m
})
const dayLabels = computed(() => {
  const ln = lanes.value.load
  if (!ln || !daily.value || ppd.value < DAY_LABEL_PX) return []
  return slots.value.map((s) => {
    const room = s.x + s.w - (s.bx + s.bw) - 10
    const chars = Math.max(4, Math.floor(room / 6))
    const cut = (t: string) => (t.length > chars ? `${t.slice(0, chars - 1)}…` : t)
    const rows: Array<{ text: string; sport: string; kind: 'plan' | 'done' }> = []
    for (const p of plannedByDate.value.get(s.start) ?? [])
      rows.push({ text: cut(`${p.title} · ${fmtMinutes(p.durationMin)}`), sport: p.type, kind: 'plan' })
    for (const a of actsByDate.value.get(s.start) ?? [])
      rows.push({ text: cut(`${a.title || a.sport} · ${fmtMinutes(a.durationMin)}`), sport: a.sport, kind: 'done' })
    return { key: s.key, x: s.bx + s.bw + 8, y: ln.y + 10, rows: rows.slice(0, Math.floor(ln.h / 14)) }
  })
})

/* ───────────── fitness lane ───────────── */
function smooth(c: Array<{ x: number; y: number }>) {
  if (c.length < 2) return c.length ? `M${c[0]!.x},${c[0]!.y}` : ''
  let d = `M${c[0]!.x.toFixed(1)},${c[0]!.y.toFixed(1)}`
  for (let i = 0; i < c.length - 1; i++) {
    const p0 = c[i === 0 ? 0 : i - 1]!
    const p1 = c[i]!
    const p2 = c[i + 1]!
    const p3 = c[i + 2 < c.length ? i + 2 : i + 1]!
    d += ` C${(p1.x + (p2.x - p0.x) / 6).toFixed(1)},${(p1.y + (p2.y - p0.y) / 6).toFixed(1)} ${(p2.x - (p3.x - p1.x) / 6).toFixed(1)},${(p2.y - (p3.y - p1.y) / 6).toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`
  }
  return d
}

const fitScale = computed(() => {
  const { i0, i1 } = visible.value
  let mx = 0
  for (let i = i0; i <= i1; i++) {
    const d = props.data.days[i]!
    if (props.layers.ctl && d.ctl !== null) mx = Math.max(mx, d.ctl)
    if (props.layers.atl && d.atl !== null) mx = Math.max(mx, d.atl)
  }
  const max = niceMax(mx * 1.08 || 10)
  return { max, ticks: [0, max / 2, max] }
})
const fitY = (v: number) => {
  const ln = lanes.value.fit
  if (!ln) return 0
  return ln.y + ln.h - (Math.max(0, Math.min(v, fitScale.value.max)) / fitScale.value.max) * ln.h
}

function seriesPaths(key: 'ctl' | 'atl' | 'tsb', y: (v: number) => number) {
  const { i0, i1 } = visible.value
  const hist: Array<{ x: number; y: number }> = []
  const proj: Array<{ x: number; y: number }> = []
  for (let i = i0; i <= i1; i++) {
    const d = props.data.days[i]!
    const v = d[key]
    if (v === null) continue
    const pt = { x: xOf(i + 0.5), y: y(v) }
    if (i <= todayIdx.value) hist.push(pt)
    if (i >= todayIdx.value) proj.push(pt)
  }
  return { hist: smooth(hist), proj: smooth(proj), histPts: hist }
}
const ctlPaths = computed(() => (lanes.value.fit && props.layers.ctl ? seriesPaths('ctl', fitY) : null))
const atlPaths = computed(() => (lanes.value.fit && props.layers.atl ? seriesPaths('atl', fitY) : null))
const ctlArea = computed(() => {
  const ln = lanes.value.fit
  const p = ctlPaths.value
  if (!ln || !p || p.histPts.length < 2) return ''
  const first = p.histPts[0]!
  const last = p.histPts[p.histPts.length - 1]!
  return `${p.hist} L${last.x},${ln.y + ln.h} L${first.x},${ln.y + ln.h} Z`
})

/* target race CTL end label */
const raceCtl = computed(() => {
  const t = props.data.selectedRace ?? props.data.targetRace
  const ln = lanes.value.fit
  if (!t || !ln || !props.layers.ctl) return null
  const i = dayIndex(t.date, props.data.start)
  const d = props.data.days[i]
  if (!d || d.ctl === null) return null
  const x = xOf(i + 0.5)
  if (x < L || x > L + plotW.value) return null
  return { x, y: fitY(d.ctl), v: d.ctl }
})

/* ───────────── form lane ───────────── */
const TSB_MIN = -40
const TSB_MAX = 30
const tsbY = (v: number) => {
  const ln = lanes.value.tsb
  if (!ln) return 0
  const c = Math.max(TSB_MIN, Math.min(TSB_MAX, v))
  return ln.y + ln.h - ((c - TSB_MIN) / (TSB_MAX - TSB_MIN)) * ln.h
}
const tsb = computed(() => {
  const ln = lanes.value.tsb
  if (!ln) return null
  const p = seriesPaths('tsb', tsbY)
  const zero = tsbY(0)
  const all: Array<{ x: number; y: number }> = []
  const { i0, i1 } = visible.value
  for (let i = i0; i <= i1; i++) {
    const v = props.data.days[i]!.tsb
    if (v !== null) all.push({ x: xOf(i + 0.5), y: tsbY(v) })
  }
  const area =
    all.length > 1
      ? `M${all[0]!.x},${zero} ${all.map((q) => `L${q.x.toFixed(1)},${q.y.toFixed(1)}`).join(' ')} L${all[all.length - 1]!.x},${zero} Z`
      : ''
  return { ...p, zero, area }
})

/* ───────────── top lane: phases + races ───────────── */
const phaseRects = computed(() => {
  if (!props.layers.phases) return []
  return props.data.phases
    .map((p) => {
      const a = dayIndex(p.start, props.data.start)
      const b = dayIndex(p.end, props.data.start) + 1
      const x0 = Math.max(L, xOf(a))
      const x1 = Math.min(L + plotW.value, xOf(b))
      if (x1 <= x0) return null
      const w = x1 - x0
      const label = PHASE_LABELS[p.phase as PlanPhase] ?? p.phase
      const weeks = p.fromWeek === p.toWeek ? `wk ${p.fromWeek}` : `wk ${p.fromWeek}–${p.toWeek}`
      const full = `${label} · ${weeks}`
      const text = full.length * 5.6 + 10 < w ? full : label.length * 5.6 + 8 < w ? label : ''
      return { key: `${p.start}-${p.phase}`, x: x0, w, fill: PHASE_FILL[p.phase], color: PHASE_TEXT[p.phase], text, boundary: xOf(a) }
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
})

const raceFlags = computed(() => {
  if (!props.layers.races) return []
  const flags = props.data.races
    .map((r) => {
      const i = dayIndex(r.date, props.data.start)
      const x = xOf(i + 0.5)
      if (x < L - 2 || x > L + plotW.value + 2) return null
      const color =
        r.priority === 'A' ? 'var(--accent)' : r.priority === 'B' ? 'var(--ink)' : 'var(--mute-2)'
      return { r, x, color, label: `${r.priority ?? '–'} · ${r.name}` }
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
  // Hide labels that would collide with the next flag or run off the edge.
  return flags.map((f, k) => {
    const next = flags[k + 1]
    const room = (next ? next.x : L + plotW.value) - f.x - 14
    const chars = Math.floor(room / 5.8)
    const label = chars >= 6 ? (f.label.length > chars ? `${f.label.slice(0, chars - 1)}…` : f.label) : f.r.priority ?? ''
    return { ...f, label }
  })
})

/* ───────────── events lane ───────────── */
const markerDots = computed(() => {
  const ln = lanes.value.markers
  if (!ln) return []
  const seen = new Set<string>()
  const out: Array<{ key: string; x: number; y: number; kind: 'test' | 'key'; label: string }> = []
  for (const m of props.data.markers) {
    const k = `${m.date}-${m.kind}`
    if (seen.has(k)) continue
    seen.add(k)
    const x = xOf(dayIndex(m.date, props.data.start) + 0.5)
    if (x < L - 6 || x > L + plotW.value + 6) continue
    out.push({ key: k, x, y: ln.y, kind: m.kind, label: m.label })
  }
  return out
})

const wellnessDots = computed(() => {
  const ln = lanes.value.wellness
  if (!ln) return []
  const out: Array<{ key: string; x: number; y: number; status: 'low' | 'normal' | 'high'; r: number }> = []
  if (ppd.value >= 4) {
    const { i0, i1 } = visible.value
    for (let i = i0; i <= i1; i++) {
      const d = props.data.days[i]!
      if (!d.hrvStatus) continue
      out.push({ key: d.date, x: xOf(i + 0.5), y: ln.y, status: d.hrvStatus, r: Math.min(4, Math.max(2.5, ppd.value * 0.28)) })
    }
  } else {
    for (const s of slots.value) {
      const w = props.data.weeks.find((x) => x.weekStart === s.key)
      if (!w || w.hrvLow + w.hrvNormal + w.hrvHigh === 0) continue
      const status = w.hrvLow >= 2 && w.hrvLow >= w.hrvHigh ? 'low' : w.hrvHigh >= 2 && w.hrvHigh > w.hrvLow ? 'high' : 'normal'
      out.push({ key: s.key, x: s.x + s.w / 2, y: ln.y, status, r: 4 })
    }
  }
  return out
})

/* ───────────── axis ───────────── */
const ticks = computed(() => {
  const { i0, i1 } = visible.value
  const out: Array<{ x: number; label: string; major: boolean }> = []
  const lv = level.value
  const minGap = narrow.value ? 46 : 58
  let lastX = -Infinity
  for (let i = i0; i <= i1; i++) {
    const iso = props.data.days[i]!.date
    const dt = new Date(`${iso}T00:00:00Z`)
    const dom = dt.getUTCDate()
    const dow = dt.getUTCDay()
    let label: string | null = null
    let major = false
    if (lv === 'season') {
      if (dom === 1) {
        label = fmtDate(iso, { month: 'short' })
        major = true
      } else if (dow === 1 && ppd.value * 7 >= 34) label = String(dom)
    } else if (lv === 'block') {
      if (dow === 1) {
        label = fmtDate(iso, { day: 'numeric', month: 'short' })
        major = dom <= 7
      }
    } else {
      label = fmtDate(iso, ppd.value >= 70 ? { weekday: 'short', day: 'numeric', month: 'short' } : { weekday: 'narrow', day: 'numeric' })
      major = dow === 1
    }
    if (!label) continue
    const x = lv === 'season' || lv === 'block' ? xOf(i) : xOf(i + 0.5)
    if (x < L || x > L + plotW.value) continue
    if (x - lastX < minGap && !major) continue
    lastX = x
    out.push({ x, label, major })
  }
  return out
})

const todayX = computed(() => {
  const x = xOf(todayIdx.value + 0.5)
  return x >= L && x <= L + plotW.value ? x : null
})

/* ───────────── selection + hover ───────────── */
const selRect = computed(() => {
  const s = props.selected
  if (!s) return null
  const a = Math.max(L, xOf(dayIndex(s.start, props.data.start)))
  const b = Math.min(L + plotW.value, xOf(dayIndex(s.end, props.data.start) + 1))
  return b > a ? { x: a, w: b - a } : null
})

const hoverIdx = ref<number | null>(null)
const hoverSlot = computed(() => {
  const h = hoverIdx.value
  if (h === null) return null
  return slots.value.find((s) => h >= s.idx && h < s.idx + s.len) ?? null
})
const hoverX = computed(() => (hoverSlot.value ? hoverSlot.value.x + hoverSlot.value.w / 2 : null))

const readout = computed(() => {
  const s = hoverSlot.value
  if (!s) return null
  const isWeek = s.len > 1 || !daily.value
  const days = props.data.days.slice(s.idx, s.idx + s.len)
  const lastDay = days[days.length - 1]!
  const fit = [...days].reverse().find((d) => d.ctl !== null) ?? null
  const week = isWeek ? props.data.weeks.find((w) => w.weekStart === s.key) : null
  const phase = week?.phase ?? props.data.phases.find((p) => s.start >= p.start && s.start <= p.end)?.phase ?? null
  const races = props.data.races.filter((r) => r.date >= s.start && r.date <= s.end)
  const markers = props.data.markers.filter((m) => m.date >= s.start && m.date <= s.end)
  const hrv = !isWeek ? days[0]!.hrv : null
  const hrvStatus = !isWeek ? days[0]!.hrvStatus : null
  const plannedMin = days.reduce((a, d) => a + d.plannedMin, 0)
  const actualMin = days.reduce((a, d) => a + d.actualMin, 0)
  const load = days.reduce((a, d) => a + d.load, 0)
  const plannedLoad = days.reduce((a, d) => a + d.plannedLoad, 0)
  const bySport = SPORTS.map((k) => ({
    k,
    v: days.reduce((a, d) => a + (props.metric === 'time' ? d.minBySport[k] : d.loadBySport[k]), 0),
  })).filter((x) => x.v > 0)
  return {
    title: isWeek
      ? `Week of ${fmtDate(s.start, { day: 'numeric', month: 'short' })}`
      : fmtDate(s.start, { weekday: 'short', day: 'numeric', month: 'short', year: '2-digit' }),
    weekNumber: week?.weekNumber ?? null,
    phase: phase ? (PHASE_LABELS[phase as PlanPhase] ?? phase) : null,
    projected: lastDay.projected,
    plannedMin,
    plannedLoad,
    actualMin,
    load,
    bySport,
    fit,
    hrv,
    hrvStatus,
    races,
    markers: markers.slice(0, 3),
  }
})
const readoutLeft = computed(() => {
  const x = hoverX.value ?? 0
  return x > width.value / 2 ? { right: `${width.value - x + 12}px` } : { left: `${x + 12}px` }
})

/* ───────────── pointer interaction ───────────── */
function localX(e: { clientX: number }) {
  const r = svgEl.value?.getBoundingClientRect()
  return r ? e.clientX - r.left : 0
}
function idxAtX(px: number) {
  const i = Math.floor(view.value.start + (px - L) / ppd.value)
  return Math.max(0, Math.min(total.value - 1, i))
}

const pointers = new Map<number, { x: number }>()
let drag: { x0: number; view: SeasonView; moved: boolean } | null = null
let pinch: { dist: number; view: SeasonView; anchor: number } | null = null

function onPointerDown(e: PointerEvent) {
  if (e.button !== 0 && e.pointerType === 'mouse') return
  ;(e.currentTarget as Element).setPointerCapture?.(e.pointerId)
  pointers.set(e.pointerId, { x: localX(e) })
  cancelAnimationFrame(raf)
  if (pointers.size === 1) {
    drag = { x0: localX(e), view: { ...view.value }, moved: false }
  } else if (pointers.size === 2) {
    const [a, b] = [...pointers.values()]
    pinch = {
      dist: Math.max(10, Math.abs(a!.x - b!.x)),
      view: { ...view.value },
      anchor: Math.min(1, Math.max(0, ((a!.x + b!.x) / 2 - L) / plotW.value)),
    }
    drag = null
  }
}

function onPointerMove(e: PointerEvent) {
  const x = localX(e)
  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x })
  if (pinch && pointers.size >= 2) {
    const [a, b] = [...pointers.values()]
    const dist = Math.max(10, Math.abs(a!.x - b!.x))
    setView(zoomAt(pinch.view, pinch.dist / dist, pinch.anchor, total.value))
    return
  }
  if (drag) {
    const dx = x - drag.x0
    if (Math.abs(dx) > 4) drag.moved = true
    if (drag.moved) {
      setView(panBy(drag.view, -dx / ppd.value, total.value))
      if (e.pointerType !== 'mouse') hoverIdx.value = null
      return
    }
  }
  if (e.pointerType === 'mouse') hoverIdx.value = x >= L && x <= L + plotW.value ? idxAtX(x) : null
}

function onPointerUp(e: PointerEvent) {
  const wasClick = drag && !drag.moved && pointers.size === 1
  pointers.delete(e.pointerId)
  if (wasClick) {
    const x = localX(e)
    if (x >= L && x <= L + plotW.value) selectAt(idxAtX(x))
  }
  if (pointers.size < 2) pinch = null
  drag = null
}
function onPointerCancel(e: PointerEvent) {
  pointers.delete(e.pointerId)
  pinch = null
  drag = null
}

function selectAt(i: number) {
  hoverIdx.value = i
  const s = hoverSlot.value
  if (!s) return
  const sel = { start: s.start, end: s.end }
  if (props.selected && props.selected.start === sel.start && props.selected.end === sel.end) emit('select', null)
  else emit('select', sel)
}

function onWheel(e: WheelEvent) {
  e.preventDefault()
  cancelAnimationFrame(raf)
  const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1
  const dx = e.deltaX * unit
  const dy = e.deltaY * unit
  const anchor = Math.min(1, Math.max(0, (localX(e) - L) / plotW.value))
  if (e.ctrlKey || e.metaKey) {
    // Trackpad pinch arrives as wheel + ctrlKey with small deltas.
    setView(zoomAt(view.value, Math.exp(dy * 0.012), anchor, total.value))
  } else if (Math.abs(dx) > Math.abs(dy) || e.shiftKey) {
    setView(panBy(view.value, (Math.abs(dx) > Math.abs(dy) ? dx : dy) / ppd.value, total.value))
  } else {
    setView(zoomAt(view.value, Math.exp(dy * 0.0025), anchor, total.value))
  }
}

function onKey(e: KeyboardEvent) {
  const v = view.value
  const big = e.shiftKey ? 0.5 : 0.15
  switch (e.key) {
    case 'ArrowLeft':
      animateTo(panBy(v, -Math.max(1, v.span * big), total.value))
      break
    case 'ArrowRight':
      animateTo(panBy(v, Math.max(1, v.span * big), total.value))
      break
    case '+':
    case '=':
      animateTo(zoomAt(v, 0.66, hoverAnchor(), total.value))
      break
    case '-':
    case '_':
      animateTo(zoomAt(v, 1.5, hoverAnchor(), total.value))
      break
    case 'Home':
      animateTo({ start: 0, span: v.span })
      break
    case 'End':
      animateTo({ start: total.value, span: v.span })
      break
    case 't':
    case 'T':
      animateTo(centerOn(v, todayIdx.value, v.span, total.value))
      break
    case '0':
      animateTo({ start: 0, span: total.value })
      break
    case 'Enter':
    case ' ':
      selectAt(hoverIdx.value ?? Math.floor(v.start + v.span / 2))
      break
    case 'Escape':
      emit('select', null)
      break
    default:
      return
  }
  e.preventDefault()
}
function hoverAnchor() {
  if (hoverIdx.value === null) return 0.5
  return Math.min(1, Math.max(0, (hoverIdx.value + 0.5 - view.value.start) / view.value.span))
}

onMounted(() => {
  if (wrap.value) {
    width.value = wrap.value.clientWidth
    ro = new ResizeObserver(([entry]) => {
      if (entry) width.value = Math.round(entry.contentRect.width)
    })
    ro.observe(wrap.value)
  }
  svgEl.value?.addEventListener('wheel', onWheel, { passive: false })
})
onBeforeUnmount(() => {
  ro?.disconnect()
  svgEl.value?.removeEventListener('wheel', onWheel)
  cancelAnimationFrame(raf)
})

const LEVELS: Array<{ id: ZoomLevel; label: string }> = [
  { id: 'season', label: 'Season' },
  { id: 'block', label: 'Block' },
  { id: 'week', label: 'Week' },
  { id: 'day', label: 'Day' },
]
const rangeLabel = computed(() => {
  const a = isoAt(view.value.start, props.data.start)
  const b = isoAt(Math.min(total.value - 1, view.value.start + view.value.span - 0.01), props.data.start)
  return `${fmtDate(a, { day: 'numeric', month: 'short' })} – ${fmtDate(b, { day: 'numeric', month: 'short', year: 'numeric' })}`
})
const unit = computed(() => (props.metric === 'time' ? 'h' : 'TSS'))
const fmtVal = (v: number) => (props.metric === 'time' ? fmtMinutes(v) : Math.round(v).toString())
const fmtTick = (v: number) => (props.metric === 'time' ? `${Math.round(v * 10) / 10}` : Math.round(v).toString())
const ariaLabel = computed(
  () =>
    `Season timeline from ${props.data.start} to ${props.data.end}. Showing ${rangeLabel.value}, ${level.value} zoom. Use arrow keys to pan, plus and minus to zoom, Enter to open the day under the crosshair.`,
)
</script>

<template>
  <div class="select-none">
    <!-- Zoom row -->
    <div class="flex items-center justify-between gap-2 mb-2 flex-wrap">
      <div class="card-tight inline-flex p-0.5 shadow-soft" role="group" aria-label="Zoom level">
        <button
          v-for="l in LEVELS"
          :key="l.id"
          type="button"
          class="px-2.5 md:px-3 py-1.5 rounded-card-tight text-[11px] font-mono uppercase tracking-mono transition"
          :class="level === l.id ? 'bg-ink text-bg' : 'text-mute hover:text-ink'"
          :aria-pressed="level === l.id"
          @click="goLevel(l.id)"
        >
          {{ l.label }}
        </button>
      </div>
      <div class="text-[11px] font-mono uppercase tracking-mono text-mute tnum flex items-center gap-2">
        <span>{{ rangeLabel }}</span>
        <span class="text-mute-2 hidden sm:inline">· {{ daily ? 'daily' : 'weekly' }}</span>
      </div>
    </div>

    <div
      ref="wrap"
      class="relative rounded-card-tight focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      tabindex="0"
      role="application"
      :aria-label="ariaLabel"
      @keydown="onKey"
    >
      <svg
        ref="svgEl"
        :width="width"
        :height="lanes.height"
        :viewBox="`0 0 ${width} ${lanes.height}`"
        class="block cursor-crosshair"
        style="touch-action: pan-y"
        role="img"
        :aria-label="ariaLabel"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointercancel="onPointerCancel"
        @pointerleave="hoverIdx = null"
      >
        <defs>
          <clipPath id="sr-plot">
            <rect :x="L" y="0" :width="plotW" :height="lanes.height" />
          </clipPath>
          <clipPath v-if="tsb" id="sr-tsb-pos">
            <rect :x="L" :y="lanes.tsb!.y" :width="plotW" :height="Math.max(0, tsb.zero - lanes.tsb!.y)" />
          </clipPath>
          <clipPath v-if="tsb" id="sr-tsb-neg">
            <rect :x="L" :y="tsb.zero" :width="plotW" :height="Math.max(0, lanes.tsb!.y + lanes.tsb!.h - tsb.zero)" />
          </clipPath>
        </defs>

        <g clip-path="url(#sr-plot)">
          <!-- selection band -->
          <rect
            v-if="selRect"
            :x="selRect.x"
            y="0"
            :width="selRect.w"
            :height="lanes.bottom"
            fill="var(--ink)"
            fill-opacity="0.06"
          />

          <!-- phase bands -->
          <g v-if="layers.phases">
            <template v-for="p in phaseRects" :key="p.key">
              <rect :x="p.x + 0.5" y="3" :width="Math.max(0, p.w - 1)" height="15" rx="3" :fill="p.fill" />
              <text
                v-if="p.text"
                :x="p.x + 6"
                y="13.5"
                :fill="p.color"
                style="font-family: 'JetBrains Mono', monospace; font-size: 8.5px; letter-spacing: 0.08em; text-transform: uppercase"
              >{{ p.text }}</text>
              <line :x1="p.boundary" :x2="p.boundary" y1="20" :y2="lanes.bottom" stroke="var(--line)" stroke-width="1" />
            </template>
          </g>

          <!-- today -->
          <g v-if="todayX !== null">
            <line :x1="todayX" :x2="todayX" y1="20" :y2="lanes.bottom" stroke="var(--ink)" stroke-opacity="0.35" stroke-width="1" />
          </g>

          <!-- load lane -->
          <g v-if="lanes.load">
            <line
              v-for="t in loadScale.ticks"
              :key="`lt${t}`"
              :x1="L"
              :x2="L + plotW"
              :y1="loadY(t)"
              :y2="loadY(t)"
              stroke="var(--line)"
              stroke-width="1"
            />
            <path v-for="b in bars" :key="b.key" :d="b.d" :fill="b.fill" />
            <path
              v-for="g in ghosts"
              :key="`g${g.key}`"
              :d="g.d"
              fill="var(--ink)"
              fill-opacity="0.035"
              stroke="var(--ink)"
              stroke-opacity="0.55"
              stroke-width="1.25"
              stroke-dasharray="3 2"
              stroke-linejoin="round"
            />
            <g v-for="dl in dayLabels" :key="`dl${dl.key}`">
              <g v-for="(r, k) in dl.rows" :key="k" :transform="`translate(${dl.x},${dl.y + k * 14})`">
                <circle
                  cx="3"
                  cy="-3"
                  r="3"
                  :fill="r.kind === 'done' ? sportColor(r.sport) : 'none'"
                  :stroke="sportColor(r.sport)"
                  stroke-width="1.25"
                />
                <text x="10" y="0" fill="var(--ink-2)" style="font-family: Sora, sans-serif; font-size: 10px">{{ r.text }}</text>
              </g>
            </g>
          </g>

          <!-- fitness lane -->
          <g v-if="lanes.fit">
            <line
              v-for="t in fitScale.ticks"
              :key="`ft${t}`"
              :x1="L"
              :x2="L + plotW"
              :y1="fitY(t)"
              :y2="fitY(t)"
              stroke="var(--line)"
              stroke-width="1"
            />
            <path v-if="ctlArea" :d="ctlArea" fill="var(--ink)" fill-opacity="0.07" />
            <template v-if="atlPaths">
              <path :d="atlPaths.hist" fill="none" stroke="var(--accent)" stroke-width="1.5" stroke-linecap="round" />
              <path :d="atlPaths.proj" fill="none" stroke="var(--accent)" stroke-opacity="0.6" stroke-width="1.5" stroke-dasharray="4 3" />
            </template>
            <template v-if="ctlPaths">
              <path :d="ctlPaths.hist" fill="none" stroke="var(--ink)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
              <path :d="ctlPaths.proj" fill="none" stroke="var(--ink)" stroke-opacity="0.6" stroke-width="2" stroke-dasharray="5 4" stroke-linecap="round" />
            </template>
            <g v-if="raceCtl">
              <circle :cx="raceCtl.x" :cy="raceCtl.y" r="4.5" fill="var(--ink)" stroke="var(--surface)" stroke-width="2" />
              <text
                :x="raceCtl.x - 8"
                :y="raceCtl.y - 8"
                text-anchor="end"
                fill="var(--ink)"
                style="font-family: 'JetBrains Mono', monospace; font-size: 10px; font-weight: 700"
              >{{ raceCtl.v.toFixed(0) }} race day</text>
            </g>
          </g>

          <!-- form lane -->
          <g v-if="tsb && lanes.tsb">
            <path :d="tsb.area" fill="var(--positive)" fill-opacity="0.22" clip-path="url(#sr-tsb-pos)" />
            <path :d="tsb.area" fill="var(--warn)" fill-opacity="0.22" clip-path="url(#sr-tsb-neg)" />
            <line :x1="L" :x2="L + plotW" :y1="tsb.zero" :y2="tsb.zero" stroke="var(--mute)" stroke-width="1" />
            <path :d="tsb.hist" fill="none" stroke="var(--ink-2)" stroke-width="1.25" />
            <path :d="tsb.proj" fill="none" stroke="var(--ink-2)" stroke-opacity="0.5" stroke-width="1.25" stroke-dasharray="4 3" />
          </g>

          <!-- markers -->
          <g v-if="lanes.markers">
            <template v-for="m in markerDots" :key="m.key">
              <rect
                v-if="m.kind === 'test'"
                :x="m.x - 4"
                :y="m.y - 4"
                width="8"
                height="8"
                :transform="`rotate(45 ${m.x} ${m.y})`"
                fill="var(--ink)"
                stroke="var(--surface)"
                stroke-width="2"
                paint-order="stroke"
              />
              <circle v-else :cx="m.x" :cy="m.y" r="4" fill="var(--surface)" stroke="var(--ink)" stroke-width="1.75" />
            </template>
          </g>

          <!-- wellness -->
          <g v-if="lanes.wellness">
            <circle
              v-for="w in wellnessDots"
              :key="`w${w.key}`"
              :cx="w.x"
              :cy="w.y"
              :r="w.r"
              :fill="HRV_FILL[w.status]"
              stroke="var(--surface)"
              stroke-width="1.5"
            />
          </g>

          <!-- race flags (on top so they cross every lane) -->
          <g v-if="layers.races">
            <g v-for="f in raceFlags" :key="`r${f.r.id}`">
              <line
                :x1="f.x"
                :x2="f.x"
                y1="21"
                :y2="lanes.bottom"
                :stroke="f.color"
                :stroke-width="f.r.isTarget || f.r.isSelected ? 2 : 1.25"
                :stroke-dasharray="f.r.priority === 'A' ? undefined : '3 3'"
              />
              <path :d="`M${f.x},21 h9 l-3,4 l3,4 h-9 Z`" :fill="f.color" />
              <text
                :x="f.x + 12"
                y="29"
                fill="var(--ink)"
                :style="`font-family: 'JetBrains Mono', monospace; font-size: 9px; font-weight: ${f.r.isTarget || f.r.isSelected ? 700 : 500}`"
              >{{ f.label }}</text>
            </g>
          </g>

          <!-- hover crosshair -->
          <g v-if="hoverX !== null">
            <line :x1="hoverX" :x2="hoverX" y1="20" :y2="lanes.bottom" stroke="var(--ink)" stroke-width="1" stroke-opacity="0.45" />
            <circle
              v-if="lanes.fit && layers.ctl && readout?.fit?.ctl != null"
              :cx="hoverX"
              :cy="fitY(readout.fit.ctl)"
              r="4"
              fill="var(--ink)"
              stroke="var(--surface)"
              stroke-width="2"
            />
            <circle
              v-if="lanes.fit && layers.atl && readout?.fit?.atl != null"
              :cx="hoverX"
              :cy="fitY(readout.fit.atl)"
              r="4"
              fill="var(--accent)"
              stroke="var(--surface)"
              stroke-width="2"
            />
          </g>
        </g>

        <!-- y ticks (outside the clip) -->
        <g style="font-family: 'JetBrains Mono', monospace; font-size: 8.5px" fill="var(--mute-2)">
          <template v-if="lanes.load">
            <text v-for="t in loadScale.ticks.slice(1)" :key="`ly${t}`" :x="L - 5" :y="loadY(t) + 3" text-anchor="end">{{ fmtTick(t) }}</text>
            <text :x="L" :y="lanes.load.y - 5" fill="var(--mute)" style="letter-spacing: 0.12em">
              {{ metric === 'time' ? 'TIME · HOURS' : 'LOAD · TSS' }}{{ daily ? ' / DAY' : ' / WEEK' }}
            </text>
          </template>
          <template v-if="lanes.fit">
            <text v-for="t in fitScale.ticks.slice(1)" :key="`fy${t}`" :x="L - 5" :y="fitY(t) + 3" text-anchor="end">{{ Math.round(t) }}</text>
            <text :x="L" :y="lanes.fit.y - 5" fill="var(--mute)" style="letter-spacing: 0.12em">
              {{ layers.ctl ? 'FITNESS · CTL' : '' }}{{ layers.ctl && layers.atl ? ' / ' : '' }}{{ layers.atl ? 'FATIGUE · ATL' : '' }}
            </text>
          </template>
          <template v-if="lanes.tsb && tsb">
            <text :x="L - 5" :y="tsb.zero + 3" text-anchor="end">0</text>
            <text :x="L - 5" :y="tsbY(20) + 3" text-anchor="end">+20</text>
            <text :x="L - 5" :y="tsbY(-30) + 3" text-anchor="end">−30</text>
            <text :x="L" :y="lanes.tsb.y - 5" fill="var(--mute)" style="letter-spacing: 0.12em">FORM · TSB</text>
          </template>
          <text v-if="lanes.markers" :x="L - 5" :y="lanes.markers.y + 3" text-anchor="end" fill="var(--mute)">KEY</text>
          <text v-if="lanes.wellness" :x="L - 5" :y="lanes.wellness.y + 3" text-anchor="end" fill="var(--mute)">HRV</text>
        </g>

        <!-- x axis -->
        <g>
          <line :x1="L" :x2="L + plotW" :y1="lanes.axisY - 2" :y2="lanes.axisY - 2" stroke="var(--line)" stroke-width="1" />
          <g v-for="(t, k) in ticks" :key="`x${k}`">
            <line :x1="t.x" :x2="t.x" :y1="lanes.axisY - 2" :y2="lanes.axisY + 2" stroke="var(--mute-2)" stroke-width="1" />
            <text
              :x="t.x"
              :y="lanes.axisY + 13"
              text-anchor="middle"
              :fill="t.major ? 'var(--ink-2)' : 'var(--mute-2)'"
              style="font-family: 'JetBrains Mono', monospace; font-size: 9px"
            >{{ t.label }}</text>
          </g>
          <text
            v-if="todayX !== null"
            :x="todayX"
            y="19"
            text-anchor="middle"
            fill="var(--ink)"
            style="font-family: 'JetBrains Mono', monospace; font-size: 8px; letter-spacing: 0.12em"
          >{{ layers.phases ? '' : 'TODAY' }}</text>
        </g>
      </svg>

      <!-- Floating readout -->
      <div
        v-if="readout && hoverX !== null"
        class="absolute top-9 card-tight shadow-lift px-3 py-2.5 text-[11px] font-mono leading-tight pointer-events-none w-[196px] z-10"
        :style="readoutLeft"
        aria-hidden="true"
      >
        <div class="flex items-baseline justify-between gap-2 mb-1.5">
          <span class="text-ink font-bold">{{ readout.title }}</span>
          <span v-if="readout.projected" class="text-[11px] uppercase tracking-mono text-mute-2">plan</span>
        </div>
        <div v-if="readout.phase || readout.weekNumber" class="text-[11px] uppercase tracking-mono text-mute mb-2">
          {{ readout.phase }}<template v-if="readout.weekNumber"> · wk {{ readout.weekNumber }}</template>
        </div>
        <div v-for="r in readout.races" :key="r.id" class="flex items-center gap-1.5 mb-1.5 text-ink">
          <span class="w-2 h-2 rounded-sm shrink-0" :style="{ background: r.priority === 'A' ? 'var(--accent)' : 'var(--ink)' }" />
          <span class="truncate">{{ r.priority ?? '–' }} · {{ r.name }}</span>
        </div>
        <div v-if="layers.plan" class="flex justify-between gap-3">
          <span class="text-mute flex items-center gap-1.5"><span class="w-3 h-0 border-t border-dashed border-ink/60" />Plan</span>
          <span class="text-ink tnum">{{ fmtMinutes(readout.plannedMin) }}<span v-if="readout.plannedLoad" class="text-mute-2"> · ~{{ readout.plannedLoad }}</span></span>
        </div>
        <div v-if="layers.actual" class="flex justify-between gap-3 mt-0.5">
          <span class="text-mute">Done</span>
          <span class="text-ink font-bold tnum">{{ fmtMinutes(readout.actualMin) }}<span class="text-mute font-normal"> · {{ readout.load }}</span></span>
        </div>
        <div v-for="s in readout.bySport" :key="s.k" class="flex justify-between gap-3 mt-0.5 pl-1">
          <span class="text-mute flex items-center gap-1.5"><span class="w-2.5 h-[3px] rounded" :style="{ background: SPORT_FILL[s.k] }" />{{ SPORT_NAME[s.k] }}</span>
          <span class="text-ink-2 tnum">{{ fmtVal(s.v) }}</span>
        </div>
        <div v-if="readout.fit && (layers.ctl || layers.atl || layers.tsb)" class="mt-1.5 pt-1.5 border-t border-line/70 space-y-0.5">
          <div v-if="layers.ctl" class="flex justify-between gap-3">
            <span class="text-mute flex items-center gap-1.5"><span class="w-3 h-[2px] bg-ink rounded" />Fitness</span>
            <span class="text-ink font-bold tnum">{{ readout.fit.ctl?.toFixed(1) ?? '—' }}</span>
          </div>
          <div v-if="layers.atl" class="flex justify-between gap-3">
            <span class="text-mute flex items-center gap-1.5"><span class="w-3 h-[2px] bg-accent rounded" />Fatigue</span>
            <span class="text-ink tnum">{{ readout.fit.atl?.toFixed(1) ?? '—' }}</span>
          </div>
          <div v-if="layers.tsb" class="flex justify-between gap-3">
            <span class="text-mute">Form</span>
            <span class="tnum font-bold" :class="(readout.fit.tsb ?? 0) >= 0 ? 'text-positive' : 'text-warn'">
              {{ readout.fit.tsb !== null ? (readout.fit.tsb > 0 ? '+' : '') + readout.fit.tsb.toFixed(1) : '—' }}
            </span>
          </div>
        </div>
        <div v-if="readout.hrvStatus && layers.wellness" class="mt-1.5 pt-1.5 border-t border-line/70 flex justify-between gap-3">
          <span class="text-mute flex items-center gap-1.5">
            <span class="w-2 h-2 rounded-full" :style="{ background: HRV_FILL[readout.hrvStatus] }" />
            {{ HRV_LABEL[readout.hrvStatus].replace('HRV ', '') }}
          </span>
          <span class="text-ink tnum">{{ readout.hrv }} ms</span>
        </div>
        <div v-if="readout.markers.length && layers.markers" class="mt-1.5 pt-1.5 border-t border-line/70 space-y-0.5">
          <div v-for="(m, k) in readout.markers" :key="k" class="text-ink-2 truncate">
            {{ m.kind === 'test' ? '◆' : '○' }} {{ m.label }}
          </div>
        </div>
        <div class="mt-1.5 text-[11px] uppercase tracking-mono text-mute-2">{{ unit === 'h' ? 'Time' : 'Load' }} · tap for sessions</div>
      </div>
    </div>

    <SeasonMiniMap
      class="mt-2"
      :data="data"
      :view="view"
      :width="width"
      :gutter-left="L"
      :gutter-right="R"
      @update:view="setView"
    />
  </div>
</template>

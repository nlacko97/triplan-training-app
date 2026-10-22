<script setup lang="ts">
import type { ResolvedStep } from '~~/shared/workout/resolve'
import { fmtClock, fmtDistance, fmtDuration } from '~~/shared/workout/format'

/**
 * Workout profile in the intervals.icu style: one block per step, width =
 * time, height = intensity relative to threshold, fill = training zone. Ramps
 * are slopes. Untargeted steps sit low in the neutral line colour, and
 * freeride steps get a dashed outline. Hover (or tap) shows the step.
 * Selecting a step emits its doc path so the editor can jump to the line.
 *
 * `editable`: drag a bar's right edge to change its length, or its top to
 * change its intensity. The scale is frozen during a drag so bars don't jump
 * under the pointer. Emits snapped values; the builder rewrites the text.
 */
const props = withDefaults(
  defineProps<{
    timeline: ResolvedStep[]
    /** Highlight every repetition of this doc path (`"1.0"`). */
    selected?: string | null
    compact?: boolean
    /** What 100 % means here: "FTP", "Threshold pace", "LTHR". */
    thresholdLabel?: string
    editable?: boolean
  }>(),
  { selected: null, compact: false, thresholdLabel: 'Threshold', editable: false },
)

const emit = defineEmits<{
  select: [path: number[]]
  /** New length in seconds for the step at `path`. `done` on pointer up. */
  resize: [path: number[], seconds: number, done: boolean]
  /** New intensity (fraction of threshold) for the step at `path`. */
  retarget: [path: number[], frac: number, done: boolean]
}>()

const W = 1000
const H = computed(() => (props.compact ? 48 : 180))
const liveTotal = computed(() => props.timeline.reduce((a, s) => a + s.duration, 0))
/* Frozen scales while dragging. */
const frozen = ref<{ total: number; yMax: number } | null>(null)
const total = computed(() => (frozen.value ? Math.max(frozen.value.total, liveTotal.value) : liveTotal.value))

const NO_TARGET = 0.32
const level = (s: ResolvedStep, which: 'start' | 'end') => s.intensity?.[which] ?? NO_TARGET

const yMax = computed(() => {
  if (frozen.value) return frozen.value.yMax
  const peak = Math.max(1, ...props.timeline.map((s) => Math.max(level(s, 'start'), level(s, 'end'))))
  return Math.min(2, Math.max(1.2, peak * 1.08))
})
const y = (v: number) => H.value - (Math.min(v, yMax.value) / yMax.value) * H.value

type Shape = { key: string; idx: number; points: string; fill: string; dashed: boolean; muted: boolean; x: number; w: number }

const shapes = computed<Shape[]>(() => {
  if (!total.value) return []
  return props.timeline.map((s, idx) => {
    const x0 = (s.start / total.value) * W
    const x1 = ((s.start + s.duration) / total.value) * W
    const y0 = y(level(s, 'start'))
    const y1 = y(level(s, 'end'))
    const k = s.path.join('.')
    return {
      key: `${idx}`,
      idx,
      x: x0,
      w: x1 - x0,
      points: `${x0},${H.value} ${x0},${y0} ${x1},${y1} ${x1},${H.value}`,
      fill: s.intensity || s.step.maxeffort ? zoneColor(s.zone) : 'var(--line)',
      dashed: !!s.step.freeride,
      muted: !!props.selected && props.selected !== k,
    }
  })
})

const thresholdY = computed(() => y(1))

/* ── time axis ── */
const ticks = computed(() => {
  const t = total.value
  if (!t || props.compact) return []
  const step = t <= 1800 ? 300 : t <= 5400 ? 900 : t <= 10800 ? 1800 : 3600
  const out: Array<{ left: number; label: string }> = []
  for (let s = step; s < t - step * 0.4; s += step) {
    const h = Math.floor(s / 3600)
    const m = Math.floor((s % 3600) / 60)
    out.push({ left: (s / t) * 100, label: h ? `${h}:${String(m).padStart(2, '0')}` : `${m}m` })
  }
  return out
})

/* ── hover ── */
const hover = ref<number | null>(null)
const root = ref<HTMLElement | null>(null)

function idxAt(clientX: number): number | null {
  const el = root.value
  if (!el || !total.value) return null
  const r = el.getBoundingClientRect()
  const t = ((clientX - r.left) / r.width) * total.value
  const i = props.timeline.findIndex((s) => t >= s.start && t < s.start + s.duration)
  return i >= 0 ? i : t >= total.value ? props.timeline.length - 1 : null
}
/* ── drag handles ── */
type Handle = { mode: 'width' | 'height'; idx: number }
const handle = ref<Handle | null>(null)
const drag = ref<(Handle & { path: number[]; startClientX: number; barLeftPx: number; pxPerSec: number; rect: DOMRect }) | null>(null)
let justDragged = false
let raf = 0

function geometry(idx: number, rect: DOMRect) {
  const s = props.timeline[idx]!
  const pxPerSec = rect.width / total.value
  const left = rect.left + s.start * pxPerSec
  const right = left + s.duration * pxPerSec
  return { s, left, right, pxPerSec }
}

/** Which handle (if any) is under the pointer. */
function handleAt(e: PointerEvent): Handle | null {
  if (!props.editable || !root.value || !total.value) return null
  const rect = root.value.getBoundingClientRect()
  const i = idxAt(e.clientX)
  for (const idx of [i, i != null ? i - 1 : null]) {
    if (idx == null || idx < 0) continue
    const g = geometry(idx, rect)
    if (Math.abs(e.clientX - g.right) <= 7 && g.s.duration > 0) return { mode: 'width', idx }
  }
  if (i == null) return null
  const g = geometry(i, rect)
  if (!g.s.intensity) return null
  const f = g.right > g.left ? (e.clientX - g.left) / (g.right - g.left) : 0
  const lv = level(g.s, 'start') + (level(g.s, 'end') - level(g.s, 'start')) * f
  const topPx = rect.top + (y(lv) / H.value) * rect.height
  if (Math.abs(e.clientY - topPx) <= 9) return { mode: 'height', idx: i }
  return null
}

/** Snap seconds: 5 s under 2 min, 15 s under 10 min, 1 min under 1 h, else 5 min. */
function snapSecs(sec: number): number {
  const step = sec < 120 ? 5 : sec < 600 ? 15 : sec < 3600 ? 60 : 300
  return Math.max(5, Math.round(sec / step) * step)
}

function onDown(e: PointerEvent) {
  const h = handleAt(e)
  if (!h || !root.value) return
  e.preventDefault()
  const rect = root.value.getBoundingClientRect()
  const g = geometry(h.idx, rect)
  frozen.value = { total: liveTotal.value, yMax: yMax.value }
  drag.value = { ...h, path: g.s.path, startClientX: e.clientX, barLeftPx: g.left, pxPerSec: g.pxPerSec, rect }
  root.value.setPointerCapture(e.pointerId)
}

function dragValue(e: PointerEvent): number | null {
  const d = drag.value
  if (!d) return null
  if (d.mode === 'width') return snapSecs((e.clientX - d.barLeftPx) / d.pxPerSec)
  const frac = ((d.rect.bottom - e.clientY) / d.rect.height) * yMax.value
  return Math.max(0.3, Math.min(yMax.value, frac))
}

function onMove(e: PointerEvent) {
  const d = drag.value
  if (d) {
    const v = dragValue(e)
    if (v == null) return
    cancelAnimationFrame(raf)
    raf = requestAnimationFrame(() => {
      if (d.mode === 'width') emit('resize', d.path, v, false)
      else emit('retarget', d.path, v, false)
    })
    return
  }
  handle.value = handleAt(e)
  hover.value = idxAt(e.clientX)
}

function onUp(e: PointerEvent) {
  const d = drag.value
  if (!d) return
  cancelAnimationFrame(raf)
  const v = dragValue(e)
  if (v != null) {
    if (d.mode === 'width') emit('resize', d.path, v, true)
    else emit('retarget', d.path, v, true)
  }
  drag.value = null
  frozen.value = null
  justDragged = true
  root.value?.releasePointerCapture(e.pointerId)
}

const cursor = computed(() => {
  const m = drag.value?.mode ?? handle.value?.mode
  return m === 'width' ? 'ew-resize' : m === 'height' ? 'ns-resize' : 'crosshair'
})

/** A thin guide on the grabbed / hovered edge. */
const guide = computed(() => {
  const h = drag.value ?? handle.value
  if (!h || !total.value) return null
  const s = props.timeline[h.idx]
  if (!s) return null
  const x0 = (s.start / total.value) * W
  const x1 = ((s.start + s.duration) / total.value) * W
  if (h.mode === 'width') return { x1, y1: 0, x2: x1, y2: H.value }
  return { x1: x0, y1: y(level(s, 'start')), x2: x1, y2: y(level(s, 'end')) }
})

function onLeave() {
  if (drag.value) return
  hover.value = null
  handle.value = null
}

function onClick(e: MouseEvent) {
  if (justDragged) {
    justDragged = false
    return
  }
  const i = idxAt(e.clientX)
  if (i == null) return
  hover.value = i
  emit('select', props.timeline[i]!.path)
}

const tip = computed(() => {
  if (hover.value == null) return null
  const s = props.timeline[hover.value]
  if (!s) return null
  const left = ((s.start + s.duration / 2) / total.value) * 100
  return {
    left: Math.min(88, Math.max(12, left)),
    title:
      s.text ||
      (s.step.warmup ? 'Warmup' : s.step.cooldown ? 'Cooldown' : s.step.freeride ? 'Free ride' : s.step.maxeffort ? 'Max effort' : s.zone ? `Z${s.zone}` : 'No target'),
    rep: s.rep ? `${s.rep.index}/${s.rep.count}` : null,
    time: `${s.estimated ? '≈' : ''}${fmtDuration(s.duration)}`,
    dist: s.distance ? `${s.step.distance ? '' : '≈'}${fmtDistance(s.distance)}` : null,
    at: fmtClock(s.start),
    labels: s.labels,
    flags: [s.step.ramp && 'ramp: your watch shows the whole range, not a slope', s.step.freeride && 'free ride', s.step.maxeffort && 'max effort', s.step.until_lap_press && 'until lap press'].filter(Boolean) as string[],
  }
})

const ariaLabel = computed(() => {
  if (!total.value) return 'Empty workout'
  return `Workout profile, ${props.timeline.length} steps, ${fmtDuration(total.value)}. The step list has the details.`
})
</script>

<template>
  <div class="relative select-none">
    <div
      ref="root"
      class="relative w-full touch-pan-y"
      :style="{ height: `${H}px`, cursor }"
      role="img"
      :aria-label="ariaLabel"
      @pointerdown="onDown"
      @pointermove="onMove"
      @pointerup="onUp"
      @pointercancel="onUp"
      @pointerleave="onLeave"
      @click="onClick"
    >
      <svg :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none" class="absolute inset-0 w-full h-full overflow-visible">
        <line
          v-if="!compact"
          x1="0"
          :x2="W"
          :y1="thresholdY"
          :y2="thresholdY"
          stroke="var(--mute-2)"
          stroke-dasharray="4 4"
          stroke-width="1"
          vector-effect="non-scaling-stroke"
        />
        <polygon
          v-for="sh in shapes"
          :key="sh.key"
          :points="sh.points"
          :fill="sh.fill"
          :fill-opacity="sh.dashed ? 0.35 : 1"
          :opacity="sh.muted ? 0.55 : hover === sh.idx ? 0.8 : 1"
          :stroke="sh.dashed ? 'var(--mute)' : 'var(--card)'"
          :stroke-dasharray="sh.dashed ? '3 3' : undefined"
          :stroke-width="sh.dashed ? 1 : compact ? 1 : 2"
          vector-effect="non-scaling-stroke"
        />
        <line
          v-if="guide"
          :x1="guide.x1"
          :y1="guide.y1"
          :x2="guide.x2"
          :y2="guide.y2"
          stroke="var(--ink)"
          stroke-width="2.5"
          vector-effect="non-scaling-stroke"
        />
      </svg>
      <span
        v-if="!compact && timeline.length"
        class="absolute right-0 text-[10px] font-mono uppercase tracking-mono text-mute-2 bg-card/80 px-1 rounded pointer-events-none"
        :style="{ top: `${Math.max(0, thresholdY - 16)}px` }"
      >
        100% {{ thresholdLabel }}
      </span>
      <div
        v-if="!timeline.length"
        class="absolute inset-0 flex items-center justify-center text-[12px] text-mute border border-dashed border-line rounded-card-tight"
      >
        {{ compact ? '' : 'Your workout shows up here as you type.' }}
      </div>
    </div>

    <div v-if="ticks.length" class="relative h-5 mt-1 border-t border-line">
      <span
        v-for="t in ticks"
        :key="t.left"
        class="absolute top-1 -translate-x-1/2 text-[10px] font-mono text-mute-2"
        :style="{ left: `${t.left}%` }"
      >
        {{ t.label }}
      </span>
    </div>

    <div
      v-if="tip && !compact"
      class="absolute z-10 top-2 -translate-x-1/2 pointer-events-none bg-card border border-line rounded-card-tight shadow-lg px-3 py-2 min-w-[150px] max-w-[260px]"
      :style="{ left: `${tip.left}%` }"
    >
      <div class="flex items-baseline justify-between gap-2">
        <span class="text-[12px] font-semibold text-ink truncate">{{ tip.title }}</span>
        <span v-if="tip.rep" class="text-[10px] font-mono text-mute-2 shrink-0">{{ tip.rep }}</span>
      </div>
      <div class="text-[11px] font-mono text-mute mt-0.5">
        {{ tip.time }}<span v-if="tip.dist"> · {{ tip.dist }}</span> · at {{ tip.at }}
      </div>
      <div v-for="l in tip.labels" :key="l" class="text-[11.5px] text-ink-2 mt-0.5">{{ l }}</div>
      <div v-if="tip.flags.length" class="text-[10.5px] font-mono uppercase tracking-mono text-mute-2 mt-1">
        {{ tip.flags.join(' · ') }}
      </div>
    </div>
  </div>
</template>

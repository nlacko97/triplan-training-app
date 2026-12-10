<script setup lang="ts">
/**
 * Plan vs actual. The planned workout (resolved against the athlete's
 * intervals.icu thresholds) is drawn as columns: width = planned time, the
 * tinted band = the target range. The lap actually recorded for each step is
 * a marker inside (or outside) that band, coloured by how it went. Hover or
 * tap a column — or a table row — to compare target and actual.
 *
 * Alignment (shared/workout/align.ts) copes with manual lap presses, skipped
 * steps and trailing laps; the notes say what it had to do.
 *
 * Every column is drawn as a fraction of the athlete's threshold for its own
 * target type, so a pace rep and the heart-rate jog after it share one axis
 * (a threshold rep ~100 %, a Z1 jog well below). Scaling everything to the
 * type with the most planned time put pace reps at a default height under
 * the jogs' HR bands, which read as upside down.
 */
import type { SportType } from '~~/shared/types/activity'
import type { ReplayLap } from '~~/server/services/replay/types'
import type { ApiLinkedPlanned } from '~~/shared/schemas/workouts'
import {
  alignWorkout,
  isScored,
  toActualLaps,
  type AlignedPair,
  type Verdict,
} from '~~/shared/workout/align'
import { fmtClock, fmtDistance, fmtDuration, fmtSpeedAsPace, PACE_UNITS } from '~~/shared/workout/format'
import type { ResolvedStep, TargetKind } from '~~/shared/workout/resolve'
import type { LapSelection } from '~/components/activity/Laps.vue'

const props = defineProps<{
  sport: SportType
  laps: ReplayLap[]
  planned: ApiLinkedPlanned
}>()
const emit = defineEmits<{ select: [sel: LapSelection | null] }>()

const result = computed(() => alignWorkout(props.planned.timeline, toActualLaps(props.laps)))
const summary = computed(() => result.value.summary)

/* ── numbers → words ── */
const unit = computed(() => PACE_UNITS[props.planned.paceUnit] ?? PACE_UNITS.km!)
function fmtVal(kind: TargetKind, v: number): string {
  if (kind === 'pace') return fmtSpeedAsPace(v, props.planned.paceUnit)
  return `${Math.round(v)}${kind === 'power' ? ' W' : ' bpm'}`
}
function fmtBand(s: ResolvedStep): string {
  const t = s.target
  if (!t) return s.labels[0] ?? 'No target'
  if (t.kind === 'pace') {
    const slow = fmtSpeedAsPace(t.lo, props.planned.paceUnit)
    const fast = fmtSpeedAsPace(t.hi, props.planned.paceUnit)
    return Math.abs(t.hi - t.lo) < 1e-6 ? fast : `${slow.replace(unit.value.label, '')}–${fast}`
  }
  const u = t.kind === 'power' ? ' W' : ' bpm'
  if (t.kind === 'hr' && t.lo <= 0) return `<${Math.round(t.hi)}${u}`
  if (t.kind === 'power' && t.hi > t.lo * 3) return `>${Math.round(t.lo)}${u}`
  return Math.abs(t.hi - t.lo) < 1e-6 ? `${Math.round(t.lo)}${u}` : `${Math.round(t.lo)}–${Math.round(t.hi)}${u}`
}
function stepName(s: ResolvedStep): string {
  const base =
    s.text?.trim() ||
    (s.step.warmup ? 'Warmup' : s.step.cooldown ? 'Cooldown' : s.step.freeride ? 'Free ride' : s.zone ? `Zone ${s.zone}` : 'Step')
  return base
}
function repText(s: ResolvedStep): string | null {
  return s.rep ? `${s.rep.index}/${s.rep.count}` : null
}
function verdictWord(kind: TargetKind | undefined, v: Verdict): string {
  if (v === 'hit') return 'On target'
  if (v === 'none') return 'No target'
  if (kind === 'pace') return v === 'under' ? 'Slower' : 'Faster'
  return v === 'under' ? 'Below' : 'Above'
}
function verdictColor(v: Verdict | 'skipped'): string {
  if (v === 'hit') return 'var(--positive)'
  if (v === 'under') return 'var(--warn)'
  if (v === 'over') return 'var(--danger)'
  return 'var(--mute-2)'
}
function signed(n: number, dp = 0): string {
  const r = dp ? n.toFixed(dp) : String(Math.round(n))
  return `${n > 0 ? '+' : ''}${r}`
}

/* ── chart geometry ── */
const totalSec = computed(() => props.planned.timeline.reduce((a, s) => a + s.duration, 0) || 1)

/** The one target type of the workout (for "slower" / "below"), or null when steps mix types. */
const kind = computed<TargetKind | null>(() => {
  const kinds = new Set(props.planned.timeline.flatMap((s) => (s.target ? [s.target.kind] : [])))
  return kinds.size === 1 ? [...kinds][0]! : null
})
const underWord = computed(() => (kind.value === 'pace' ? 'Slower' : kind.value ? 'Below' : 'Easier'))
const overWord = computed(() => (kind.value === 'pace' ? 'Faster' : kind.value ? 'Above' : 'Harder'))
const hasGuides = computed(() => props.planned.timeline.some((s) => s.target && !isScored(s)))

function thresholdOf(s: ResolvedStep): number | null {
  const k = s.target?.kind
  const v = k ? props.planned.thresholds?.[k] : null
  return v && v > 0 ? v : null
}

/** The target band as fractions of threshold. Zone 1 has no floor (drawn from 60 % of its top); a runaway top zone is capped. */
function shownBand(s: ResolvedStep): { lo: number; hi: number } | null {
  const thr = thresholdOf(s)
  if (!s.target || !thr) return null
  let lo = s.target.lo / thr
  let hi = s.target.hi / thr
  if (lo <= 0) lo = hi * 0.6
  if (hi > lo * 1.8) hi = lo * 1.25
  return { lo, hi }
}
function shownActual(p: AlignedPair): number | null {
  const thr = p.step ? thresholdOf(p.step) : null
  return p.actual != null && thr ? p.actual / thr : null
}
/** Height of the planned block: the band's middle, else the resolved intensity (max efforts), else none. */
function blockLevel(s: ResolvedStep): number | null {
  const b = shownBand(s)
  if (b) return (b.lo + b.hi) / 2
  return s.intensity ? (s.intensity.start + s.intensity.end) / 2 : null
}

const scale = computed(() => {
  const vals: number[] = []
  for (const p of result.value.pairs) {
    if (!p.step) continue
    const b = shownBand(p.step)
    if (b) vals.push(b.lo, b.hi)
    const lvl = blockLevel(p.step)
    if (lvl != null) vals.push(lvl)
    const a = shownActual(p)
    if (a != null) vals.push(a)
  }
  const pos = vals.filter((v) => v > 0)
  if (!pos.length) return { min: 0, max: 1 }
  const hi = Math.max(...pos)
  const lo = Math.min(...pos)
  const max = hi * 1.08
  // Power starts at zero (like the builder); pace and heart rate would be a flat wall, so they float.
  const min = kind.value === 'power' ? 0 : Math.max(0, lo - (hi - lo) * 0.45 - hi * 0.04)
  return { min, max }
})
function pos(v: number): number {
  const { min, max } = scale.value
  return Math.max(0, Math.min(100, ((v - min) / (max - min || 1)) * 100))
}

type Col = {
  idx: number
  pair: AlignedPair
  left: number
  width: number
  block: number
  bandLo: number | null
  bandH: number | null
  mark: number | null
  color: string
  zoneFill: string
  skipped: boolean
}
const cols = computed<Col[]>(() =>
  result.value.pairs.flatMap((pair, idx) => {
    const s = pair.step
    if (!s) return []
    const band = shownBand(s)
    const actual = shownActual(pair)
    const level = blockLevel(s)
    return [
      {
        idx,
        pair,
        left: (s.start / totalSec.value) * 100,
        width: (s.duration / totalSec.value) * 100,
        block: level != null ? pos(level) : 22,
        bandLo: band ? pos(band.lo) : null,
        bandH: band ? Math.max(pos(band.hi) - pos(band.lo), 3.5) : null,
        mark: actual != null ? pos(actual) : null,
        color: verdictColor(pair.kind === 'skipped' ? 'skipped' : pair.verdict),
        zoneFill: zoneColor(s.zone),
        skipped: pair.kind === 'skipped',
      },
    ]
  }),
)

/* ── interaction ── */
const hover = ref<number | null>(null)
const pinned = ref<number | null>(null)
const active = computed(() => hover.value ?? pinned.value)
const activePair = computed(() => (active.value != null ? (result.value.pairs[active.value] ?? null) : null))
const chart = ref<HTMLElement | null>(null)

function idxAt(clientX: number): number | null {
  const el = chart.value
  if (!el) return null
  const r = el.getBoundingClientRect()
  const pct = ((clientX - r.left) / r.width) * 100
  const c = cols.value.find((k) => pct >= k.left && pct < k.left + k.width) ?? (pct >= 100 ? cols.value[cols.value.length - 1] : undefined)
  return c ? c.idx : null
}
function onMove(e: PointerEvent) {
  if (e.pointerType === 'touch') return
  hover.value = idxAt(e.clientX)
}
function onChartClick(e: MouseEvent) {
  const i = idxAt(e.clientX)
  pinned.value = i === pinned.value ? null : i
}
function pin(i: number) {
  pinned.value = pinned.value === i ? null : i
}
function lapSelection(p: AlignedPair): LapSelection | null {
  if (!p.lap) return null
  const first = p.lap.indexes[0]!
  return { key: `l${first}`, start: p.lap.start, end: p.lap.end, label: p.step ? stepName(p.step) : `Lap ${first + 1}` }
}
function showOnCanvas(p: AlignedPair) {
  const sel = lapSelection(p)
  if (sel) emit('select', sel)
}

/* ── detail card ── */
const detail = computed(() => {
  const p = activePair.value
  if (!p) return null
  const s = p.step
  const k = s?.target?.kind
  const rows: { label: string; plan: string; done: string; delta?: string; tone?: string }[] = []
  if (s && k) {
    rows.push({
      label: k === 'pace' ? 'Pace' : k === 'power' ? 'Power' : 'Heart rate',
      plan: fmtBand(s),
      done: p.actual != null ? fmtVal(k, p.actual) : '—',
      delta: p.deviationPct != null && p.verdict !== 'hit' ? `${signed(p.deviationPct, 1)}%` : undefined,
      tone: verdictColor(p.verdict),
    })
  }
  if (s && p.lap) {
    const timePlan = `${s.estimated ? '≈' : ''}${fmtClock(s.duration)}`
    rows.push({
      label: 'Time',
      plan: s.step.until_lap_press ? 'lap press' : timePlan,
      done: fmtClock(p.lap.elapsedSec),
      delta: p.lengthDeltaPct != null && Math.abs(p.lengthDeltaPct) >= 3 ? `${signed(p.lengthDeltaPct)}%` : undefined,
    })
    if (s.distance || p.lap.distanceM) {
      rows.push({
        label: 'Distance',
        plan: s.distance ? `${s.step.distance ? '' : '≈'}${fmtDistance(s.distance)}` : '—',
        done: p.lap.distanceM ? fmtDistance(p.lap.distanceM) : '—',
      })
    }
    if (k !== 'hr' && p.lap.avgHr) rows.push({ label: 'Heart rate', plan: '—', done: `${Math.round(p.lap.avgHr)} bpm` })
    if (k !== 'power' && p.lap.avgPower) rows.push({ label: 'Power', plan: '—', done: `${Math.round(p.lap.avgPower)} W` })
    if (k !== 'pace' && props.sport === 'run' && p.lap.avgSpeed) rows.push({ label: 'Pace', plan: '—', done: fmtSpeedAsPace(p.lap.avgSpeed, props.planned.paceUnit) })
  }
  const title = s ? stepName(s) : `Extra lap ${p.lap ? p.lap.indexes[0]! + 1 : ''}`
  const guide = !!s?.target && !isScored(s)
  const badge =
    p.kind === 'skipped' ? 'Skipped' : p.kind === 'extra' ? 'Not in plan' : guide ? 'HR guide' : verdictWord(k, p.verdict)
  return {
    title,
    rep: s ? repText(s) : null,
    badge,
    color: p.kind === 'matched' ? verdictColor(p.verdict) : 'var(--mute-2)',
    score: p.score != null && p.kind === 'matched' && p.verdict !== 'none' ? Math.round(p.score * 100) : null,
    rows,
    guide,
    merged: p.merged,
    pair: p,
  }
})

/* ── header summary ── */
const pct = computed(() => (summary.value.compliance == null ? null : Math.round(summary.value.compliance * 100)))
const pctColor = computed(() =>
  pct.value == null ? 'var(--mute)' : pct.value >= 85 ? 'var(--positive)' : pct.value >= 60 ? 'var(--warn)' : 'var(--danger)',
)
const segments = computed(() => {
  const s = summary.value
  const total = s.targeted || 1
  return [
    { key: 'hit', n: s.hit, color: 'var(--positive)', label: 'on target' },
    { key: 'under', n: s.under, color: 'var(--warn)', label: underWord.value.toLowerCase() },
    { key: 'over', n: s.over, color: 'var(--danger)', label: overWord.value.toLowerCase() },
    { key: 'skipped', n: Math.max(0, s.targeted - s.hit - s.under - s.over), color: 'var(--mute-2)', label: 'skipped' },
  ]
    .filter((x) => x.n > 0)
    .map((x) => ({ ...x, pct: (x.n / total) * 100 }))
})

const thresholdNote = computed(() =>
  props.planned.missing.length ? `Targets can't be resolved without ${props.planned.missing.join(', ')} in intervals.icu, so those steps are not scored.` : null,
)
const hasTargets = computed(() => summary.value.targeted > 0)
const axis = computed(() => {
  const t = totalSec.value
  const step = t <= 1800 ? 300 : t <= 5400 ? 900 : t <= 10800 ? 1800 : 3600
  const out: { left: number; label: string }[] = []
  for (let s = step; s < t - step * 0.4; s += step) out.push({ left: (s / t) * 100, label: fmtDuration(s) })
  return out
})

function rowClass(i: number): string {
  return active.value === i ? 'bg-ink/[0.06]' : 'hover:bg-ink/[0.03]'
}
</script>

<template>
  <section aria-labelledby="pva-h" class="min-w-0">
    <div class="mb-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div class="min-w-0">
        <h2 id="pva-h" class="font-display text-[22px] font-extrabold leading-none tracking-tight md:text-[26px]">Plan vs actual</h2>
        <p class="mt-1.5 truncate text-[12px] font-mono text-ink-2">{{ planned.link.title }}</p>
      </div>
      <div v-if="hasTargets" class="flex items-center gap-4">
        <div class="text-right">
          <div class="font-display text-[34px] font-extrabold leading-none tnum" :style="{ color: pctColor }">{{ pct }}<span class="text-[16px]">%</span></div>
          <div class="mt-1 text-[10px] font-mono uppercase tracking-mono text-mute">compliance</div>
        </div>
        <div class="min-w-[120px]">
          <div class="text-[13px] font-semibold text-ink tnum">{{ summary.hit }}/{{ summary.targeted }} steps on target</div>
          <div class="mt-1.5 flex h-1.5 w-full gap-px overflow-hidden rounded-full bg-line" role="img" :aria-label="segments.map((s) => `${s.n} ${s.label}`).join(', ')">
            <div v-for="s in segments" :key="s.key" class="h-full" :style="{ width: `${s.pct}%`, background: s.color }" />
          </div>
          <div class="mt-1 text-[10.5px] font-mono text-mute">
            <span v-for="(s, i) in segments" :key="s.key"><span v-if="i">, </span>{{ s.n }} {{ s.label }}</span>
          </div>
        </div>
      </div>
    </div>

    <p
      v-if="result.notes.length || thresholdNote"
      class="mb-3 rounded-card-tight border px-3 py-2 text-[12px] leading-relaxed"
      :class="result.quality === 'poor' ? 'border-warn/40 bg-warn-soft text-warn' : 'border-line bg-card text-mute'"
    >
      <span v-for="n in [...result.notes, ...(thresholdNote ? [thresholdNote] : [])]" :key="n" class="block">{{ n }}</span>
    </p>

    <div class="rounded-card border border-line bg-card p-3 sm:p-4">
      <!-- legend -->
      <div class="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10.5px] font-mono uppercase tracking-mono text-mute">
        <span class="inline-flex items-center gap-1.5"><span class="h-2.5 w-3.5 rounded-sm border border-mute-2" style="background: color-mix(in srgb, var(--mute-2) 25%, transparent)" aria-hidden="true" />Target band</span>
        <span class="inline-flex items-center gap-1.5"><span class="h-1 w-3.5 rounded-full" style="background: var(--positive)" aria-hidden="true" />On target</span>
        <span class="inline-flex items-center gap-1.5"><span class="h-1 w-3.5 rounded-full" style="background: var(--warn)" aria-hidden="true" />{{ underWord }}</span>
        <span class="inline-flex items-center gap-1.5"><span class="h-1 w-3.5 rounded-full" style="background: var(--danger)" aria-hidden="true" />{{ overWord }}</span>
        <span v-if="hasGuides" class="inline-flex items-center gap-1.5"><span class="h-1 w-3.5 rounded-full" style="background: var(--mute-2)" aria-hidden="true" />HR guide, not scored</span>
        <span class="inline-flex items-center gap-1.5"><span class="h-2.5 w-3.5 rounded-sm" style="background: repeating-linear-gradient(45deg, var(--line) 0 3px, transparent 3px 6px)" aria-hidden="true" />Skipped</span>
      </div>

      <div
        ref="chart"
        class="relative h-[150px] w-full touch-pan-y select-none sm:h-[200px]"
        role="img"
        :aria-label="`Planned steps with the recorded laps overlaid. ${summary.hit} of ${summary.targeted} steps on target. The table below has the numbers.`"
        @pointermove="onMove"
        @pointerleave="hover = null"
        @click="onChartClick"
      >
        <div class="absolute inset-x-0 bottom-0 border-b border-line" aria-hidden="true" />
        <div
          v-for="c in cols"
          :key="c.idx"
          class="absolute inset-y-0 transition-opacity"
          :style="{ left: `${c.left}%`, width: `${c.width}%`, opacity: active != null && active !== c.idx ? 0.55 : 1 }"
          aria-hidden="true"
        >
          <!-- planned block -->
          <div
            class="absolute inset-x-px bottom-0 rounded-t-[3px]"
            :style="{
              height: `${c.block}%`,
              background: c.skipped
                ? 'repeating-linear-gradient(45deg, var(--line) 0 3px, transparent 3px 6px)'
                : `color-mix(in srgb, ${c.zoneFill} 22%, transparent)`,
              borderTop: `2px solid ${c.skipped ? 'var(--mute-2)' : c.zoneFill}`,
            }"
          />
          <!-- target band -->
          <div
            v-if="c.bandLo != null && c.bandH != null"
            class="absolute inset-x-px rounded-[2px]"
            :style="{
              bottom: `${c.bandLo}%`,
              height: `${c.bandH}%`,
              background: `color-mix(in srgb, ${c.zoneFill} 38%, transparent)`,
              boxShadow: `inset 0 0 0 1px ${c.zoneFill}`,
            }"
          />
          <!-- actual -->
          <template v-if="c.mark != null && !c.skipped">
            <div class="absolute left-1/2 bottom-0 w-px -translate-x-1/2" :style="{ height: `${c.mark}%`, background: c.color, opacity: 0.55 }" />
            <div
              class="absolute inset-x-[2px] -translate-y-1/2 rounded-full"
              :style="{ bottom: `${c.mark}%`, height: '5px', background: c.color, boxShadow: '0 0 0 1.5px var(--card)' }"
            />
          </template>
          <!-- active outline -->
          <div v-if="active === c.idx" class="absolute inset-x-0 inset-y-0 rounded-[3px]" style="box-shadow: inset 0 0 0 2px var(--ink)" />
        </div>
      </div>
      <div class="relative mt-1 h-5 border-t border-line" aria-hidden="true">
        <span v-for="t in axis" :key="t.left" class="absolute top-1 -translate-x-1/2 text-[10px] font-mono text-mute-2" :style="{ left: `${t.left}%` }">{{ t.label }}</span>
      </div>

      <!-- detail -->
      <div class="mt-3 min-h-[96px] rounded-card-tight border border-line p-3" aria-live="polite">
        <template v-if="detail">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex min-w-0 items-baseline gap-2">
              <span class="truncate text-[13px] font-semibold text-ink">{{ detail.title }}</span>
              <span v-if="detail.rep" class="shrink-0 text-[10.5px] font-mono text-mute-2">{{ detail.rep }}</span>
            </div>
            <div class="flex items-center gap-2">
              <span v-if="detail.score != null" class="text-[11px] font-mono text-mute tnum">{{ detail.score }}%</span>
              <span class="rounded-full px-2 py-0.5 text-[10.5px] font-mono uppercase tracking-mono" :style="{ color: detail.color, background: `color-mix(in srgb, ${detail.color} 14%, transparent)` }">{{ detail.badge }}</span>
            </div>
          </div>
          <dl v-if="detail.rows.length" class="mt-2 grid grid-cols-[auto_1fr_1fr] gap-x-4 gap-y-1 text-[12px] font-mono tnum">
            <div class="contents text-[10px] uppercase tracking-mono text-mute-2">
              <span />
              <span>Planned</span>
              <span>Actual</span>
            </div>
            <div v-for="r in detail.rows" :key="r.label" class="contents">
              <dt class="text-mute">{{ r.label }}</dt>
              <dd class="text-ink-2">{{ r.plan }}</dd>
              <dd class="font-semibold text-ink">
                {{ r.done }}<span v-if="r.delta" class="ml-1.5 font-normal" :style="{ color: r.tone ?? 'var(--mute)' }">{{ r.delta }}</span>
              </dd>
            </div>
          </dl>
          <p v-else class="mt-2 text-[12px] text-mute">{{ detail.pair.kind === 'skipped' ? 'No lap lined up with this step.' : 'This lap is not part of the planned workout.' }}</p>
          <p v-if="detail.guide && detail.rows.length" class="mt-2 text-[11.5px] leading-relaxed text-mute">
            Heart rate takes a minute or two to follow the effort and stays high through short recoveries, so on a step this short it's a guide and isn't scored.
          </p>
          <div class="mt-2 flex items-center justify-between gap-3">
            <span v-if="detail.merged" class="text-[11px] text-mute">Several laps joined to cover this step.</span>
            <span v-else />
            <button
              v-if="detail.pair.lap"
              type="button"
              class="rounded-full border border-line px-2.5 py-1 text-[10.5px] font-mono uppercase tracking-mono text-mute transition hover:text-ink focus-coral"
              @click="showOnCanvas(detail.pair)"
            >
              Show on telemetry
            </button>
          </div>
        </template>
        <p v-else class="flex h-full min-h-[70px] items-center text-[12px] text-mute">Hover or tap a column, or pick a row below, to compare target and actual.</p>
      </div>
    </div>

    <!-- table -->
    <div class="mt-3 overflow-x-auto rounded-card border border-line bg-card">
      <table class="w-full border-collapse text-left">
        <caption class="sr-only">Each planned step with its target, the recorded lap and how it compared.</caption>
        <thead>
          <tr class="border-b border-line text-[11px] font-mono uppercase tracking-mono text-mute">
            <th scope="col" class="w-10 py-2.5 pl-3 pr-1 font-medium">#</th>
            <th scope="col" class="px-2 py-2.5 font-medium">Step</th>
            <th scope="col" class="px-2 py-2.5 text-right font-medium">Target</th>
            <th scope="col" class="px-2 py-2.5 text-right font-medium">Actual</th>
            <th scope="col" class="px-2 py-2.5 text-right font-medium">Δ</th>
            <th scope="col" class="hidden px-2 py-2.5 text-right font-medium sm:table-cell">Time</th>
          </tr>
        </thead>
        <tbody class="text-[12.5px] font-mono tnum">
          <tr
            v-for="(p, i) in result.pairs"
            :key="i"
            class="cursor-pointer border-b border-line/70 transition-colors last:border-b-0"
            :class="[rowClass(i), p.kind !== 'matched' ? 'text-mute' : 'text-ink']"
            @mouseenter="hover = i"
            @mouseleave="hover = null"
            @click="pin(i)"
          >
            <th scope="row" class="py-2 pl-3 pr-1 font-normal">
              <button
                type="button"
                class="flex items-center gap-2 rounded focus-coral"
                :aria-pressed="pinned === i"
                :aria-label="`${p.step ? stepName(p.step) : 'Extra lap'}${pinned === i ? ' (selected)' : ''}`"
                @click.stop="pin(i)"
              >
                <span class="h-5 w-[3px] rounded-full" :style="{ background: p.kind === 'matched' ? verdictColor(p.verdict) : 'var(--line)' }" aria-hidden="true" />
                <span>{{ p.stepIndex != null ? p.stepIndex + 1 : '+' }}</span>
              </button>
            </th>
            <td class="max-w-[9rem] px-2 py-2 sm:max-w-none">
              <span class="block truncate">{{ p.step ? stepName(p.step) : 'Extra lap' }}</span>
              <span v-if="p.step && repText(p.step)" class="text-[11px] text-mute-2">rep {{ repText(p.step) }}</span>
              <span v-else-if="p.merged" class="text-[11px] text-mute-2">laps joined</span>
            </td>
            <td class="whitespace-nowrap px-2 py-2 text-right text-ink-2">{{ p.step ? fmtBand(p.step) : '—' }}</td>
            <td class="whitespace-nowrap px-2 py-2 text-right font-semibold">
              <template v-if="p.kind === 'skipped'"><span class="font-normal text-mute">skipped</span></template>
              <template v-else-if="p.step?.target && p.actual != null">{{ fmtVal(p.step.target.kind, p.actual) }}</template>
              <template v-else-if="p.lap">{{ fmtClock(p.lap.elapsedSec) }}</template>
              <template v-else>—</template>
            </td>
            <td class="whitespace-nowrap px-2 py-2 text-right" :style="{ color: p.kind === 'matched' ? verdictColor(p.verdict) : undefined }">
              <template v-if="p.kind === 'matched' && p.step && p.step.target && !isScored(p.step)"><span class="text-mute-2">guide</span></template>
              <template v-else-if="p.kind === 'matched' && p.verdict === 'hit'">✓</template>
              <template v-else-if="p.kind === 'matched' && p.deviationPct != null">{{ signed(p.deviationPct, 1) }}%</template>
              <template v-else>—</template>
            </td>
            <td class="hidden whitespace-nowrap px-2 py-2 text-right text-ink-2 sm:table-cell">
              <template v-if="p.step && p.lap">{{ fmtClock(p.step.duration) }} → {{ fmtClock(p.lap.elapsedSec) }}</template>
              <template v-else-if="p.step">{{ fmtClock(p.step.duration) }}</template>
              <template v-else-if="p.lap">{{ fmtClock(p.lap.elapsedSec) }}</template>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<script setup lang="ts">
/**
 * "Is this week bigger than usual?" as a single gauge. The ratio is ATL ÷ CTL
 * (this week's pace over your usual week, shared/loadRatio.ts), the same two
 * numbers as the Fitness vs fatigue chart, read off a dial with four zones that
 * describe the SIZE of the change. They are not injury-risk lines. A daily
 * history of the ratio sits under the dial.
 */
import type { AnnotationsResponse } from '~~/shared/progress'
import { RATIO_ZONE_LABEL, RATIO_ZONE_TONE, ratioSentence, ratioZone, type RatioZone } from '~~/shared/loadRatio'

type TrainingStatus = {
  rampPerWeek: number | null
  /** Weekly pace (ATL × 7). */
  acute7: number | null
  /** Usual week (CTL × 7). */
  chronicWeekly: number | null
  /** ATL ÷ CTL. */
  acwr: number | null
  acwrZone: RatioZone
  fitnessTrend: 'rising' | 'flat' | 'declining' | 'unknown'
}
type FormPoint = { date: string; atl: number | null; ctl: number | null }
const props = defineProps<{ status: TrainingStatus | null; form?: FormPoint[]; annotations?: AnnotationsResponse | null }>()

const MIN = 0.4
const MAX = 1.8
const ZONES = [
  { from: 0.4, to: 0.8, color: 'var(--mute-2)', key: 'lighter' },
  { from: 0.8, to: 1.3, color: 'var(--positive)', key: 'usual' },
  { from: 1.3, to: 1.5, color: 'var(--warn)', key: 'jump' },
  { from: 1.5, to: 1.8, color: 'var(--danger)', key: 'big_jump' },
] as const
const TONE_COLOR = { mute: 'var(--mute)', positive: 'var(--positive)', warn: 'var(--warn)', danger: 'var(--danger)' } as const

// Dial geometry: a 180° arc, centre (100,100), radius 78.
const R = 78
const pt = (ratio: number, r = R) => {
  const t = (Math.min(MAX, Math.max(MIN, ratio)) - MIN) / (MAX - MIN)
  const a = Math.PI * (1 - t)
  return { x: 100 + r * Math.cos(a), y: 100 - r * Math.sin(a) }
}
const arc = (from: number, to: number) => {
  const a = pt(from)
  const b = pt(to)
  return `M${a.x.toFixed(2)},${a.y.toFixed(2)} A${R},${R} 0 0 1 ${b.x.toFixed(2)},${b.y.toFixed(2)}`
}
const segments = ZONES.map((z) => ({ ...z, d: arc(z.from + 0.006, z.to - 0.006) }))

const ratio = computed(() => props.status?.acwr ?? null)
const zoneKey = computed(() => {
  const z = ratioZone(ratio.value)
  return z === 'unknown' ? null : z
})
const zoneLabel = computed(() => (zoneKey.value ? RATIO_ZONE_LABEL[zoneKey.value] : '—'))
const zoneColor = computed(() => (zoneKey.value ? TONE_COLOR[RATIO_ZONE_TONE[zoneKey.value]] : 'var(--mute)'))
const needle = computed(() => (ratio.value == null ? null : pt(ratio.value, R - 14)))
const sentence = computed(() => ratioSentence(ratio.value))

const trend = computed(() => {
  const v = props.status?.rampPerWeek
  if (v == null) return null
  return {
    value: `${v > 0 ? '+' : ''}${v.toFixed(1)}`,
    note: v < 0 ? 'fitness easing' : v <= 7 ? 'steady build' : v <= 10 ? 'building fast' : 'building very fast',
    tone: v < 0 ? 'text-mute' : v <= 7 ? 'text-positive' : 'text-warn',
  }
})
</script>

<template>
  <UiCard v-if="status" class="h-full" padding="p-5 md:p-6">
    <UiMonoLabel class="mb-3"><MetricTerm k="load-ratio">Week vs usual week</MetricTerm></UiMonoLabel>

    <div class="mx-auto w-full max-w-[280px]">
      <svg viewBox="0 0 200 112" class="w-full h-auto" role="img" :aria-label="zoneKey ? `Week versus usual week ${ratio?.toFixed(2)}: ${zoneLabel}` : 'Week versus usual week unknown'">
        <path
          v-for="s in segments"
          :key="s.key"
          :d="s.d"
          fill="none"
          :stroke="s.color"
          stroke-width="13"
          stroke-linecap="butt"
          :opacity="zoneKey === s.key ? 1 : 0.28"
        />
        <g v-if="needle">
          <line x1="100" y1="100" :x2="needle.x" :y2="needle.y" stroke="var(--ink)" stroke-width="3" stroke-linecap="round" />
          <circle cx="100" cy="100" r="6" fill="var(--ink)" />
        </g>
      </svg>
    </div>
    <div class="mt-3 text-center font-display font-extrabold text-[22px] leading-none" :style="{ color: zoneColor }">{{ zoneLabel }}</div>
    <div v-if="ratio != null" class="mt-1.5 text-center text-[11px] font-mono text-mute tnum">fatigue ÷ fitness = {{ ratio.toFixed(2) }}</div>

    <p class="mt-4 text-[13px] text-ink-2 leading-relaxed">{{ sentence }}</p>

    <dl v-if="status.acute7 != null || trend" class="mt-4 grid grid-cols-2 gap-2.5">
      <div v-if="status.acute7 != null" class="bg-bg rounded-card-tight px-3.5 py-3">
        <dt class="text-[10.5px] font-mono uppercase tracking-mono text-mute">This week's pace</dt>
        <dd class="font-display font-bold text-[20px] leading-none mt-1.5 tnum">≈ {{ Math.round(status.acute7) }}</dd>
        <dd class="text-[11px] text-mute mt-1 tnum">usual week ≈ {{ status.chronicWeekly != null ? Math.round(status.chronicWeekly) : '—' }}</dd>
      </div>
      <div v-if="trend" class="bg-bg rounded-card-tight px-3.5 py-3">
        <dt class="text-[10.5px] font-mono uppercase tracking-mono text-mute">Fitness / week</dt>
        <dd class="font-display font-bold text-[20px] leading-none mt-1.5 tnum" :class="trend.tone">{{ trend.value }}</dd>
        <dd class="text-[11px] mt-1" :class="trend.tone">{{ trend.note }}</dd>
      </div>
    </dl>
    <p class="mt-2 text-[10.5px] font-mono text-mute-2">Pace = fatigue (ATL) × 7, usual = fitness (CTL) × 7, in training-load points.</p>

    <div v-if="form && form.length > 1" class="mt-5 pt-4 border-t border-line/70">
      <StatsLoadRatioChart :form="form" :annotations="annotations" />
    </div>

    <NuxtLink to="/learn/ramp-rate" class="mt-4 inline-block text-[11.5px] font-mono uppercase tracking-mono text-mute hover:text-ink underline decoration-line underline-offset-4">What is this? →</NuxtLink>
  </UiCard>
</template>

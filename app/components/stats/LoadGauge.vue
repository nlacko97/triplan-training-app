<script setup lang="ts">
/**
 * "Is my training load right?" as a single gauge. This week's load divided by
 * the usual week (the acute:chronic ratio) is read off a dial with four plain
 * zones. Two small facts underneath; everything else lives elsewhere.
 */
type AcwrZone = 'detraining' | 'optimal' | 'caution' | 'high_risk' | 'unknown'
type TrainingStatus = {
  rampPerWeek: number | null
  acute7: number | null
  chronicWeekly: number | null
  acwr: number | null
  acwrZone: AcwrZone
  fitnessTrend: 'rising' | 'flat' | 'declining' | 'unknown'
}
const props = defineProps<{ status: TrainingStatus | null }>()

const MIN = 0.4
const MAX = 1.8
const ZONES = [
  { from: 0.4, to: 0.8, color: 'var(--mute-2)', name: 'Light' },
  { from: 0.8, to: 1.3, color: 'var(--positive)', name: 'Sweet spot' },
  { from: 1.3, to: 1.5, color: 'var(--warn)', name: 'Heavy' },
  { from: 1.5, to: 1.8, color: 'var(--danger)', name: 'Too much' },
]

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
const zone = computed(() => {
  const r = ratio.value
  if (r == null) return null
  return ZONES.find((z) => r < z.to) ?? ZONES[ZONES.length - 1]!
})
const needle = computed(() => (ratio.value == null ? null : pt(ratio.value, R - 14)))

const sentence = computed(() => {
  const r = ratio.value
  const s = props.status
  if (r == null || !s) return 'Not enough recent training to judge yet.'
  const pct = Math.abs(Math.round((r - 1) * 100))
  const vs = r >= 1.03 ? `${pct}% more than` : r <= 0.97 ? `${pct}% less than` : 'about the same as'
  const tail =
    r < 0.8
      ? 'Fine for a rest or taper week; if it is not, there is room to do more.'
      : r <= 1.3
        ? 'A load your body is used to, which is where fitness builds with the least risk.'
        : r <= 1.5
          ? 'A step up. Fine for a few days, then back off or add an easy day.'
          : 'A big jump. Injury and illness risk rise here, so ease off.'
  return `Your last 7 days are ${vs} your usual week. ${tail}`
})

const trend = computed(() => {
  const v = props.status?.rampPerWeek
  if (v == null) return null
  return {
    value: `${v > 0 ? '+' : ''}${v.toFixed(1)}`,
    note: v < 0 ? 'fitness easing' : v <= 7 ? 'steady build' : v <= 10 ? 'building fast' : 'building too fast',
    tone: v < 0 ? 'text-mute' : v <= 7 ? 'text-positive' : v <= 10 ? 'text-warn' : 'text-danger',
  }
})
</script>

<template>
  <UiCard v-if="status" class="h-full" padding="p-5 md:p-6">
    <UiMonoLabel class="mb-3">Training load</UiMonoLabel>

    <div class="mx-auto w-full max-w-[280px]">
      <svg viewBox="0 0 200 112" class="w-full h-auto" role="img" :aria-label="zone ? `Load ratio ${ratio?.toFixed(2)}: ${zone.name}` : 'Load ratio unknown'">
        <path
          v-for="s in segments"
          :key="s.name"
          :d="s.d"
          fill="none"
          :stroke="s.color"
          stroke-width="13"
          stroke-linecap="butt"
          :opacity="zone && zone.name === s.name ? 1 : 0.28"
        />
        <g v-if="needle">
          <line x1="100" y1="100" :x2="needle.x" :y2="needle.y" stroke="var(--ink)" stroke-width="3" stroke-linecap="round" />
          <circle cx="100" cy="100" r="6" fill="var(--ink)" />
        </g>
      </svg>
    </div>
    <div class="mt-3 text-center font-display font-extrabold text-[22px] leading-none" :style="{ color: zone?.color ?? 'var(--mute)' }">
      {{ zone?.name ?? '—' }}
    </div>

    <p class="mt-4 text-[13px] text-ink-2 leading-relaxed">{{ sentence }}</p>

    <dl v-if="status.acute7 != null || trend" class="mt-4 grid grid-cols-2 gap-2.5">
      <div v-if="status.acute7 != null" class="bg-bg rounded-card-tight px-3.5 py-3">
        <dt class="text-[10.5px] font-mono uppercase tracking-mono text-mute">Last 7 days</dt>
        <dd class="font-display font-bold text-[20px] leading-none mt-1.5 tnum">{{ Math.round(status.acute7) }}</dd>
        <dd class="text-[11px] text-mute mt-1 tnum">usual {{ status.chronicWeekly != null ? Math.round(status.chronicWeekly) : '—' }}</dd>
      </div>
      <div v-if="trend" class="bg-bg rounded-card-tight px-3.5 py-3">
        <dt class="text-[10.5px] font-mono uppercase tracking-mono text-mute">Fitness / week</dt>
        <dd class="font-display font-bold text-[20px] leading-none mt-1.5 tnum" :class="trend.tone">{{ trend.value }}</dd>
        <dd class="text-[11px] mt-1" :class="trend.tone">{{ trend.note }}</dd>
      </div>
    </dl>
  </UiCard>
</template>

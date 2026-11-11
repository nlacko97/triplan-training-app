<script setup lang="ts">
/**
 * Aerobic durability & efficiency. The decoupling headline comes from the
 * stored payload (renders immediately); the durability service adds the
 * deeper read — output at matched HR, HR drift at matched output and the
 * efficiency-factor trace across the session — once it loads (client-only).
 */
import type { ActivityDetail, ActivityExtras } from '~~/server/services/replay/types'
import type { DurabilitySingleResponse } from '~~/server/services/durability/types'

const props = defineProps<{ activity: ActivityDetail; extras: ActivityExtras; structured: boolean }>()
const api = useApi()
const point = ref<DurabilitySingleResponse['point']>(null)

onMounted(async () => {
  try {
    const res = await api<DurabilitySingleResponse>('/api/stats/durability', { query: { externalId: props.activity.externalId } })
    point.value = res.point
  } catch {
    point.value = null
  }
})

// Payload first so the headline matches the verdict and never changes after hydration.
const decoupling = computed(() => props.activity.decoupling ?? point.value?.decouplingPct ?? null)
const tone = computed(() => {
  const d = decoupling.value
  if (d === null) return 'neutral' as const
  const a = Math.abs(d)
  return a < 5 ? ('positive' as const) : a < 10 ? ('warn' as const) : ('danger' as const)
})
const verdict = computed(() => {
  const d = decoupling.value
  if (d === null) return null
  const a = Math.abs(d)
  return a < 5 ? 'durable' : a < 10 ? 'some drift' : 'faded'
})

const ef = computed(() => props.activity.efficiencyFactor)
const efUnit = computed(() => (props.activity.sport === 'bike' ? 'W/bpm' : 'm·min⁻¹/bpm'))
const efDisplay = computed(() => {
  const v = ef.value
  if (!v) return null
  // intervals.icu run EF is speed (m/s) ÷ HR — scale to m/min for a readable number.
  return props.activity.sport === 'bike' ? v.toFixed(2) : v < 0.1 ? (v * 60).toFixed(2) : v.toFixed(2)
})

// EF across the session, relative to the opening segment (100 = unchanged).
const spark = computed(() => {
  const s = point.value?.efSeries?.filter((v): v is number => v !== null) ?? []
  if (s.length < 3) return null
  const lo = Math.min(90, ...s)
  const hi = Math.max(105, ...s)
  const W = 240
  const H = 54
  const x = (i: number) => (i / (s.length - 1)) * W
  const y = (v: number) => H - ((v - lo) / (hi - lo)) * H
  return {
    W,
    H,
    d: s.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(''),
    base: y(100),
    last: s[s.length - 1]!,
    lx: x(s.length - 1),
    ly: y(s[s.length - 1]!),
  }
})

// VI renders after the note so its label can carry the explainer.
const vi = computed(() => {
  const v = props.extras.variabilityIndex
  return props.activity.sport === 'bike' && v ? { v: v.toFixed(2), text: v < 1.05 ? 'very even power' : v < 1.12 ? 'fairly steady' : 'surgy, typical of hills or intervals' } : null
})
const note = computed(() => {
  const d = decoupling.value
  const parts: string[] = []
  if (props.structured || point.value?.flags.includes('intervals')) {
    parts.push('Interval session — decoupling over-reads when output swings, so read the rep consistency in the table instead.')
  } else if (d !== null) {
    const a = Math.abs(d)
    if (a < 5) parts.push('Heart rate stayed coupled to output all session — your aerobic base handled this duration comfortably.')
    else if (a < 10) parts.push('Heart rate crept up relative to output late on: fine for a hard day, worth watching on long aerobic sessions.')
    else parts.push('Output fell away from heart rate in the second half — fatigue, heat, fuelling or pacing too hot early.')
  }
  const f = point.value?.fadePct
  if (f !== null && f !== undefined && Math.abs(f) >= 2) parts.push(`Output at the same HR ${f < 0 ? 'fell' : 'rose'} ${Math.abs(f)}% from early to late.`)
  return parts.join(' ')
})
</script>

<template>
  <ActivityInsightCard v-if="decoupling !== null || efDisplay" eyebrow="Aerobic durability" :tone="tone" why="decoupling-durability">
    <template #headline>
      <template v-if="decoupling !== null">
        {{ decoupling.toFixed(1) }}%<span class="ml-1.5 font-sans text-[14px] font-medium tracking-normal text-mute"><MetricTerm k="decoupling">decoupling</MetricTerm> · {{ verdict }}</span>
      </template>
      <template v-else>{{ efDisplay }}<span class="ml-1.5 font-sans text-[14px] font-medium tracking-normal text-mute"><MetricTerm k="ef">efficiency</MetricTerm></span></template>
    </template>
    <div class="flex flex-wrap items-end gap-x-6 gap-y-3">
      <div v-if="efDisplay && decoupling !== null">
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute"><MetricTerm k="ef">Efficiency</MetricTerm></div>
        <div class="font-mono text-[15px] font-semibold text-ink tnum">{{ efDisplay }} <span class="text-[11px] font-normal text-mute">{{ efUnit }}</span></div>
      </div>
      <div v-if="point?.hrDriftBpm !== null && point?.hrDriftBpm !== undefined">
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute">HR drift</div>
        <div class="font-mono text-[15px] font-semibold text-ink tnum">{{ point.hrDriftBpm > 0 ? '+' : '' }}{{ point.hrDriftBpm }} <span class="text-[11px] font-normal text-mute">bpm</span></div>
      </div>
      <div v-if="point?.fadePct !== null && point?.fadePct !== undefined">
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute">Output @ HR</div>
        <div class="font-mono text-[15px] font-semibold text-ink tnum">{{ point.fadePct > 0 ? '+' : '' }}{{ point.fadePct }}%</div>
      </div>
    </div>
    <figure v-if="spark" class="mt-4">
      <svg :viewBox="`-4 -4 ${spark.W + 8} ${spark.H + 8}`" class="h-[62px] w-full" preserveAspectRatio="none" role="img" :aria-label="`Efficiency across the session ended at ${Math.round(spark.last)}% of the opening value`">
        <line x1="0" :x2="spark.W" :y1="spark.base" :y2="spark.base" stroke="var(--line)" stroke-dasharray="3 3" vector-effect="non-scaling-stroke" />
        <path :d="spark.d" fill="none" :stroke="sportColor(activity.sport)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke" />
      </svg>
      <figcaption class="mt-1 flex justify-between text-[11px] font-mono uppercase tracking-mono text-mute-2">
        <span>Efficiency, start → finish</span><span class="tnum">{{ Math.round(spark.last) }}% of start</span>
      </figcaption>
    </figure>
    <template v-if="note || vi" #note>{{ note }}<template v-if="vi">{{ note ? ' ' : '' }}<MetricTerm k="vi">VI</MetricTerm> {{ vi.v }} — {{ vi.text }}.</template></template>
  </ActivityInsightCard>
</template>

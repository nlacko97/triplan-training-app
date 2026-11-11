<script setup lang="ts">
/**
 * Running form for one run: Garmin dynamics against what the athlete's own
 * pace regression predicts for this pace (so "faster" never reads as "better
 * form"), a per-km ground-contact trace and first-vs-last-third fade.
 * Client-only fetch; the card stays hidden for runs without dynamics.
 */
import type { ActivityDetail } from '~~/server/services/replay/types'
import type { ActivityFormResponse } from '~~/shared/technique'

const props = defineProps<{ activity: ActivityDetail }>()
const api = useApi()
const form = ref<ActivityFormResponse | null>(null)

onMounted(async () => {
  try {
    form.value = await api<ActivityFormResponse>('/api/technique/activity', { query: { externalId: props.activity.externalId } })
  } catch {
    form.value = null
  }
})

const has = computed(() => props.activity.groundContactMs !== null || props.activity.verticalOscillationMm !== null)
const gct = computed(() => form.value?.metrics.find((m) => m.key === 'gct') ?? null)
const tone = computed(() => {
  const v = gct.value?.verdict
  return v === 'better' ? ('positive' as const) : v === 'worse' ? ('warn' as const) : ('neutral' as const)
})
const headline = computed(() => {
  const g = gct.value
  if (!g || g.value === null) return null
  return { value: Math.round(g.value), verdict: g.verdict === 'better' ? 'quicker off the ground than usual' : g.verdict === 'worse' ? 'slower off the ground than usual' : 'typical for this pace' }
})

const fmt = (v: number | null, d: number) => (v === null ? '—' : v.toFixed(d))
const dec: Record<string, number> = { gct: 0, vo: 1, vr: 2, step: 2, cadence: 0, balance: 1 }
const sign = (v: number, d: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}`
const VERDICT_COLOR = { better: 'var(--positive)', worse: 'var(--warn)', same: 'var(--mute)' } as const

const spark = computed(() => {
  const laps = (form.value?.laps ?? []).filter((l) => l.gctMs !== null)
  if (laps.length < 3) return null
  const v = laps.map((l) => l.gctMs!)
  const lo = Math.min(...v) - 4
  const hi = Math.max(...v) + 4
  const W = 240
  const H = 54
  const x = (i: number) => (i / (v.length - 1)) * W
  const y = (n: number) => H - ((n - lo) / (hi - lo)) * H
  return { W, H, d: v.map((n, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(n).toFixed(1)}`).join(''), first: v[0]!, last: v[v.length - 1]! }
})

const note = computed(() => {
  const f = form.value
  if (!f) return ''
  const parts: string[] = []
  const d = f.drift
  if (d && d.laps >= 4) {
    const bits: string[] = []
    if (d.gctPct !== null) bits.push(`ground contact ${sign(d.gctPct, 1)}%`)
    if (d.stepPct !== null) bits.push(`step length ${sign(d.stepPct, 1)}%`)
    if (bits.length) parts.push(`First to last third: ${bits.join(', ')}${d.pacePct !== null ? ` (pace ${sign(d.pacePct, 1)}%)` : ''}.`)
    if ((d.gctPct ?? 0) >= 4 && (d.pacePct ?? 0) >= -1) parts.push('Form faded while pace held: the legs tired before the engine did.')
  }
  if (f.baselineRuns < 15) parts.push(`Comparison uses only ${f.baselineRuns} earlier runs, so treat the verdicts loosely.`)
  return parts.join(' ')
})
</script>

<template>
  <ActivityInsightCard v-if="has" eyebrow="Running form" :tone="tone" why="running-dynamics">
    <template #headline>
      <template v-if="headline">
        {{ headline.value }}<span class="ml-1 font-sans text-[14px] font-medium tracking-normal text-mute">ms contact · {{ headline.verdict }}</span>
      </template>
      <template v-else>
        {{ fmt(activity.groundContactMs, 0) }}<span class="ml-1 font-sans text-[14px] font-medium tracking-normal text-mute">ms ground contact</span>
      </template>
    </template>
    <dl class="grid grid-cols-[auto_1fr_auto] items-baseline gap-x-4 gap-y-1.5 text-[12px]">
      <template v-for="m in form?.metrics ?? []" :key="m.key">
        <template v-if="m.value !== null">
          <dt class="text-mute">{{ m.label }}</dt>
          <dd class="font-mono tnum text-ink">{{ fmt(m.value, dec[m.key]!) }} <span class="text-[11px] text-mute-2">{{ m.unit }}</span></dd>
          <dd class="font-mono tnum text-[11px] text-right" :style="{ color: m.verdict ? VERDICT_COLOR[m.verdict] : 'var(--mute-2)' }">
            <template v-if="m.delta !== null">{{ sign(m.delta, dec[m.key]! + (dec[m.key] === 0 ? 1 : 0)) }} vs usual</template>
          </dd>
        </template>
      </template>
    </dl>
    <figure v-if="spark" class="mt-4">
      <svg :viewBox="`-4 -4 ${spark.W + 8} ${spark.H + 8}`" class="h-[62px] w-full" preserveAspectRatio="none" role="img" :aria-label="`Ground contact per km from ${Math.round(spark.first)} to ${Math.round(spark.last)} milliseconds`">
        <path :d="spark.d" fill="none" stroke="var(--sport-run, var(--accent))" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke" />
      </svg>
      <figcaption class="mt-1 flex justify-between text-[11px] font-mono uppercase tracking-mono text-mute-2">
        <span>Ground contact per km</span><span class="tnum">{{ Math.round(spark.first) }} → {{ Math.round(spark.last) }} ms</span>
      </figcaption>
    </figure>
    <template v-if="note" #note>{{ note }}</template>
  </ActivityInsightCard>
</template>

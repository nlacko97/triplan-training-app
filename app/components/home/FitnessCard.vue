<script setup lang="ts">
/**
 * Fitness trend: CTL now with a six-week sparkline and today's form (TSB) in
 * words. Numbers come from the shared fitness series (/api/stats/summary), the
 * same source as Fitness. Tap → Fitness.
 */
type Point = { date: string; ctl: number | null; tsb: number | null; projected: boolean }

const props = defineProps<{ series: Point[] }>()

const real = computed(() => props.series.filter((p) => !p.projected && p.ctl !== null))
const last = computed(() => real.value[real.value.length - 1] ?? null)
const first = computed(() => real.value[0] ?? null)
const delta = computed(() => (last.value && first.value ? Math.round(last.value.ctl! - first.value.ctl!) : null))
const weeks = computed(() => {
  if (!last.value || !first.value) return 0
  const d = (new Date(`${last.value.date}T00:00:00Z`).getTime() - new Date(`${first.value.date}T00:00:00Z`).getTime()) / 86_400_000
  return Math.max(1, Math.round(d / 7))
})

const form = computed(() => {
  const t = last.value?.tsb
  if (t === null || t === undefined) return null
  if (t > 5) return { label: 'Fresh', tone: 'text-positive' }
  if (t >= -10) return { label: 'Balanced', tone: 'text-ink-2' }
  if (t >= -30) return { label: 'Building', tone: 'text-warn' }
  return { label: 'Overloaded', tone: 'text-danger' }
})

const W = 100
const H = 36
const path = computed(() => {
  const pts = real.value
  if (pts.length < 2) return null
  const vals = pts.map((p) => p.ctl!)
  const min = Math.min(...vals)
  const max = Math.max(...vals)
  const span = Math.max(1, max - min)
  const xy = pts.map((p, i) => [(i / (pts.length - 1)) * W, H - 3 - ((p.ctl! - min) / span) * (H - 6)] as const)
  const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)}`).join(' ')
  return { line, area: `${line} L${W},${H} L0,${H} Z` }
})
</script>

<template>
  <NuxtLink v-if="last" to="/fitness" class="card-tight block p-4 md:p-5 hover:border-ink transition focus-coral" aria-label="Fitness trend">
    <div class="flex items-center justify-between gap-3">
      <h2 class="text-[11px] font-mono uppercase tracking-mono text-mute-2">Fitness</h2>
      <svg viewBox="0 0 24 24" class="w-3.5 h-3.5 text-mute-2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
    </div>
    <div class="mt-2 flex items-end gap-4">
      <div class="shrink-0">
        <div class="flex items-baseline gap-1.5">
          <span class="font-display font-extrabold text-[30px] leading-none tnum">{{ Math.round(last.ctl!) }}</span>
          <span class="text-[12px] font-mono text-mute">CTL</span>
        </div>
        <div v-if="delta !== null" class="mt-1 text-[12px] font-mono tnum" :class="delta > 0 ? 'text-positive' : delta < 0 ? 'text-warn' : 'text-mute'">
          <template v-if="delta === 0">Steady over {{ weeks }} wk</template>
          <template v-else>{{ delta > 0 ? '+' : '' }}{{ delta }} in {{ weeks }} wk</template>
        </div>
      </div>
      <svg v-if="path" :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none" class="flex-1 h-12 min-w-0" aria-hidden="true">
        <path :d="path.area" fill="rgb(var(--c-accent) / 0.12)" />
        <path :d="path.line" fill="none" stroke="var(--accent)" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round" />
      </svg>
    </div>
    <div v-if="form" class="mt-3 pt-3 border-t border-line flex items-center justify-between text-[13px]">
      <span class="text-mute">Form</span>
      <span>
        <span class="font-medium" :class="form.tone">{{ form.label }}</span>
        <span class="ml-1.5 font-mono text-mute tnum">{{ last.tsb! > 0 ? '+' : '' }}{{ Math.round(last.tsb!) }}</span>
      </span>
    </div>
  </NuxtLink>
</template>

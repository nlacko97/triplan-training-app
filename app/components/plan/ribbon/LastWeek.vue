<script setup lang="ts">
/**
 * Last week in one line, like the compliance header on the activity page's
 * plan vs actual: the score, a done / cut short / missed bar, and the one
 * finding that matters most. "Details" opens the full weekly review.
 */
import type { WeeklyReviewDto } from '~~/server/services/review/types'
import { VERDICT } from '~/utils/plan-outcome'

const props = defineProps<{ review: WeeklyReviewDto }>()

const m = computed(() => props.review.metrics)
const overall = computed(() => m.value.compliance.overall)
const pct = computed(() => overall.value.pct)
const pctColor = computed(() => {
  const p = pct.value
  if (p == null) return 'var(--mute-2)'
  return p >= 85 ? 'var(--positive)' : p >= 65 ? 'var(--warn)' : 'var(--danger)'
})
const segments = computed(() => {
  const o = overall.value
  const due = Math.max(1, o.completed + o.partial + o.missed)
  return [
    { key: 'hit', n: o.completed, color: VERDICT.hit.color, label: 'done' },
    { key: 'under', n: o.partial, color: VERDICT.under.color, label: 'cut short' },
    { key: 'missed', n: o.missed, color: VERDICT.missed.color, label: 'missed' },
  ]
    .filter((s) => s.n > 0)
    .map((s) => ({ ...s, pct: (s.n / due) * 100 }))
})
const headline = computed(() => {
  const v = m.value.volume.compliancePct
  const k = m.value.compliance.key
  const parts: string[] = []
  if (v != null) parts.push(`${Math.round(v)}% of planned time`)
  if (k.planned) parts.push(`${k.completed}/${k.planned - k.pending} key sessions`)
  return parts.join(' · ')
})
const topFinding = computed(() => {
  const f = props.review.findings
  return f.find((x) => x.severity === 'warn') ?? f.find((x) => x.severity === 'info') ?? f[0] ?? null
})
const open = ref(false)
</script>

<template>
  <section class="card-raised p-4 md:p-5 min-w-0" aria-labelledby="last-week-h">
    <div class="flex items-center gap-4">
      <div class="shrink-0 text-center">
        <div class="font-display text-[30px] font-extrabold leading-none tnum" :style="{ color: pctColor }">
          <template v-if="pct != null">{{ pct }}<span class="text-[15px]">%</span></template>
          <template v-else>—</template>
        </div>
        <div class="mt-1 text-[10px] font-mono uppercase tracking-mono text-mute">adherence</div>
      </div>
      <div class="min-w-0 flex-1">
        <h2 id="last-week-h" class="text-[11px] font-mono uppercase tracking-mono text-mute">Last week · wk {{ review.weekNumber }}</h2>
        <p class="text-[13px] font-semibold text-ink mt-0.5 truncate tnum">{{ headline }}</p>
        <div v-if="segments.length" class="mt-1.5 flex h-1.5 w-full gap-px overflow-hidden rounded-full bg-line" role="img" :aria-label="segments.map((s) => `${s.n} ${s.label}`).join(', ')">
          <div v-for="s in segments" :key="s.key" class="h-full" :style="{ width: `${s.pct}%`, background: s.color }" />
        </div>
        <div class="mt-1 text-[10.5px] font-mono text-mute truncate">
          <span v-for="(s, i) in segments" :key="s.key"><span v-if="i">, </span>{{ s.n }} {{ s.label }}</span>
          <template v-if="m.extras.length"> · {{ m.extras.length }} unplanned</template>
        </div>
      </div>
    </div>
    <p v-if="topFinding" class="mt-3 text-[12.5px] text-ink-2 leading-snug">
      <span class="font-semibold">{{ topFinding.title }}.</span> <span class="text-mute">{{ topFinding.recommendation }}</span>
    </p>
    <button
      type="button"
      class="mt-3 text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink transition rounded focus-coral"
      :aria-expanded="open"
      @click="open = !open"
    >
      {{ open ? 'Hide review' : 'Full review' }}
    </button>
    <div v-if="open" class="mt-4 -mx-1">
      <ReviewWeekReviewCard :review="review" />
    </div>
  </section>
</template>

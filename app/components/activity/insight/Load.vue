<script setup lang="ts">
/**
 * Fitness impact: what this session added to fitness (CTL) and fatigue (ATL)
 * via the standard EWMA gains (τ = 42 / 7 days) and where it left form (TSB),
 * plus the energy cost — useful context for an endurance athlete's fuelling.
 */
import type { ActivityDetail, ActivityExtras } from '~~/server/services/replay/types'
import { FORM_ZONE_MEANING, FORM_ZONE_TONE, formZone } from '~/utils/formZones'

const TONE_CLASS = { positive: 'text-positive', ink: 'text-ink', warn: 'text-warn', danger: 'text-danger', mute: 'text-mute' } as const

const props = defineProps<{ activity: ActivityDetail; extras: ActivityExtras }>()

const CTL_GAIN = 1 - Math.exp(-1 / 42)
const ATL_GAIN = 1 - Math.exp(-1 / 7)

const m = computed(() => {
  const a = props.activity
  const tss = a.trainingLoad
  if (!tss || tss <= 0) return null
  const ctlGain = tss * CTL_GAIN
  const atlGain = tss * ATL_GAIN
  // Form after the day ≈ CTL − ATL (intervals.icu leaves tsb null on many rows).
  const tsb = a.tsb ?? (a.ctl !== null && a.atl !== null ? a.ctl - a.atl : null)
  return { tss: Math.round(tss), ctlGain, atlGain, ctl: a.ctl, atl: a.atl, tsb }
})

// kJ / kcal are in the Details card; carbs are the fuelling number.
const carbs = computed(() => (props.extras.carbsUsedG ? Math.round(props.extras.carbsUsedG) : null))

const note = computed(() => {
  const x = m.value
  if (!x) return ''
  const parts: string[] = []
  if (x.tsb !== null) {
    const t = x.tsb
    parts.push(`Form ${t > 0 ? '+' : ''}${t.toFixed(0)}: ${FORM_ZONE_MEANING[formZone(t)]}.`)
  }
  if (props.extras.carbsUsedG && props.activity.movingTimeSec && props.activity.movingTimeSec > 5400) {
    const perHour = props.extras.carbsUsedG / (props.activity.movingTimeSec / 3600)
    parts.push(`That's ~${Math.round(perHour)} g/h of carbohydrate — the floor for race-day fuelling at this effort.`)
  }
  return parts.join(' ')
})
</script>

<template>
  <ActivityInsightCard v-if="m" eyebrow="Fitness impact" why="training-load">
    <template #headline>
      {{ m.tss }}<span class="ml-1 font-mono text-[12px] font-medium tracking-normal text-mute"><MetricTerm k="tss">TSS</MetricTerm></span>
    </template>
    <dl class="grid grid-cols-3 gap-3">
      <div>
        <dt class="text-[11px] font-mono uppercase tracking-mono text-mute"><MetricTerm k="ctl">Fitness</MetricTerm></dt>
        <dd class="font-mono text-[15px] font-semibold text-ink tnum">+{{ m.ctlGain.toFixed(1) }}</dd>
        <dd class="text-[11px] font-mono text-mute-2 tnum">CTL {{ m.ctl?.toFixed(0) ?? '—' }}</dd>
      </div>
      <div>
        <dt class="text-[11px] font-mono uppercase tracking-mono text-mute"><MetricTerm k="atl">Fatigue</MetricTerm></dt>
        <dd class="font-mono text-[15px] font-semibold text-ink tnum">+{{ m.atlGain.toFixed(1) }}</dd>
        <dd class="text-[11px] font-mono text-mute-2 tnum">ATL {{ m.atl?.toFixed(0) ?? '—' }}</dd>
      </div>
      <div>
        <dt class="text-[11px] font-mono uppercase tracking-mono text-mute"><MetricTerm k="tsb">Form</MetricTerm></dt>
        <dd class="font-mono text-[15px] font-semibold tnum" :class="m.tsb === null ? 'text-mute' : TONE_CLASS[FORM_ZONE_TONE[formZone(m.tsb)]]">
          {{ m.tsb === null ? '—' : `${m.tsb > 0 ? '+' : ''}${m.tsb.toFixed(0)}` }}
        </dd>
        <dd class="text-[11px] font-mono text-mute-2">TSB after</dd>
      </div>
    </dl>
    <p v-if="carbs" class="mt-4 border-t border-line pt-3 text-[11px] font-mono text-ink-2 tnum">~{{ carbs }} g <MetricTerm k="carbs">carbs burned</MetricTerm></p>
    <template #note>{{ note }}</template>
  </ActivityInsightCard>
</template>

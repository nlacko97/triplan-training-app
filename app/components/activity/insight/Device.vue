<script setup lang="ts">
/**
 * What the watch itself concluded: Garmin / Firstbeat training effect, sweat
 * loss, breathing rate and temperature. All from the stored FIT summary, so
 * it renders with the page. Hidden when the file carried none of it.
 */
import type { ActivityDetail } from '~~/server/services/replay/types'

const props = defineProps<{ activity: ActivityDetail }>()
const a = computed(() => props.activity)

const BENEFIT: Record<number, string> = { 0: 'No benefit', 1: 'Recovery', 2: 'Base', 3: 'Tempo', 4: 'Threshold', 5: 'VO₂max', 6: 'Anaerobic', 7: 'Sprint' }
const TE_LABEL = (v: number) => (v < 1 ? 'no effect' : v < 2 ? 'minor' : v < 3 ? 'maintaining' : v < 4 ? 'improving' : v < 5 ? 'highly improving' : 'overreaching')

const te = computed(() => a.value.trainingEffectAerobic)
const has = computed(() => te.value !== null || a.value.estSweatLossMl !== null || a.value.avgRespirationBpm !== null)
const tone = computed(() => (te.value === null ? ('neutral' as const) : te.value >= 4.5 ? ('warn' as const) : te.value >= 3 ? ('positive' as const) : ('neutral' as const)))
const sweatPerHour = computed(() => {
  const s = a.value.estSweatLossMl
  const sec = a.value.movingTimeSec ?? a.value.durationSec
  return s && sec && sec > 900 ? Math.round(s / (sec / 3600)) : null
})
const benefit = computed(() => (a.value.primaryBenefit !== null ? (BENEFIT[a.value.primaryBenefit] ?? null) : null))
</script>

<template>
  <ActivityInsightCard v-if="has" eyebrow="Garmin read" :tone="tone">
    <template #headline>
      <template v-if="te !== null">
        {{ te.toFixed(1) }}<span class="ml-1.5 font-sans text-[14px] font-medium tracking-normal text-mute">aerobic effect · {{ TE_LABEL(te) }}</span>
      </template>
      <template v-else-if="a.estSweatLossMl !== null">
        {{ Math.round(a.estSweatLossMl) }}<span class="ml-1.5 font-sans text-[14px] font-medium tracking-normal text-mute">mL sweat lost</span>
      </template>
    </template>
    <div class="flex flex-wrap gap-x-6 gap-y-3">
      <div v-if="a.trainingEffectAnaerobic !== null && a.trainingEffectAnaerobic > 0">
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute">Anaerobic</div>
        <div class="font-mono text-[15px] font-semibold text-ink tnum">{{ a.trainingEffectAnaerobic.toFixed(1) }}</div>
      </div>
      <div v-if="benefit">
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute">Primary benefit</div>
        <div class="font-mono text-[15px] font-semibold text-ink">{{ benefit }}</div>
      </div>
      <div v-if="a.estSweatLossMl !== null && te !== null">
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute">Sweat</div>
        <div class="font-mono text-[15px] font-semibold text-ink tnum">{{ Math.round(a.estSweatLossMl) }} <span class="text-[11px] font-normal text-mute">mL<template v-if="sweatPerHour"> · {{ sweatPerHour }}/h</template></span></div>
      </div>
      <div v-if="a.avgRespirationBpm !== null">
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute">Breathing</div>
        <div class="font-mono text-[15px] font-semibold text-ink tnum">{{ Math.round(a.avgRespirationBpm) }} <span class="text-[11px] font-normal text-mute">/min</span></div>
      </div>
      <div v-if="a.avgTempC !== null">
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute">Temp</div>
        <div class="font-mono text-[15px] font-semibold text-ink tnum">{{ Math.round(a.avgTempC) }}<span class="text-[11px] font-normal text-mute">°C</span></div>
      </div>
    </div>
    <template #note>Estimates from Garmin's Firstbeat engine. Useful for trends and fluid planning rather than as lab measurements.</template>
  </ActivityInsightCard>
</template>

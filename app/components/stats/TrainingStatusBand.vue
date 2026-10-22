<script setup lang="ts">
/**
 * Training-status read — the load-management diagnosis. Surfaces the
 * deterministic numbers already computed by the insights builder
 * (rampPerWeek, ACWR + zone, monotony, headline) that the page used to drop.
 */
type AcwrZone = 'detraining' | 'optimal' | 'caution' | 'high_risk' | 'unknown'
type TrainingStatus = {
  ctlNow: number | null
  ctl4wkAgo: number | null
  rampPerWeek: number | null
  acute7: number | null
  chronicWeekly: number | null
  acwr: number | null
  acwrZone: AcwrZone
  monotony: number | null
  strain: number | null
  fitnessTrend: 'rising' | 'flat' | 'declining' | 'unknown'
  tsbNow: number | null
  headline: string
}

const props = defineProps<{ status: TrainingStatus | null }>()

const ACWR_ZONES = [
  { from: 0.5, to: 0.8, color: 'var(--mute-2)' },
  { from: 0.8, to: 1.3, color: 'var(--positive)' },
  { from: 1.3, to: 1.5, color: 'var(--warn)' },
  { from: 1.5, to: 2.0, color: 'var(--danger)' },
]

const zoneMeta: Record<AcwrZone, { label: string; tone: string }> = {
  detraining: { label: 'Detraining', tone: 'text-warn' },
  optimal: { label: 'Optimal', tone: 'text-positive' },
  caution: { label: 'Caution', tone: 'text-warn' },
  high_risk: { label: 'High risk', tone: 'text-accent' },
  unknown: { label: 'Unknown', tone: 'text-mute' },
}

const ramp = computed(() => {
  const v = props.status?.rampPerWeek
  if (v === null || v === undefined) return { value: '—', tone: 'text-ink', note: '' }
  const tone =
    v < 0 ? 'text-mute' : v <= 7 ? 'text-positive' : v <= 10 ? 'text-warn' : 'text-accent'
  const note = v < 0 ? 'easing off' : v <= 7 ? 'productive' : v <= 10 ? 'aggressive' : 'spiking'
  return { value: `${v > 0 ? '+' : ''}${v.toFixed(1)}`, tone, note }
})

const monotony = computed(() => {
  const v = props.status?.monotony
  if (v === null || v === undefined) return { value: '—', tone: 'text-ink', note: '' }
  const tone = v > 2 ? 'text-warn' : 'text-ink'
  const note = v > 2 ? 'too samey' : 'good variation'
  return { value: v.toFixed(2), tone, note }
})

const trendArrow = computed(() => {
  switch (props.status?.fitnessTrend) {
    case 'rising':
      return { glyph: '↗', tone: 'text-positive', label: 'Rising' }
    case 'declining':
      return { glyph: '↘', tone: 'text-warn', label: 'Declining' }
    case 'flat':
      return { glyph: '→', tone: 'text-mute', label: 'Holding' }
    default:
      return { glyph: '·', tone: 'text-mute-2', label: 'Unknown' }
  }
})
</script>

<template>
  <UiCard v-if="status" class="card-raised" padding="p-5 md:p-6">
    <div class="flex items-start justify-between gap-4 mb-4 flex-wrap">
      <div class="flex items-center gap-2">
        <UiMonoLabel>Training status</UiMonoLabel>
        <span class="text-[11px] font-mono font-semibold" :class="trendArrow.tone">
          {{ trendArrow.glyph }} {{ trendArrow.label }}
        </span>
      </div>
      <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2">
        Load · ramp · monotony
      </span>
    </div>

    <!-- Headline diagnosis -->
    <p class="font-display font-bold text-[19px] md:text-[22px] leading-[1.15] tracking-tight max-w-2xl mb-6">
      {{ status.headline }}
    </p>

    <div class="grid grid-cols-1 sm:grid-cols-3 gap-5">
      <!-- Ramp -->
      <div>
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute mb-1.5">Fitness ramp</div>
        <div class="flex items-baseline gap-2">
          <span class="font-display font-extrabold text-[34px] leading-none tnum" :class="ramp.tone">{{ ramp.value }}</span>
          <span class="text-[11px] font-mono text-mute-2">CTL / wk</span>
        </div>
        <div class="text-[11px] font-mono mt-1.5" :class="ramp.tone">{{ ramp.note }}</div>
      </div>

      <!-- ACWR with safe-band gauge -->
      <div class="sm:border-x sm:border-line/70 sm:px-5">
        <div class="flex items-center justify-between mb-1.5">
          <div class="text-[11px] font-mono uppercase tracking-mono text-mute">Acute : chronic</div>
          <span class="text-[11px] font-mono font-semibold" :class="zoneMeta[status.acwrZone].tone">
            {{ zoneMeta[status.acwrZone].label }}
          </span>
        </div>
        <div class="flex items-baseline gap-2 mb-2.5">
          <span class="font-display font-extrabold text-[34px] leading-none tnum" :class="zoneMeta[status.acwrZone].tone">
            {{ status.acwr?.toFixed(2) ?? '—' }}
          </span>
        </div>
        <UiBandMeter :value="status.acwr" :min="0.5" :max="2.0" :zones="ACWR_ZONES" :ticks="[0.8, 1.3, 1.5]" />
      </div>

      <!-- Monotony -->
      <div>
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute mb-1.5">Monotony</div>
        <div class="flex items-baseline gap-2">
          <span class="font-display font-extrabold text-[34px] leading-none tnum" :class="monotony.tone">{{ monotony.value }}</span>
        </div>
        <div class="text-[11px] font-mono mt-1.5" :class="monotony.tone">{{ monotony.note }}</div>
        <div v-if="status.acute7 !== null" class="text-[11px] font-mono text-mute-2 mt-2">
          {{ status.acute7 }} load this week · {{ status.chronicWeekly ?? '—' }} typical
        </div>
      </div>
    </div>
  </UiCard>
</template>

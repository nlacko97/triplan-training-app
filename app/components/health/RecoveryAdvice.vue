<script setup lang="ts">
/**
 * Recovery advice — quick "push / maintain / recover" recommendation built
 * from readiness, HRV-vs-baseline, RHR, sleep, and self-reported soreness.
 *
 * The recommendation is intentionally simple: 3 buckets, plain explanation,
 * and 2–3 micro-tips. We're augmenting an athlete's intuition, not replacing
 * a coach.
 */
import type { ApiWellness } from '~~/shared/types/activity'
import type { MetricComponent, ReadinessDetail } from '~/composables/useReadiness'

/**
 * HRV / RHR signals come straight from the shared readiness model (7-day
 * rolling mean vs 60-day baseline normal range), so this card can never
 * disagree with the readiness ring.
 */
const props = defineProps<{
  /** The wellness entry the readiness detail describes (its as-of day). */
  entry: ApiWellness | null
  detail: ReadinessDetail
}>()

type Signal = { label: string; status: 'good' | 'mute' | 'warn'; detail: string }

function fmtPct(v: number | null): string {
  if (v === null) return ''
  return `${v > 0 ? '+' : ''}${v.toFixed(0)}% vs baseline`
}

/** Baseline-relative signal; `higherIsBetter` decides which side is good. */
function metricSignal(label: string, m: MetricComponent, higherIsBetter: boolean): Signal | null {
  if (m.status === 'unknown') return null
  const good = higherIsBetter ? m.status === 'above' : m.status === 'below'
  const bad = higherIsBetter ? m.status === 'below' : m.status === 'above'
  return {
    label,
    status: good ? 'good' : bad ? 'warn' : 'mute',
    detail: `7d ${fmtPct(m.deltaPct)}${m.status === 'normal' ? ' · normal' : ''}`,
  }
}

const analysis = computed(() => {
  const today = props.entry
  const readiness = props.detail.score
  if (!today && readiness === null) return null

  const signals: Signal[] = []
  let score = 0
  let weighted = 0

  // Readiness (most important)
  if (readiness !== null) {
    if (readiness >= 75) { signals.push({ label: 'Readiness', status: 'good', detail: `${Math.round(readiness)} · ready to push` }); score += 1 }
    else if (readiness >= 50) { signals.push({ label: 'Readiness', status: 'mute', detail: `${Math.round(readiness)} · steady` }); score += 0.5 }
    else { signals.push({ label: 'Readiness', status: 'warn', detail: `${Math.round(readiness)} · under-recovered` }); score -= 0.5 }
    weighted += 1
  }

  // HRV (7-day rolling vs 60-day normal range)
  const hrv = metricSignal('HRV', props.detail.components.hrv, true)
  if (hrv) {
    signals.push(hrv)
    score += hrv.status === 'good' ? 1 : hrv.status === 'warn' ? -1 : 0
    weighted += 1
  }

  // RHR (lower = better)
  const rhr = metricSignal('Resting HR', props.detail.components.restingHr, false)
  if (rhr) {
    signals.push(rhr)
    score += rhr.status === 'good' ? 0.8 : rhr.status === 'warn' ? -0.8 : 0
    weighted += 0.8
  }

  // Sleep
  if (today && today.sleepDurationSec !== null) {
    const hrs = today.sleepDurationSec / 3600
    if (hrs >= 7.5) { signals.push({ label: 'Sleep', status: 'good', detail: `${hrs.toFixed(1)}h` }); score += 0.6 }
    else if (hrs < 6) { signals.push({ label: 'Sleep', status: 'warn', detail: `${hrs.toFixed(1)}h · short` }); score -= 0.8 }
    else { signals.push({ label: 'Sleep', status: 'mute', detail: `${hrs.toFixed(1)}h` }) }
    weighted += 0.7
  }

  // Soreness / fatigue
  if (today && today.soreness !== null && today.soreness > 0) {
    if (today.soreness >= 4) { signals.push({ label: 'Soreness', status: 'warn', detail: `${today.soreness}/5 · high` }); score -= 0.6 }
    else if (today.soreness <= 2) { signals.push({ label: 'Soreness', status: 'good', detail: `${today.soreness}/5 · low` }); score += 0.3 }
    else { signals.push({ label: 'Soreness', status: 'mute', detail: `${today.soreness}/5` }) }
    weighted += 0.4
  }

  if (weighted < 1) return null
  const normalised = score / weighted

  let bucket: 'push' | 'maintain' | 'recover'
  if (normalised >= 0.5) bucket = 'push'
  else if (normalised >= -0.15) bucket = 'maintain'
  else bucket = 'recover'

  return { signals, bucket }
})

const advice = computed(() => {
  const a = analysis.value
  if (!a) return null
  if (a.bucket === 'push') {
    return {
      title: 'Green light — ready for quality',
      color: 'var(--positive)',
      bg: 'rgb(var(--c-positive) / 0.08)',
      tone: 'positive' as const,
      blurb: 'Your recovery markers are strong. If a key session is planned, today you can commit to it fully.',
      tips: [
        'On intervals, aim for the top of the target zone rather than holding back.',
        'Hydrate aggressively — RPE can drop more than expected when fresh.',
        'Re-test if it feels off after warm-up; trust your body over numbers.',
      ],
    }
  }
  if (a.bucket === 'maintain') {
    return {
      title: 'Steady — train as planned',
      color: 'var(--sport-swim)',
      bg: 'rgb(var(--c-sport-swim) / 0.08)',
      tone: 'mute' as const,
      blurb: 'Recovery markers are within range. Stick to your planned session and let perceived effort be your guide.',
      tips: [
        'Keep aerobic work in Z2 — no need to chase numbers.',
        'Add 5 extra minutes of cooldown to bank recovery.',
        'Watch RPE: if Z2 feels like Z3, downgrade the session.',
      ],
    }
  }
  return {
    title: 'Back off today',
    color: 'var(--warn)',
    bg: 'rgb(var(--c-warn) / 0.1)',
    tone: 'warn' as const,
    blurb: 'Multiple recovery markers are below your norm. Today is a recovery, mobility, or skill day — not intensity.',
    tips: [
      'Replace intervals with easy aerobic spin or zone-2 swim.',
      'Prioritise an extra hour of sleep tonight, not double-session.',
      'If RHR stays elevated for 3+ days, consider a planned rest day.',
    ],
  }
})

function dotColor(s: Signal['status']): string {
  return s === 'good' ? 'var(--positive)' : s === 'warn' ? 'var(--warn)' : 'var(--mute-2)'
}
</script>

<template>
  <div
v-if="advice && analysis" class="rounded-card p-5 mb-4 border"
    :style="{ background: advice.bg, borderColor: `color-mix(in srgb, ${advice.color} 25%, transparent)` }">
    <div class="flex items-start justify-between mb-3 flex-wrap gap-3">
      <div>
        <div class="text-[11px] font-mono uppercase tracking-mono mb-1" :style="{ color: advice.color }">
          {{ detail.isStale ? `Prescription · from ${detail.asOfDate}` : "Today's prescription" }}
        </div>
        <div class="font-display font-extrabold text-[22px] leading-tight tracking-tight" :style="{ color: advice.color }">
          {{ advice.title }}
        </div>
      </div>
      <div
class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-surface border text-[11px] font-mono uppercase tracking-mono font-bold"
        :style="{ borderColor: `color-mix(in srgb, ${advice.color} 25%, transparent)`, color: advice.color }">
        <span class="w-1.5 h-1.5 rounded-full" :style="{ background: advice.color }" />
        {{ analysis.bucket }}
      </div>
    </div>

    <p class="text-[12.5px] text-ink-2 leading-relaxed mb-4">{{ advice.blurb }}</p>

    <!-- Signal grid -->
    <div class="grid grid-cols-2 md:grid-cols-3 gap-2 mb-4">
      <div
v-for="s in analysis.signals" :key="s.label"
        class="bg-surface rounded-card-tight px-3 py-2 border border-line/60 flex items-center gap-2">
        <span class="w-2 h-2 rounded-full shrink-0" :style="{ background: dotColor(s.status) }" />
        <div class="min-w-0">
          <div class="text-[11px] font-mono uppercase tracking-mono text-mute leading-none mb-1">{{ s.label }}</div>
          <div class="text-[11px] font-mono text-ink-2 truncate">{{ s.detail }}</div>
        </div>
      </div>
    </div>

    <!-- Tips -->
    <ul class="space-y-1.5">
      <li v-for="tip in advice.tips" :key="tip" class="flex items-start gap-2 text-[12px] text-ink-2 leading-relaxed">
        <span class="mt-1.5 w-1 h-1 rounded-full shrink-0" :style="{ background: advice.color }" />
        <span>{{ tip }}</span>
      </li>
    </ul>
  </div>
</template>

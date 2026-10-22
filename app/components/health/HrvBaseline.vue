<script setup lang="ts">
/**
 * HRV vs baseline — the single most actionable recovery signal. Plots daily
 * HRV and its 7-day rolling mean against the athlete's 60-day normal range
 * (baseline mean ± 0.75 SD, taken from the days *before* the rolling window),
 * exactly as the shared readiness model scores it. A week of suppressed HRV
 * therefore stays visibly below the band instead of dragging the band down.
 */
import type { ApiWellness } from '~~/shared/types/activity'
import { computeReadinessDetail, READINESS_NORMAL_BAND_SD } from '~/composables/useReadiness'
/** Full wellness history, oldest → newest (≥ 67 days for a full baseline). */
const props = defineProps<{ entries: ApiWellness[] }>()

const W = 600
const H = 150
const PAD_L = 30
const PAD_R = 12
const PAD_T = 12
const PAD_B = 22
const PLOT_H = H - PAD_T - PAD_B

const STATUS: Record<'below' | 'normal' | 'above', { label: string; hex: string }> = {
  above: { label: 'Elevated', hex: 'var(--positive)' },
  normal: { label: 'Normal', hex: 'var(--mute)' },
  below: { label: 'Suppressed', hex: 'var(--danger)' },
}

const model = computed(() => {
  const all = props.entries
  const idxs = all.map((e, i) => (e.hrvRmssd !== null ? i : -1)).filter((i) => i >= 0).slice(-35)
  // Each point: daily HRV + the model's rolling mean / normal band as of that day.
  const pts = idxs
    .map((i) => {
      const e = all[i]!
      const hrv = computeReadinessDetail(all.slice(0, i + 1), { today: e.date }).components.hrv
      return {
        date: e.date,
        hrv: e.hrvRmssd as number,
        rolling: hrv.rollingMean,
        low: hrv.normalLow,
        high: hrv.normalHigh,
        status: hrv.status,
        deltaPct: hrv.deltaPct,
      }
    })
  if (pts.length < 4) return null
  const banded = pts.filter((p) => p.low !== null && p.high !== null)

  const all_ = pts.flatMap((p) => [p.hrv, p.rolling, p.low, p.high].filter((v): v is number => v !== null))
  const lo = Math.min(...all_)
  const hi = Math.max(...all_)
  const pad = (hi - lo) * 0.15 || 4
  const yLo = lo - pad
  const yHi = hi + pad
  const n = pts.length
  const xOf = (i: number) => PAD_L + (n === 1 ? (W - PAD_L - PAD_R) / 2 : ((W - PAD_L - PAD_R) * i) / (n - 1))
  const yOf = (v: number) => PAD_T + PLOT_H - ((v - yLo) / (yHi - yLo)) * PLOT_H

  const P = pts.map((p, i) => ({ ...p, x: xOf(i), y: yOf(p.hrv) }))
  const path = (xs: Array<{ x: number; y: number }>) =>
    xs.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
  const line = path(P)
  const rollingLine = path(P.filter((p) => p.rolling !== null).map((p) => ({ x: p.x, y: yOf(p.rolling!) })))
  const bandPts = P.filter((p) => p.low !== null && p.high !== null)
  const band = bandPts.length >= 2
    ? [
        ...bandPts.map((p) => `${p.x.toFixed(1)},${yOf(p.high!).toFixed(1)}`),
        ...[...bandPts].reverse().map((p) => `${p.x.toFixed(1)},${yOf(p.low!).toFixed(1)}`),
      ].join(' ')
    : ''

  const last = P[P.length - 1]!
  const status = last.status === 'unknown' ? null : STATUS[last.status]

  const labels = P.filter((_, i) => i % Math.max(1, Math.ceil(n / 4)) === 0 || i === n - 1).map((p, idx, arr) => ({
    x: p.x,
    anchor: idx === 0 ? 'start' : idx === arr.length - 1 ? 'end' : 'middle',
    label: new Date(`${p.date}T00:00:00Z`).toLocaleDateString('en-US', { day: 'numeric', month: 'short' }),
  }))

  return {
    line,
    rollingLine,
    band,
    hasBaseline: banded.length > 0,
    last,
    statusLabel: status?.label ?? 'Building baseline',
    statusHex: status?.hex ?? 'var(--mute-2)',
    labels,
  }
})
</script>

<template>
  <UiCard padding="p-5 md:p-6">
    <div class="flex items-start justify-between gap-4 mb-5 flex-wrap">
      <div>
        <UiMonoLabel class="mb-2">HRV vs baseline</UiMonoLabel>
        <div v-if="model" class="flex items-baseline gap-2 flex-wrap">
          <span class="font-display font-extrabold text-[40px] leading-none tnum" :style="{ color: model.statusHex }">{{ (model.last.rolling ?? model.last.hrv).toFixed(0) }}</span>
          <span class="text-[11px] font-mono text-mute-2">ms · 7d avg</span>
          <span v-if="model.last.deltaPct !== null" class="text-[12px] font-mono font-semibold ml-1" :style="{ color: model.statusHex }">
            {{ model.last.deltaPct > 0 ? '+' : '' }}{{ model.last.deltaPct.toFixed(0) }}%
          </span>
        </div>
      </div>
      <span
        v-if="model"
        class="chip font-mono shrink-0"
        :style="{ background: `color-mix(in srgb, ${model.statusHex} 9%, transparent)`, color: model.statusHex }"
      >
        <span class="w-1.5 h-1.5 rounded-full" :style="{ background: model.statusHex }" />
        {{ model.statusLabel }}
      </span>
    </div>

    <div v-if="model">
      <svg :viewBox="`0 0 ${W} ${H}`" class="w-full h-auto">
        <!-- 60-day normal range -->
        <polygon v-if="model.band" :points="model.band" fill="var(--mute)" fill-opacity="0.1" />
        <!-- Daily HRV -->
        <path :d="model.line" fill="none" stroke="var(--positive)" stroke-width="1.2" stroke-opacity="0.45" stroke-linecap="round" stroke-linejoin="round" />
        <!-- 7-day rolling mean -->
        <path :d="model.rollingLine" fill="none" stroke="var(--positive)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
        <circle :cx="model.last.x" :cy="model.last.y" r="4" :fill="model.statusHex" stroke="var(--surface)" stroke-width="1.5" />
        <text v-for="(l, i) in model.labels" :key="i" :x="l.x" :y="H - 6" :text-anchor="l.anchor" fill="var(--mute-2)" style="font-family: 'JetBrains Mono', monospace; font-size: 8px">{{ l.label }}</text>
      </svg>
      <div class="flex items-center gap-4 mt-2 text-[11px] font-mono uppercase tracking-mono text-mute flex-wrap">
        <span class="flex items-center gap-1.5"><span class="w-3 h-[1.5px] bg-positive/50 inline-block rounded" />Daily</span>
        <span class="flex items-center gap-1.5"><span class="w-3 h-[2.5px] bg-positive inline-block rounded" />7-day avg</span>
        <span class="flex items-center gap-1.5"><span class="w-3 h-[6px] inline-block rounded-sm bg-mute/20" />60-day normal (± {{ READINESS_NORMAL_BAND_SD }} SD)</span>
      </div>
      <p v-if="!model.hasBaseline" class="text-[11px] text-mute-2 mt-2">
        Normal range appears once there are a couple of weeks of HRV before the current 7-day window.
      </p>
    </div>
    <div v-else class="py-8 text-center text-[12px] font-mono uppercase tracking-mono text-mute-2">
      Need a few more HRV readings to build a baseline
    </div>
  </UiCard>
</template>

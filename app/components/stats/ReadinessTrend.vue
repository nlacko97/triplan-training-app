<script setup lang="ts">
/**
 * Recovery markers — HRV, resting HR, sleep duration and sleep score.
 * For each we show the latest reading, how the 7-day rolling mean compares to
 * the 60-day baseline before it (same windows as shared/readiness.ts) (with direction-aware colouring — higher HRV is good, lower
 * RHR is good), and a 14-day sparkline tinted by whether the trend helps or
 * hurts recovery.
 */
type Signal = {
  date: string
  hrv: number | null
  restingHr: number | null
  sleepHours: number | null
  sleepScore: number | null
}

import { READINESS_BASELINE_DAYS, READINESS_ROLLING_DAYS } from '~/composables/useReadiness'

type MetricKey = 'hrv' | 'restingHr' | 'sleepHours' | 'sleepScore'

const props = defineProps<{ rows: Signal[] }>()

const ordered = computed(() => [...props.rows].sort((a, b) => a.date.localeCompare(b.date)))

const CONFIG: Array<{
  key: MetricKey
  label: string
  unit: string
  higherBetter: boolean
  /** Dead-zone: |delta| below this reads as "steady". */
  epsilon: number
  decimals: number
}> = [
  { key: 'hrv', label: 'HRV', unit: 'ms', higherBetter: true, epsilon: 1.5, decimals: 0 },
  { key: 'restingHr', label: 'Resting HR', unit: 'bpm', higherBetter: false, epsilon: 0.8, decimals: 0 },
  { key: 'sleepHours', label: 'Sleep', unit: 'h', higherBetter: true, epsilon: 0.2, decimals: 1 },
  { key: 'sleepScore', label: 'Sleep score', unit: '', higherBetter: true, epsilon: 2, decimals: 0 },
]

const W = 240
const H = 44

const isNum = (v: number | null): v is number => v !== null
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : null)

type Tile = {
  key: MetricKey
  label: string
  unit: string
  latest: number | null
  decimals: number
  delta: number | null
  direction: 'up' | 'down' | 'flat'
  favorable: boolean | null
  spark: string
  hasData: boolean
}

const tiles = computed<Tile[]>(() => {
  const rows = ordered.value
  const n = rows.length
  return CONFIG.map((c) => {
    const all = rows.map((r) => r[c.key])
    const allVals = all.filter(isNum)
    const latest = [...all].reverse().find(isNum) ?? null

    const recentVals = rows.slice(-READINESS_ROLLING_DAYS).map((r) => r[c.key]).filter(isNum)
    const baseVals = rows
      .slice(Math.max(0, n - READINESS_ROLLING_DAYS - READINESS_BASELINE_DAYS), Math.max(0, n - READINESS_ROLLING_DAYS))
      .map((r) => r[c.key])
      .filter(isNum)
    const recentMean = mean(recentVals)
    const baseMean = mean(baseVals)
    const delta = recentMean !== null && baseMean !== null ? recentMean - baseMean : null

    let direction: Tile['direction'] = 'flat'
    let favorable: boolean | null = null
    if (delta !== null) {
      if (Math.abs(delta) < c.epsilon) {
        direction = 'flat'
        favorable = null
      } else {
        direction = delta > 0 ? 'up' : 'down'
        favorable = c.higherBetter ? delta > 0 : delta < 0
      }
    }

    // Sparkline over the last 14 entries.
    const window = rows.slice(-14).map((r) => r[c.key])
    const winVals = window.filter(isNum)
    let spark = ''
    if (winVals.length >= 2) {
      const min = Math.min(...winVals)
      const max = Math.max(...winVals)
      const range = Math.max(1e-6, max - min)
      const drawable = window
        .map((v, i) => ({ v, i }))
        .filter((p): p is { v: number; i: number } => p.v !== null)
      const stepX = W / Math.max(1, window.length - 1)
      spark = drawable
        .map((p, idx) => {
          const x = p.i * stepX
          const y = H - 4 - ((p.v - min) / range) * (H - 8)
          return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`
        })
        .join(' ')
    }

    return {
      key: c.key,
      label: c.label,
      unit: c.unit,
      latest,
      decimals: c.decimals,
      delta,
      direction,
      favorable,
      spark,
      hasData: allVals.length > 0,
    }
  })
})

const anyData = computed(() => tiles.value.some((t) => t.hasData))

function strokeFor(t: Tile): string {
  if (t.favorable === true) return 'var(--positive)'
  if (t.favorable === false) return 'var(--danger)'
  return 'var(--mute-2)'
}

function fmtDelta(t: Tile): string {
  if (t.delta === null) return ''
  const sign = t.delta > 0 ? '+' : ''
  return `${sign}${t.delta.toFixed(t.decimals === 0 ? (Math.abs(t.delta) < 1 ? 1 : 0) : t.decimals)}`
}

const ARROW: Record<Tile['direction'], string> = { up: '↑', down: '↓', flat: '→' }
</script>

<template>
  <div v-if="!anyData" class="text-[12.5px] text-mute-2 italic py-6 text-center">
    Connect intervals.icu wellness to see your recovery markers.
  </div>
  <div v-else class="grid grid-cols-2 gap-3">
    <div v-for="t in tiles" :key="t.key" class="bg-bg rounded-card-tight p-3 relative overflow-hidden">
      <div class="flex items-baseline justify-between mb-1">
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute">{{ t.label }}</div>
        <div
          v-if="t.delta !== null"
          class="text-[11px] font-mono font-medium flex items-center gap-0.5"
          :class="t.favorable === true ? 'text-positive' : t.favorable === false ? 'text-accent' : 'text-mute-2'"
          title="7-day mean vs prior 60-day baseline"
        >
          <span>{{ ARROW[t.direction] }}</span>
          <span>{{ fmtDelta(t) }}</span>
        </div>
      </div>

      <div class="font-display font-extrabold text-[20px] leading-none">
        {{ t.latest !== null ? t.latest.toFixed(t.decimals) : '—' }}
        <span v-if="t.latest !== null && t.unit" class="text-[11px] font-mono text-mute ml-0.5">{{ t.unit }}</span>
      </div>

      <svg
        v-if="t.spark"
        :viewBox="`0 0 ${W} ${H}`"
        class="w-full h-[34px] mt-1.5"
        preserveAspectRatio="none"
      >
        <path
          :d="t.spark"
          fill="none"
          :stroke="strokeFor(t)"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
      <div v-else class="h-[34px] mt-1.5 flex items-end">
        <span class="text-[11px] font-mono text-mute-2">not enough data</span>
      </div>
    </div>
  </div>
</template>

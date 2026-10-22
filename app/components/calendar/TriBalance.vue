<script setup lang="ts">
/**
 * Triathlon balance — swim/bike/run proportion as a tri-ring + key ratios.
 *
 * Shows how this month's training time is split between the three sports
 * compared to "ideal" weekly triathlon distribution (S:B:R ≈ 20:50:30 for
 * mid-distance, 15:55:30 for long-course). Highlights gaps so athletes can
 * see if they're neglecting one discipline.
 */
import type { ApiActivity } from '~~/shared/types/activity'
import { formatDuration } from '~/composables/useFormat'

const props = defineProps<{
  activities: ApiActivity[]
  monthAnchor: string
}>()

// "Balanced triathlete" target weights based on Olympic / 70.3 distance norms
const IDEAL: Record<'swim' | 'bike' | 'run', number> = { swim: 0.20, bike: 0.50, run: 0.30 }

const monthData = computed(() => {
  const [y, m] = props.monthAnchor.split('-').map(Number)
  const sports: Record<'swim' | 'bike' | 'run', number> = { swim: 0, bike: 0, run: 0 }
  let totalSec = 0
  for (const a of props.activities) {
    const [ay, am] = a.date.split('-').map(Number)
    if (ay !== y || am !== m) continue
    if (a.sport === 'swim' || a.sport === 'bike' || a.sport === 'run') {
      sports[a.sport] += a.durationSec ?? 0
      totalSec += a.durationSec ?? 0
    }
  }
  return { sports, totalSec }
})

const triData = computed(() => {
  const { sports, totalSec } = monthData.value
  if (totalSec < 60) return null
  const sportsArr = (['swim', 'bike', 'run'] as const).map((s) => {
    const actualPct = sports[s] / totalSec
    const idealPct = IDEAL[s]
    const delta = actualPct - idealPct
    return {
      sport: s,
      seconds: sports[s],
      actualPct,
      idealPct,
      delta,
      gap: delta < -0.05 ? 'low' as const : delta > 0.10 ? 'high' as const : 'ok' as const,
    }
  })
  return { sportsArr, totalSec }
})

// Donut ring slices
const RADIUS = 38
const CIRCUM = 2 * Math.PI * RADIUS

const slices = computed(() => {
  const data = triData.value
  if (!data) return []
  let offset = 0
  return data.sportsArr.map((s) => {
    const len = s.actualPct * CIRCUM
    const slice = { ...s, len, offset, color: sportColor(s.sport) }
    offset += len + 1 // tiny gap
    return slice
  })
})

const insight = computed(() => {
  const data = triData.value
  if (!data) return null
  const lowest = data.sportsArr.find((s) => s.gap === 'low')
  if (lowest) {
    return { tone: 'warn' as const, text: `${lowest.sport[0]!.toUpperCase() + lowest.sport.slice(1)} is under-trained — only ${Math.round(lowest.actualPct * 100)}% of total time.` }
  }
  const highest = data.sportsArr.find((s) => s.gap === 'high')
  if (highest) {
    return { tone: 'mute' as const, text: `Heavy ${highest.sport} bias this month — ${Math.round(highest.actualPct * 100)}% of total time.` }
  }
  return { tone: 'positive' as const, text: 'Balanced triathlon distribution this month.' }
})
</script>

<template>
  <div v-if="triData" class="bg-card rounded-card border border-line p-5">
    <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-3">Triathlon balance</div>

    <div class="flex items-center gap-5">
      <!-- Donut ring -->
      <div class="relative w-[120px] h-[120px] shrink-0">
        <svg viewBox="0 0 96 96" class="w-full h-full -rotate-90">
          <!-- Track -->
          <circle cx="48" cy="48" :r="RADIUS" fill="none" stroke="var(--line)" stroke-width="9" />
          <!-- Slices -->
          <circle
            v-for="s in slices" :key="s.sport"
            cx="48" cy="48" :r="RADIUS"
            fill="none"
            :stroke="s.color"
            stroke-width="9"
            stroke-linecap="butt"
            :stroke-dasharray="`${s.len.toFixed(2)} ${(CIRCUM - s.len).toFixed(2)}`"
            :stroke-dashoffset="-s.offset.toFixed(2)"
          />
        </svg>
        <div class="absolute inset-0 flex flex-col items-center justify-center">
          <span class="font-display font-extrabold text-[14px] leading-none">{{ formatDuration(triData.totalSec) }}</span>
          <span class="text-[11px] font-mono uppercase tracking-mono text-mute mt-1">SBR total</span>
        </div>
      </div>

      <!-- Rows -->
      <div class="flex-1 space-y-2.5">
        <div v-for="s in triData.sportsArr" :key="s.sport">
          <div class="flex items-center gap-2 mb-1">
            <svg viewBox="0 0 24 24" class="w-3.5 h-3.5" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" :style="{ stroke: sportColor(s.sport) }">
              <path :d="sportIcon(s.sport)" />
            </svg>
            <span class="text-[11px] font-mono capitalize" :style="{ color: sportColor(s.sport) }">{{ s.sport }}</span>
            <span class="ml-auto text-[11px] font-mono font-bold text-ink-2 tabular-nums">{{ Math.round(s.actualPct * 100) }}%</span>
            <span class="text-[11px] font-mono text-mute-2 ml-1">/ {{ Math.round(s.idealPct * 100) }}%</span>
          </div>
          <div class="h-1.5 rounded-full bg-bg overflow-hidden relative">
            <!-- Ideal marker -->
            <div
class="absolute top-0 bottom-0 w-px bg-ink/40"
              :style="{ left: `${s.idealPct * 100}%` }"
            />
            <div
class="h-full rounded-full transition-all duration-700"
              :style="{ width: `${Math.min(100, s.actualPct * 100)}%`, background: sportColor(s.sport) }"
            />
          </div>
        </div>
      </div>
    </div>

    <!-- Insight -->
    <p
v-if="insight" class="mt-4 text-[11px] font-mono leading-relaxed"
      :class="insight.tone === 'warn' ? 'text-warn' : insight.tone === 'positive' ? 'text-positive' : 'text-mute-2'">
      <span class="font-bold uppercase tracking-mono text-[11px] mr-1.5">
        {{ insight.tone === 'warn' ? 'Gap' : insight.tone === 'positive' ? 'On target' : 'Note' }} ·
      </span>
      {{ insight.text }}
    </p>
  </div>
</template>

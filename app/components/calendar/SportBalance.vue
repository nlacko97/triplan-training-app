<script setup lang="ts">
/**
 * Balance of the month's training time. For someone training for a triathlon
 * it shows swim / bike / run against a typical split and flags a neglected
 * discipline. For everyone else it is a plain "sport balance": the share of
 * time per sport, no targets.
 */
import type { ApiActivity } from '~~/shared/types/activity'
import { formatDuration } from '~/composables/useFormat'
import { sportLabel } from '~/utils/sport'

const props = defineProps<{
  activities: ApiActivity[]
  monthAnchor: string
  /** Triathlon mode: swim/bike/run against a target split. Otherwise every sport, no targets. */
  triathlon: boolean
}>()

// "Balanced triathlete" target weights based on Olympic / 70.3 distance norms
const IDEAL: Record<string, number> = { swim: 0.2, bike: 0.5, run: 0.3 }
const TRI = ['swim', 'bike', 'run'] as const

const monthData = computed(() => {
  const [y, m] = props.monthAnchor.split('-').map(Number)
  const sports: Record<string, number> = {}
  let totalSec = 0
  for (const a of props.activities) {
    const [ay, am] = a.date.split('-').map(Number)
    if (ay !== y || am !== m) continue
    const sec = a.durationSec ?? 0
    if (props.triathlon && !(TRI as readonly string[]).includes(a.sport)) continue
    sports[a.sport] = (sports[a.sport] ?? 0) + sec
    totalSec += sec
  }
  return { sports, totalSec }
})

type Row = { sport: string; seconds: number; actualPct: number; idealPct: number | null; gap: 'low' | 'high' | 'ok' | null }

const rows = computed<Row[]>(() => {
  const { sports, totalSec } = monthData.value
  if (totalSec < 60) return []
  const keys = props.triathlon ? [...TRI] : Object.keys(sports).sort((a, b) => sports[b]! - sports[a]!)
  return keys
    .filter((k) => props.triathlon || (sports[k] ?? 0) > 0)
    .map((k) => {
      const actualPct = (sports[k] ?? 0) / totalSec
      const idealPct = props.triathlon ? IDEAL[k]! : null
      const delta = idealPct == null ? 0 : actualPct - idealPct
      return {
        sport: k,
        seconds: sports[k] ?? 0,
        actualPct,
        idealPct,
        gap: idealPct == null ? null : delta < -0.05 ? ('low' as const) : delta > 0.1 ? ('high' as const) : ('ok' as const),
      }
    })
})
const totalSec = computed(() => monthData.value.totalSec)

// Donut ring slices
const RADIUS = 38
const CIRCUM = 2 * Math.PI * RADIUS
const slices = computed(() => {
  let offset = 0
  return rows.value.map((s) => {
    const len = s.actualPct * CIRCUM
    const slice = { ...s, len, offset, color: sportColor(s.sport) }
    offset += len + 1
    return slice
  })
})

const insight = computed(() => {
  if (!rows.value.length) return null
  if (props.triathlon) {
    const low = rows.value.find((s) => s.gap === 'low')
    if (low) return { tone: 'warn' as const, text: `${sportLabel(low.sport)} is under-trained: only ${Math.round(low.actualPct * 100)}% of total time.` }
    const high = rows.value.find((s) => s.gap === 'high')
    if (high) return { tone: 'mute' as const, text: `Heavy ${sportLabel(high.sport).toLowerCase()} bias this month: ${Math.round(high.actualPct * 100)}% of total time.` }
    return { tone: 'positive' as const, text: 'Balanced triathlon distribution this month.' }
  }
  const top = rows.value[0]!
  if (rows.value.length === 1) return { tone: 'mute' as const, text: `All of this month's time is ${sportLabel(top.sport).toLowerCase()}.` }
  return { tone: 'mute' as const, text: `${sportLabel(top.sport)} leads with ${Math.round(top.actualPct * 100)}% of the time, across ${rows.value.length} sports.` }
})
</script>

<template>
  <div v-if="rows.length" class="bg-card rounded-card border border-line p-5">
    <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-3">{{ triathlon ? 'Triathlon balance' : 'Sport balance' }}</div>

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
          <span class="font-display font-extrabold text-[14px] leading-none">{{ formatDuration(totalSec) }}</span>
          <span class="text-[11px] font-mono uppercase tracking-mono text-mute mt-1">{{ triathlon ? 'SBR total' : 'total' }}</span>
        </div>
      </div>

      <!-- Rows -->
      <div class="flex-1 space-y-2.5 min-w-0">
        <div v-for="s in rows" :key="s.sport">
          <div class="flex items-center gap-2 mb-1">
            <svg viewBox="0 0 24 24" class="w-3.5 h-3.5" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" :style="{ stroke: sportColor(s.sport) }">
              <path :d="sportIcon(s.sport)" />
            </svg>
            <span class="text-[11px] font-mono" :style="{ color: sportColor(s.sport) }">{{ sportLabel(s.sport) }}</span>
            <span class="ml-auto text-[11px] font-mono font-bold text-ink-2 tabular-nums">{{ Math.round(s.actualPct * 100) }}%</span>
            <span v-if="s.idealPct != null" class="text-[11px] font-mono text-mute-2 ml-1">/ {{ Math.round(s.idealPct * 100) }}%</span>
          </div>
          <div class="h-1.5 rounded-full bg-bg overflow-hidden relative">
            <!-- Ideal marker -->
            <div
              v-if="s.idealPct != null"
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

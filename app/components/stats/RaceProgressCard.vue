<script setup lang="ts">
/**
 * Per-race progress card. Shows days/weeks out, current vs projected CTL on
 * race day, trend direction, and a small CTL spark with projection segment
 * dashed so the user can see "fitness if you keep your current rhythm".
 */

type Point = {
  date: string
  ctl: number
  atl: number
  tsb: number
  isProjection: boolean
}
type Progress = {
  raceId: number
  raceName: string
  raceDate: string
  priority: 'A' | 'B' | 'C'
  daysOut: number
  weeksOut: number
  currentCtl: number | null
  projectedCtl: number | null
  peakCtlSoFar: number | null
  fitnessTrend: 'rising' | 'flat' | 'declining' | 'unknown'
  trajectory: Point[]
  projectionBasis?: 'plan' | 'rhythm' | 'mixed' | null
  projectionLabel?: string | null
}

const props = defineProps<{ progress: Progress }>()

const isPast = computed(() => props.progress.daysOut < 0)

const trendStyle = computed(() => {
  switch (props.progress.fitnessTrend) {
    case 'rising':
      return { label: '↑ Rising', tone: 'bg-positive-soft text-positive' }
    case 'declining':
      return { label: '↓ Declining', tone: 'bg-warn-soft text-warn' }
    case 'flat':
      return { label: '→ Steady', tone: 'bg-line text-mute' }
    default:
      return { label: '— Unknown', tone: 'bg-bg text-mute-2 border border-line' }
  }
})

const priorityTone = computed(() => {
  if (props.progress.priority === 'A') return 'bg-accent text-bg'
  if (props.progress.priority === 'B') return 'bg-ink text-bg'
  return 'bg-line text-ink'
})

const W = 320
const H = 80

const path = computed(() => {
  const pts = props.progress.trajectory
  if (pts.length < 2) return { real: '', projection: '', area: '' }
  const ctls = pts.map((p) => p.ctl)
  const min = Math.min(...ctls)
  const max = Math.max(...ctls)
  const range = Math.max(1, max - min)
  const yOf = (v: number) => H - 6 - ((v - min) / range) * (H - 14)
  const xOf = (i: number) => (i / (pts.length - 1)) * W

  let real = ''
  let projection = ''
  let lastRealIdx = -1
  pts.forEach((p, i) => {
    if (!p.isProjection) lastRealIdx = i
  })
  pts.forEach((p, i) => {
    const cmd = i === 0 ? 'M' : 'L'
    const segment = `${cmd}${xOf(i).toFixed(1)},${yOf(p.ctl).toFixed(1)} `
    if (p.isProjection) {
      if (i === lastRealIdx + 1 && lastRealIdx >= 0) {
        projection += `M${xOf(lastRealIdx).toFixed(1)},${yOf(pts[lastRealIdx]!.ctl).toFixed(1)} `
      }
      projection += `L${xOf(i).toFixed(1)},${yOf(p.ctl).toFixed(1)} `
    } else {
      real += segment
    }
  })
  const area =
    real +
    `L${xOf(lastRealIdx).toFixed(1)},${H - 1} L${xOf(0).toFixed(1)},${H - 1} Z`
  return { real: real.trim(), projection: projection.trim(), area: area.trim() }
})

function formatRaceDate(iso: string) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

const fitnessDelta = computed(() => {
  if (props.progress.currentCtl === null || props.progress.projectedCtl === null) return null
  const delta = props.progress.projectedCtl - props.progress.currentCtl
  return Math.round(delta * 10) / 10
})
</script>

<template>
  <div class="card-tight p-5 relative overflow-hidden">
    <div class="absolute top-0 left-0 right-0 h-1" :class="priorityTone" />
    <div class="flex items-start justify-between gap-3 mb-3">
      <div class="min-w-0">
        <div class="flex items-center gap-2 mb-1">
          <span
            class="w-6 h-6 rounded-full text-[11px] font-mono font-bold flex items-center justify-center"
            :class="priorityTone"
          >
            {{ progress.priority }}
          </span>
          <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2">
            {{ formatRaceDate(progress.raceDate) }}
          </span>
        </div>
        <h3 class="font-display font-extrabold text-[20px] leading-tight tracking-tight">
          {{ progress.raceName }}
        </h3>
      </div>
      <div class="text-right shrink-0">
        <div v-if="!isPast" class="font-display font-extrabold text-[28px] leading-none tracking-tight">
          {{ progress.daysOut }}
        </div>
        <div v-else class="font-display font-extrabold text-[22px] leading-none tracking-tight text-mute">
          Done
        </div>
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute mt-1">
          {{ isPast ? '' : `Days · ${progress.weeksOut}w` }}
        </div>
      </div>
    </div>

    <div class="grid grid-cols-3 gap-2 mb-3">
      <div class="bg-bg rounded-card-tight p-2.5">
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute mb-1"><MetricTerm k="ctl">Fitness</MetricTerm> now</div>
        <div class="font-display font-extrabold text-[18px] leading-none">
          {{ progress.currentCtl !== null ? progress.currentCtl.toFixed(1) : '—' }}
        </div>
      </div>
      <div class="bg-bg rounded-card-tight p-2.5">
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute mb-1">Race-day</div>
        <div class="font-display font-extrabold text-[18px] leading-none">
          {{ progress.projectedCtl !== null ? progress.projectedCtl.toFixed(1) : '—' }}
          <span
            v-if="fitnessDelta !== null"
            class="text-[11px] font-mono ml-1"
            :class="fitnessDelta > 0 ? 'text-positive' : fitnessDelta < 0 ? 'text-warn' : 'text-mute'"
          >
            {{ fitnessDelta > 0 ? '+' : '' }}{{ fitnessDelta }}
          </span>
        </div>
      </div>
      <div class="bg-bg rounded-card-tight p-2.5">
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute mb-1">Peak so far</div>
        <div class="font-display font-extrabold text-[18px] leading-none">
          {{ progress.peakCtlSoFar?.toFixed(1) ?? '—' }}
        </div>
      </div>
    </div>

    <div class="flex items-center justify-between mb-2">
      <span class="text-[11px] font-mono uppercase tracking-mono text-mute">Fitness trajectory</span>
      <span
        class="text-[11px] font-mono uppercase tracking-mono px-2 py-0.5 rounded-full"
        :class="trendStyle.tone"
      >
        {{ trendStyle.label }}
      </span>
    </div>

    <svg :viewBox="`0 0 ${W} ${H}`" class="w-full h-[80px]">
      <defs>
        <linearGradient id="ctl-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="var(--accent)" stop-opacity="0.35" />
          <stop offset="100%" stop-color="var(--accent)" stop-opacity="0" />
        </linearGradient>
      </defs>
      <path v-if="path.area" :d="path.area" fill="url(#ctl-fill)" />
      <path
        v-if="path.real"
        :d="path.real"
        fill="none"
        stroke="var(--accent)"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
      <path
        v-if="path.projection"
        :d="path.projection"
        fill="none"
        stroke="var(--accent)"
        stroke-width="2"
        stroke-linecap="round"
        stroke-dasharray="3 4"
        opacity="0.5"
      />
    </svg>
    <p v-if="!isPast" class="text-[11px] font-mono text-mute-2 mt-2">
      Dashed = projected · {{ (progress.projectionLabel ?? 'If you keep your current rhythm').toLowerCase() }}.
    </p>
  </div>
</template>

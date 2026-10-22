<script setup lang="ts">
import {
  sessionLogKey,
  PHASE_LABELS,
  type ApiPlanRace,
  type ApiPlanSession,
  type ApiPlanWeek,
  type ApiSessionLogEntry,
  type PlanPhase,
} from '~~/shared/schemas/plan'

/**
 * Plan-wide load chart. Bars stack two layers per week:
 *   - planned hours (translucent, full height)
 *   - completed hours (solid, masked to the same width as planned)
 * A line connects planned hours so the periodisation arc is visible at a glance.
 * The phase row beneath uses block colors that align with BlockJourney.
 *
 * Clicking a week selects it. Hovering shows a small inline tooltip card.
 */
const props = defineProps<{
  weeks: ApiPlanWeek[]
  sessions: ApiPlanSession[]
  logs: Record<string, ApiSessionLogEntry>
  races: ApiPlanRace[]
  selectedWeekNumber: number
  currentWeekNumber: number
}>()

const emit = defineEmits<{ select: [weekNumber: number] }>()

const PHASE_COLOR: Record<PlanPhase, string> = {
  base: 'var(--line)',
  build: '#FFB7B0',
  peak: 'var(--accent)',
  taper: 'var(--accent-soft)',
  race: 'var(--ink)',
  recovery: '#C8E0CF',
}

type WeekStat = {
  weekNumber: number
  phase: PlanPhase
  focus: string | null
  targetHours: number
  plannedHours: number
  completedHours: number
  isCurrent: boolean
  isSelected: boolean
  weekStartDate: string
  hasRace: boolean
  racePriority: 'A' | 'B' | 'C' | null
}

const stats = computed<WeekStat[]>(() => {
  // Build a week-indexed session map
  const sessionsByWeek = new Map<number, ApiPlanSession[]>()
  for (const s of props.sessions) {
    if (s.type === 'rest') continue
    const list = sessionsByWeek.get(s.weekNumber) ?? []
    list.push(s)
    sessionsByWeek.set(s.weekNumber, list)
  }

  // Race weeks → priorities
  const raceByWeek = new Map<number, 'A' | 'B' | 'C'>()
  if (props.weeks.length > 0) {
    const start = new Date(`${props.weeks[0]!.weekStartDate}T00:00:00Z`).getTime()
    for (const r of props.races) {
      const off = Math.floor((new Date(`${r.raceDate}T00:00:00Z`).getTime() - start) / 86_400_000)
      if (off < 0) continue
      raceByWeek.set(Math.floor(off / 7) + 1, r.priority)
    }
  }

  return props.weeks.map((w): WeekStat => {
    const sessions = sessionsByWeek.get(w.weekNumber) ?? []
    const plannedMin = sessions.reduce((s, x) => s + (x.durationMin ?? 0), 0)
    const completedMin = sessions.reduce((sum, s) => {
      const log = props.logs[sessionLogKey(s.sessionKey, s.weekNumber)]
      if (log?.status !== 'completed') return sum
      return sum + (log.actualDurationMin ?? s.durationMin ?? 0)
    }, 0)
    return {
      weekNumber: w.weekNumber,
      phase: w.phase,
      focus: w.focus,
      targetHours: w.targetMinutes ? Math.round((w.targetMinutes / 60) * 10) / 10 : 0,
      plannedHours: Math.round((plannedMin / 60) * 10) / 10,
      completedHours: Math.round((completedMin / 60) * 10) / 10,
      isCurrent: w.weekNumber === props.currentWeekNumber,
      isSelected: w.weekNumber === props.selectedWeekNumber,
      weekStartDate: w.weekStartDate,
      hasRace: raceByWeek.has(w.weekNumber),
      racePriority: raceByWeek.get(w.weekNumber) ?? null,
    }
  })
})

const maxHours = computed(() => {
  let m = 0
  for (const s of stats.value) m = Math.max(m, s.targetHours, s.plannedHours, s.completedHours)
  return Math.max(1, Math.ceil(m * 1.1))
})

// Smoothed plan line for a softer aesthetic (Catmull-Rom-ish approximation).
const SVG_H = 140
const SVG_VBW = 1000

const smoothedPath = computed(() => {
  const pts: { x: number; y: number }[] = []
  const n = stats.value.length
  if (n === 0) return ''
  const step = SVG_VBW / Math.max(1, n)
  for (let i = 0; i < n; i++) {
    const x = step * i + step / 2
    const y = SVG_H - (stats.value[i]!.plannedHours / maxHours.value) * (SVG_H - 16) - 4
    pts.push({ x, y })
  }
  if (pts.length < 2) return ''
  let d = `M${pts[0]!.x.toFixed(1)},${pts[0]!.y.toFixed(1)}`
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i]!
    const p1 = pts[i + 1]!
    const cx = (p0.x + p1.x) / 2
    d += ` Q${p0.x.toFixed(1)},${p0.y.toFixed(1)} ${cx.toFixed(1)},${((p0.y + p1.y) / 2).toFixed(1)}`
  }
  const last = pts[pts.length - 1]!
  d += ` T${last.x.toFixed(1)},${last.y.toFixed(1)}`
  return d
})

const hoverWeek = ref<number | null>(null)
const hoverStat = computed(() => stats.value.find((s) => s.weekNumber === hoverWeek.value) ?? null)
const hoverIdx = computed(() => stats.value.findIndex((s) => s.weekNumber === hoverWeek.value))

// Tooltip position
const tooltipLeftPct = computed(() => {
  if (hoverIdx.value === -1) return 0
  return ((hoverIdx.value + 0.5) / stats.value.length) * 100
})

const totalPlanned = computed(() => stats.value.reduce((s, x) => s + x.plannedHours, 0))
const totalCompleted = computed(() => stats.value.reduce((s, x) => s + x.completedHours, 0))
const adherence = computed(() => {
  const planned = stats.value
    .filter((s) => s.weekNumber <= props.currentWeekNumber)
    .reduce((sum, s) => sum + s.plannedHours, 0)
  const done = stats.value
    .filter((s) => s.weekNumber <= props.currentWeekNumber)
    .reduce((sum, s) => sum + s.completedHours, 0)
  if (planned === 0) return null
  return Math.round((done / planned) * 100)
})

function formatRange(weekStartIso: string) {
  const start = new Date(`${weekStartIso}T00:00:00Z`)
  const end = new Date(start)
  end.setUTCDate(end.getUTCDate() + 6)
  const fmt = (d: Date) => d.toLocaleDateString('en-US', { day: '2-digit', month: 'short' })
  return `${fmt(start)} → ${fmt(end)}`
}
</script>

<template>
  <div class="bg-card border border-line rounded-card-tight p-4 md:p-5">
    <div class="flex items-end justify-between gap-3 mb-3 flex-wrap">
      <div class="min-w-0">
        <UiMonoLabel class="mb-1">Load arc</UiMonoLabel>
        <div class="font-display font-extrabold text-[18px] leading-tight tracking-tight">
          {{ stats.length }}-week build
          <span class="text-mute font-mono text-[13px] font-medium ml-1.5 tabular-nums">
            · {{ totalCompleted.toFixed(0) }}h done / {{ totalPlanned.toFixed(0) }}h planned
          </span>
        </div>
      </div>
      <div class="flex items-center gap-3 text-[11px] font-mono uppercase tracking-mono text-mute-2">
        <span v-if="adherence !== null" class="flex items-center gap-1.5">
          <span class="w-1.5 h-1.5 rounded-full bg-positive" />
          {{ adherence }}% to date
        </span>
        <span class="flex items-center gap-1.5">
          <span class="w-2 h-1 bg-line rounded-sm" />
          planned
        </span>
        <span class="flex items-center gap-1.5">
          <span class="w-2 h-2 bg-positive rounded-sm" />
          done
        </span>
      </div>
    </div>

    <!-- Chart -->
    <div class="relative">
      <!-- y-axis ticks -->
      <div class="absolute right-full top-0 bottom-7 flex flex-col justify-between items-end pr-2 text-[11px] font-mono text-mute-2 pointer-events-none w-10 tabular-nums">
        <span>{{ maxHours }}h</span>
        <span>{{ Math.round(maxHours / 2) }}h</span>
        <span>0</span>
      </div>

      <div class="relative">
        <!-- Bars (planned translucent + completed solid) -->
        <div
          class="grid items-end gap-[2px]"
          :style="{
            gridTemplateColumns: `repeat(${stats.length}, minmax(0, 1fr))`,
            height: `${SVG_H}px`,
          }"
        >
          <button
            v-for="s in stats"
            :key="s.weekNumber"
            type="button"
            class="relative h-full flex flex-col justify-end group focus:outline-none"
            @mouseenter="hoverWeek = s.weekNumber"
            @mouseleave="hoverWeek = null"
            @click="emit('select', s.weekNumber)"
          >
            <!-- Phase wash (very subtle) -->
            <div
              class="absolute inset-x-0 bottom-0 top-0 opacity-30"
              :style="{ background: PHASE_COLOR[s.phase] }"
            />

            <!-- Planned bar (background) -->
            <div
              class="relative w-full mx-auto rounded-t-sm"
              :style="{
                height: `${Math.max(2, (s.plannedHours / maxHours) * 100)}%`,
                background: 'var(--line)',
              }"
            />
            <!-- Completed bar (overlays from same base) -->
            <div
              v-if="s.completedHours > 0"
              class="absolute left-0 right-0 mx-auto rounded-t-sm"
              :style="{
                bottom: 0,
                height: `${Math.max(0, (s.completedHours / maxHours) * 100)}%`,
                background: 'var(--positive)',
                width: '100%',
              }"
            />

            <!-- Current week marker -->
            <div
              v-if="s.isCurrent"
              class="absolute inset-x-0 -bottom-1 h-0.5 bg-accent"
            />
            <!-- Selected ring -->
            <div
              v-if="s.isSelected"
              class="absolute inset-0 ring-2 ring-ink rounded-sm pointer-events-none"
            />

            <!-- Race marker -->
            <span
              v-if="s.hasRace"
              class="absolute top-0.5 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full"
              :class="s.racePriority === 'A' ? 'bg-accent ring-2 ring-card' : s.racePriority === 'B' ? 'bg-ink ring-2 ring-card' : 'bg-mute ring-2 ring-card'"
            />
          </button>
        </div>

        <!-- Smoothed planned line overlay -->
        <svg
          class="absolute inset-0 pointer-events-none"
          :viewBox="`0 0 ${SVG_VBW} ${SVG_H}`"
          preserveAspectRatio="none"
          :style="{ height: `${SVG_H}px`, width: '100%' }"
        >
          <path
            :d="smoothedPath"
            fill="none"
            stroke="var(--ink)"
            stroke-opacity="0.35"
            stroke-width="1.5"
            stroke-dasharray="3 4"
            vector-effect="non-scaling-stroke"
          />
        </svg>

        <!-- Hover tooltip -->
        <div
          v-if="hoverStat"
          class="absolute -top-2 -translate-x-1/2 -translate-y-full bg-ink text-bg rounded-card-tight px-3 py-2 shadow-lg pointer-events-none z-10 min-w-[140px]"
          :style="{ left: `${tooltipLeftPct}%` }"
        >
          <div class="flex items-center gap-2 mb-1">
            <span class="font-display font-extrabold text-[14px] leading-none">
              Wk {{ hoverStat.weekNumber }}
            </span>
            <span class="text-[11px] font-mono uppercase tracking-mono text-bg/60 px-1.5 py-0.5 rounded-full bg-bg/15">
              {{ PHASE_LABELS[hoverStat.phase] }}
            </span>
          </div>
          <div class="text-[11px] font-mono uppercase tracking-mono text-bg/50 mb-1.5">
            {{ formatRange(hoverStat.weekStartDate) }}
          </div>
          <div class="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11px] font-mono">
            <span class="text-bg/60">Planned</span>
            <span class="font-semibold tabular-nums text-right">{{ hoverStat.plannedHours }}h</span>
            <span class="text-bg/60">Done</span>
            <span class="font-semibold tabular-nums text-right text-[#7DDB9C]">{{ hoverStat.completedHours }}h</span>
            <template v-if="hoverStat.targetHours > 0">
              <span class="text-bg/60">Target</span>
              <span class="font-semibold tabular-nums text-right">{{ hoverStat.targetHours }}h</span>
            </template>
          </div>
          <div v-if="hoverStat.focus" class="mt-1.5 text-[11px] text-bg/80 italic leading-tight border-t border-bg/15 pt-1.5">
            {{ hoverStat.focus }}
          </div>
        </div>
      </div>

      <!-- Week index row -->
      <div
        class="grid gap-[2px] mt-1.5"
        :style="{ gridTemplateColumns: `repeat(${stats.length}, minmax(0, 1fr))` }"
      >
        <span
          v-for="s in stats"
          :key="s.weekNumber"
          class="text-[11px] font-mono tabular-nums text-center leading-none"
          :class="s.isSelected ? 'text-ink font-bold' : s.isCurrent ? 'text-accent font-bold' : 'text-mute-2'"
        >
          {{ s.weekNumber }}
        </span>
      </div>
    </div>
  </div>
</template>

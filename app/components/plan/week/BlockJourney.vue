<script setup lang="ts">
import type { ApiPlanWeek, ApiPlanRace, PlanPhase } from '~~/shared/schemas/plan'
import { PHASE_LABELS } from '~~/shared/schemas/plan'

/**
 * The "where am I in the block?" strip. Renders every week as a slim column
 * shaded by phase, with race weeks marked, deload weeks recessed, and the
 * selected week framed. Clicking a week selects it. Designed to fit a 4-week
 * Olympic build all the way up to a 32-week Ironman block on a single row.
 */
const props = defineProps<{
  weeks: ApiPlanWeek[]
  races: ApiPlanRace[]
  selectedWeekNumber: number
  currentWeekNumber: number
  finished?: boolean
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
const PHASE_TEXT: Record<PlanPhase, string> = {
  base: 'text-ink',
  build: 'text-ink',
  peak: 'text-bg',
  taper: 'text-ink',
  race: 'text-bg',
  recovery: 'text-ink',
}

const raceWeeks = computed(() => {
  if (!props.weeks.length) return new Set<number>()
  const first = props.weeks[0]
  if (!first) return new Set<number>()
  // We derive the race week from raceDate using the same offset logic the
  // server uses — keeps this independent of any meta payload.
  const start = new Date(`${first.weekStartDate}T00:00:00Z`).getTime()
  const out = new Set<number>()
  for (const r of props.races) {
    const offsetDays = Math.floor(
      (new Date(`${r.raceDate}T00:00:00Z`).getTime() - start) / 86_400_000,
    )
    if (offsetDays < 0) continue
    out.add(Math.floor(offsetDays / 7) + 1)
  }
  return out
})

const racePriorityByWeek = computed(() => {
  if (!props.weeks.length) return new Map<number, 'A' | 'B' | 'C'>()
  const first = props.weeks[0]!
  const start = new Date(`${first.weekStartDate}T00:00:00Z`).getTime()
  const out = new Map<number, 'A' | 'B' | 'C'>()
  for (const r of props.races) {
    const offsetDays = Math.floor(
      (new Date(`${r.raceDate}T00:00:00Z`).getTime() - start) / 86_400_000,
    )
    if (offsetDays < 0) continue
    out.set(Math.floor(offsetDays / 7) + 1, r.priority)
  }
  return out
})

const phaseSummary = computed(() => {
  const tally = new Map<PlanPhase, number>()
  for (const w of props.weeks) tally.set(w.phase, (tally.get(w.phase) ?? 0) + 1)
  return [...tally.entries()].map(([phase, count]) => ({ phase, count }))
})

const nextRace = computed(() => {
  const today = localTodayIso()
  return (
    props.races
      .filter((r) => r.raceDate >= today)
      .sort((a, b) => a.raceDate.localeCompare(b.raceDate))[0] ?? null
  )
})

const weeksToA = computed(() => {
  const aRace = props.races.find((r) => r.priority === 'A')
  if (!aRace) return null
  const aWeek = props.weeks.findIndex((w) => {
    const start = new Date(`${w.weekStartDate}T00:00:00Z`).getTime()
    const end = start + 7 * 86_400_000
    const r = new Date(`${aRace.raceDate}T00:00:00Z`).getTime()
    return r >= start && r < end
  })
  if (aWeek === -1) return null
  return aWeek + 1 - props.currentWeekNumber
})
</script>

<template>
  <div class="bg-card border border-line rounded-card-tight p-4 md:p-5">
    <div class="flex items-end justify-between gap-3 mb-3 flex-wrap">
      <div class="min-w-0">
        <UiMonoLabel class="mb-1">Block journey</UiMonoLabel>
        <div class="font-display font-extrabold text-[18px] leading-tight tracking-tight">
          <template v-if="finished">All {{ weeks.length }} weeks done</template>
          <template v-else>Week {{ currentWeekNumber }} of {{ weeks.length }}</template>
          <span
            v-if="!finished && weeksToA !== null && weeksToA > 0"
            class="text-mute font-mono text-[13px] font-medium ml-2"
          >
            · {{ weeksToA }} {{ weeksToA === 1 ? 'wk' : 'wks' }} to {{ nextRace?.name ? 'A race' : 'taper' }}
          </span>
        </div>
      </div>
      <div class="flex flex-wrap items-center gap-2 text-[11px] font-mono uppercase tracking-mono text-mute-2">
        <span
          v-for="entry in phaseSummary"
          :key="entry.phase"
          class="flex items-center gap-1.5"
        >
          <span
            class="w-2.5 h-2.5 rounded-sm"
            :style="{ background: PHASE_COLOR[entry.phase] }"
          />
          <span>{{ PHASE_LABELS[entry.phase] }} · {{ entry.count }}</span>
        </span>
      </div>
    </div>

    <div class="grid gap-[2px] items-end" :style="{ gridTemplateColumns: `repeat(${weeks.length}, minmax(0, 1fr))` }">
      <button
        v-for="w in weeks"
        :key="w.weekNumber"
        type="button"
        class="relative rounded-[3px] focus:outline-none transition group"
        :class="[
          w.weekNumber === selectedWeekNumber
            ? 'ring-2 ring-offset-1 ring-ink ring-offset-card'
            : '',
        ]"
        :style="{
          background: PHASE_COLOR[w.phase],
          height: w.phase === 'recovery' || w.phase === 'taper' ? '22px' : w.phase === 'peak' ? '56px' : w.phase === 'build' ? '44px' : w.phase === 'race' ? '60px' : '34px',
        }"
        :title="`Week ${w.weekNumber} · ${PHASE_LABELS[w.phase]}${w.focus ? ` · ${w.focus}` : ''}`"
        @click="emit('select', w.weekNumber)"
      >
        <span
          v-if="raceWeeks.has(w.weekNumber)"
          class="absolute -top-1 left-1/2 -translate-x-1/2 w-2 h-2 rounded-full"
          :class="racePriorityByWeek.get(w.weekNumber) === 'A' ? 'bg-accent ring-2 ring-card' : racePriorityByWeek.get(w.weekNumber) === 'B' ? 'bg-ink ring-2 ring-card' : 'bg-mute ring-2 ring-card'"
        />
        <span
          v-if="!finished && w.weekNumber === currentWeekNumber"
          class="absolute inset-x-0 -bottom-2 h-0.5 bg-accent"
        />
        <span
          v-if="weeks.length <= 24"
          class="absolute inset-0 flex items-center justify-center text-[11px] font-mono font-bold opacity-0 group-hover:opacity-100 transition-opacity"
          :class="PHASE_TEXT[w.phase]"
        >
          {{ w.weekNumber }}
        </span>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * The whole plan as one strip of week bars (height = planned hours, colour =
 * phase, solid part = hours done). Replaces the block journey, the load arc
 * and the week switcher: hover or focus a bar to read it, tap to open that
 * week, ‹ › to step. Race weeks carry a flag.
 */
import {
  PHASE_LABELS,
  type ApiPlanRace,
  type ApiPlanSession,
  type ApiPlanWeek,
  type ApiSessionLogEntry,
  type PlanPhase,
  sessionLogKey,
} from '~~/shared/schemas/plan'
import { addDaysIso } from '~~/shared/planRules'

const props = defineProps<{
  weeks: ApiPlanWeek[]
  sessions: ApiPlanSession[]
  logs: Record<string, ApiSessionLogEntry>
  races: ApiPlanRace[]
  selectedWeekNumber: number
  currentWeekNumber: number
  finished: boolean
}>()
const emit = defineEmits<{ select: [weekNumber: number] }>()

const PHASE_COLOR: Record<PlanPhase, string> = {
  base: 'var(--mute-2)',
  build: 'color-mix(in srgb, var(--accent) 55%, var(--surface))',
  peak: 'var(--accent)',
  taper: 'color-mix(in srgb, var(--positive) 55%, var(--surface))',
  race: 'var(--ink)',
  recovery: 'color-mix(in srgb, var(--positive) 35%, var(--surface))',
}

const today = localTodayIso()
const bars = computed(() => {
  const planned = new Map<number, number>()
  const done = new Map<number, number>()
  for (const s of props.sessions) {
    if (s.type === 'rest') continue
    planned.set(s.weekNumber, (planned.get(s.weekNumber) ?? 0) + (s.durationMin ?? 0))
    const log = props.logs[sessionLogKey(s.sessionKey, s.weekNumber)]
    if (log?.status === 'completed') done.set(s.weekNumber, (done.get(s.weekNumber) ?? 0) + (log.actualDurationMin ?? s.durationMin ?? 0))
  }
  const list = props.weeks.map((w) => {
    const end = addDaysIso(w.weekStartDate, 6)
    const plannedMin = planned.get(w.weekNumber) || w.targetMinutes || 0
    const race = props.races.find((r) => r.raceDate >= w.weekStartDate && r.raceDate <= end) ?? null
    return { w, end, plannedMin, doneMin: done.get(w.weekNumber) ?? 0, race, past: end < today }
  })
  const max = Math.max(60, ...list.map((b) => Math.max(b.plannedMin, b.doneMin)))
  return list.map((b) => ({
    ...b,
    h: Math.max(10, (b.plannedMin / max) * 100),
    doneH: Math.min(100, (b.doneMin / Math.max(1, b.plannedMin)) * 100),
    color: b.race && (b.race.priority === 'A' || b.race.priority === 'B') ? PHASE_COLOR.race : PHASE_COLOR[b.w.phase],
  }))
})

/** Month ticks under the first week that starts in each month. */
const months = computed(() => {
  const out: Array<{ i: number; label: string }> = []
  let last = ''
  bars.value.forEach((b, i) => {
    const d = new Date(`${b.w.weekStartDate}T00:00:00Z`)
    const key = `${d.getUTCFullYear()}-${d.getUTCMonth()}`
    if (key !== last) {
      // A month that starts right after the previous label would overprint it.
      const prev = out[out.length - 1]
      if (prev && i - prev.i < 3) out.pop()
      out.push({ i, label: d.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }) })
      last = key
    }
  })
  return out
})

const hover = ref<number | null>(null)
const shown = computed(() => bars.value.find((b) => b.w.weekNumber === (hover.value ?? props.selectedWeekNumber)) ?? null)
const nextRace = computed(() =>
  [...props.races].filter((r) => r.raceDate >= today).sort((a, b) => a.raceDate.localeCompare(b.raceDate))[0] ?? null,
)
const daysToRace = computed(() =>
  nextRace.value ? Math.round((new Date(`${nextRace.value.raceDate}T00:00:00Z`).getTime() - new Date(`${today}T00:00:00Z`).getTime()) / 86_400_000) : null,
)
const range = (a: string, b: string) => {
  const f = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
  return `${f(a)} – ${f(b)}`
}
const first = computed(() => props.weeks[0]?.weekNumber ?? 1)
const last = computed(() => props.weeks[props.weeks.length - 1]?.weekNumber ?? 1)
</script>

<template>
  <section class="card-raised p-4 md:p-5 min-w-0" aria-labelledby="season-h">
    <div class="flex items-center justify-between gap-3 mb-3">
      <div class="min-w-0">
        <h2 id="season-h" class="text-[11px] font-mono uppercase tracking-mono text-mute">Season</h2>
        <p v-if="shown" class="text-[13px] text-ink-2 mt-0.5 tnum" aria-live="polite">
          <span class="font-semibold text-ink">Week {{ shown.w.weekNumber }}</span>
          · {{ PHASE_LABELS[shown.w.phase] }} · {{ range(shown.w.weekStartDate, shown.end) }} ·
          <template v-if="shown.past || shown.doneMin">{{ fmtMinutes(shown.doneMin) }} of </template>{{ fmtMinutes(shown.plannedMin) }}
          <template v-if="shown.race"> · {{ shown.race.name }}</template>
        </p>
      </div>
      <div class="flex items-center gap-1 shrink-0">
        <span v-if="nextRace && daysToRace != null" class="hidden sm:inline text-[11px] font-mono uppercase tracking-mono text-mute-2 mr-2 tnum">
          {{ daysToRace }}d to {{ nextRace.name }}
        </span>
        <button
          type="button"
          class="w-8 h-8 rounded-full border border-line text-mute hover:text-ink hover:border-ink transition disabled:opacity-40 focus-coral"
          :disabled="selectedWeekNumber <= first"
          aria-label="Previous week"
          @click="emit('select', selectedWeekNumber - 1)"
        >
          ‹
        </button>
        <button
          type="button"
          class="w-8 h-8 rounded-full border border-line text-mute hover:text-ink hover:border-ink transition disabled:opacity-40 focus-coral"
          :disabled="selectedWeekNumber >= last"
          aria-label="Next week"
          @click="emit('select', selectedWeekNumber + 1)"
        >
          ›
        </button>
      </div>
    </div>

    <div class="relative flex items-end gap-[2px] h-[72px]" @mouseleave="hover = null">
      <button
        v-for="b in bars"
        :key="b.w.weekNumber"
        type="button"
        class="relative flex-1 min-w-0 h-full flex flex-col justify-end group focus-coral rounded-[3px]"
        :aria-label="`Week ${b.w.weekNumber}, ${PHASE_LABELS[b.w.phase]}, ${fmtMinutes(b.plannedMin)} planned${b.race ? `, ${b.race.name}` : ''}`"
        :aria-current="b.w.weekNumber === currentWeekNumber && !finished ? 'date' : undefined"
        :aria-pressed="b.w.weekNumber === selectedWeekNumber"
        @mouseenter="hover = b.w.weekNumber"
        @focus="hover = b.w.weekNumber"
        @blur="hover = null"
        @click="emit('select', b.w.weekNumber)"
      >
        <span v-if="b.race" class="absolute left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full bg-ink" :style="{ bottom: `calc(${b.h}% + 4px)` }" aria-hidden="true" />
        <span
          class="relative w-full rounded-[3px] overflow-hidden transition-opacity"
          :class="hover != null && hover !== b.w.weekNumber ? 'opacity-60' : ''"
          :style="{
            height: `${b.h}%`,
            background: `color-mix(in srgb, ${b.color} ${b.past ? 30 : 45}%, transparent)`,
            boxShadow: b.w.weekNumber === selectedWeekNumber ? '0 0 0 2px var(--ink)' : undefined,
          }"
        >
          <span class="absolute inset-x-0 bottom-0" :style="{ height: `${b.doneH}%`, background: b.color }" />
        </span>
        <span v-if="b.w.weekNumber === currentWeekNumber && !finished" class="absolute -bottom-2.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-accent" aria-hidden="true" />
      </button>
    </div>
    <div class="relative h-4 mt-3" aria-hidden="true">
      <span
        v-for="m in months"
        :key="m.i"
        class="absolute text-[10px] font-mono uppercase text-mute-2"
        :style="{ left: `${(m.i / Math.max(1, bars.length)) * 100}%` }"
      >
        {{ m.label }}
      </span>
    </div>
  </section>
</template>

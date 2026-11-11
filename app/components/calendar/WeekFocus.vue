<script setup lang="ts">
/**
 * Week focus: how each discipline is going in the selected week (Mon–Sun).
 *
 * Per sport: time done vs time planned, the remaining plan as a ghost segment,
 * a tick for last week's time, distance, sessions and the delta vs last week.
 * Follows the day selected in the calendar; the arrows hop a week at a time.
 */
import type { ApiActivity, SportType } from '~~/shared/types/activity'
import { addDaysIso } from '~~/shared/planRules'
import { isoToLocalDate, todayIso, formatDuration, formatDistance } from '~/composables/useFormat'

type PlannedSession = {
  sport: SportType
  durationMin: number | null
  status: 'done' | 'missed' | 'upcoming'
}

const props = defineProps<{
  activities: ApiActivity[]
  selectedDate: string
  /** Planned sessions keyed by ISO date. */
  planned: Record<string, PlannedSession[]>
}>()

const emit = defineEmits<{ (e: 'select', date: string): void }>()

const today = todayIso()
const MAIN: SportType[] = ['swim', 'bike', 'run']
const EXTRA: SportType[] = ['strength', 'ski', 'basketball', 'climbing', 'other']

function mondayOf(iso: string): string {
  const dow = (isoToLocalDate(iso).getDay() + 6) % 7
  return addDaysIso(iso, -dow)
}

const weekStart = computed(() => mondayOf(props.selectedDate))
const weekEnd = computed(() => addDaysIso(weekStart.value, 6))
const isCurrentWeek = computed(() => today >= weekStart.value && today <= weekEnd.value)
const isFutureWeek = computed(() => weekStart.value > today)

const weekLabel = computed(() => {
  const a = isoToLocalDate(weekStart.value)
  const b = isoToLocalDate(weekEnd.value)
  const fmt = (d: Date, withMonth: boolean) =>
    d.toLocaleDateString('en-US', withMonth ? { month: 'short', day: 'numeric' } : { day: 'numeric' })
  return `${fmt(a, true)} – ${fmt(b, a.getMonth() !== b.getMonth())}`
})

type Agg = { sec: number; dist: number; count: number; load: number }
const empty = (): Agg => ({ sec: 0, dist: 0, count: 0, load: 0 })

function aggregate(from: string, to: string) {
  const out: Partial<Record<SportType, Agg>> = {}
  for (const a of props.activities) {
    if (!a.date || a.date < from || a.date > to) continue
    const e = (out[a.sport] ??= empty())
    e.sec += a.durationSec ?? 0
    e.dist += a.distanceM ?? 0
    e.load += a.trainingLoad ?? 0
    e.count++
  }
  return out
}

const inProgress = computed(() => weekStart.value <= today && today <= weekEnd.value)
const thisWeek = computed(() => aggregate(weekStart.value, weekEnd.value))
const lastWeek = computed(() => aggregate(addDaysIso(weekStart.value, -7), addDaysIso(weekStart.value, -1)))

const plannedWeek = computed(() => {
  const out: Partial<Record<SportType, { total: number; done: number; missed: number; upcoming: number; remainingSec: number }>> = {}
  let any = false
  for (let i = 0; i < 7; i++) {
    for (const s of props.planned[addDaysIso(weekStart.value, i)] ?? []) {
      any = true
      const e = (out[s.sport] ??= { total: 0, done: 0, missed: 0, upcoming: 0, remainingSec: 0 })
      e.total++
      e[s.status]++
      if (s.status === 'upcoming') e.remainingSec += (s.durationMin ?? 0) * 60
    }
  }
  return { bySport: out, any }
})

const rows = computed(() => {
  const sports = [
    ...MAIN,
    ...EXTRA.filter((s) => (thisWeek.value[s]?.sec ?? 0) > 0 || (plannedWeek.value.bySport[s]?.total ?? 0) > 0),
  ]
  const built = sports.map((sport) => {
    const cur = thisWeek.value[sport] ?? empty()
    const prev = lastWeek.value[sport] ?? empty()
    const plan = plannedWeek.value.bySport[sport]
    // Remaining plan only counts for the present/future; past-week leftovers are "missed", not "to do".
    const remaining = plan && weekEnd.value >= today ? plan.remainingSec : 0
    return { sport, cur, prev, plan, remaining, target: cur.sec + remaining }
  })
  const scale = Math.max(1, ...built.map((r) => Math.max(r.target, r.prev.sec)))
  return built.map((r) => ({
    ...r,
    donePct: (r.cur.sec / scale) * 100,
    remainPct: (r.remaining / scale) * 100,
    prevPct: (r.prev.sec / scale) * 100,
    // A week that has only just started isn't "−100% vs last week".
    delta: r.prev.sec > 0 && !(inProgress.value && r.cur.sec === 0) ? (r.cur.sec - r.prev.sec) / r.prev.sec : null,
  }))
})

const totals = computed(() => {
  let sec = 0
  let load = 0
  let count = 0
  let prevSec = 0
  for (const s of Object.values(thisWeek.value)) {
    sec += s.sec
    load += s.load
    count += s.count
  }
  for (const s of Object.values(lastWeek.value)) prevSec += s.sec
  return { sec, load, count, prevSec }
})

/** One line of plain-English status per sport. */
function status(r: (typeof rows.value)[number]): { text: string; tone: 'mute' | 'warn' | 'positive' } {
  const p = r.plan
  if (p) {
    if (p.missed > 0) return { text: `${p.missed} missed`, tone: 'warn' }
    if (p.upcoming === 0 && p.done > 0) return { text: 'plan complete', tone: 'positive' }
    if (p.upcoming > 0) return { text: `${p.done}/${p.total} done · ${formatDuration(r.remaining)} to go`, tone: 'mute' }
  }
  if (r.cur.count === 0) return { text: isFutureWeek.value ? 'nothing planned' : 'rest', tone: 'mute' }
  return { text: `${r.cur.count} session${r.cur.count !== 1 ? 's' : ''}`, tone: 'mute' }
}

function deltaLabel(d: number | null): string {
  if (d === null) return ''
  const pct = Math.round(d * 100)
  return `${pct > 0 ? '+' : ''}${pct}%`
}

const totalDelta = computed(() =>
  totals.value.prevSec > 0 && !(inProgress.value && totals.value.sec === 0)
    ? (totals.value.sec - totals.value.prevSec) / totals.value.prevSec
    : null,
)

/** Distance reads best in metres for the pool, km otherwise. */
function dist(sport: SportType, m: number): string {
  if (m <= 0) return '—'
  return sport === 'swim' ? `${Math.round(m).toLocaleString('en-US')} m` : formatDistance(m)
}
</script>

<template>
  <div class="bg-card rounded-card border border-line p-5">
    <!-- Header -->
    <div class="flex items-start justify-between mb-4">
      <div>
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-1">
          {{ isCurrentWeek ? 'This week' : 'Week focus' }}
        </div>
        <div class="font-display font-extrabold text-[22px] leading-none tracking-tight">{{ weekLabel }}</div>
      </div>
      <div class="flex items-center gap-1.5">
        <button
          type="button"
          aria-label="Previous week"
          class="w-8 h-8 rounded-full border border-line hover:border-ink hover:bg-bg transition-colors flex items-center justify-center"
          @click="emit('select', addDaysIso(weekStart, -7))"
        >
          <svg viewBox="0 0 24 24" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="m15 18-6-6 6-6" /></svg>
        </button>
        <button
          v-if="!isCurrentWeek"
          type="button"
          class="text-[11px] font-mono uppercase tracking-mono px-2.5 py-1.5 rounded-full border border-line hover:border-ink transition-colors"
          @click="emit('select', today)"
        >
          Now
        </button>
        <button
          type="button"
          aria-label="Next week"
          class="w-8 h-8 rounded-full border border-line hover:border-ink hover:bg-bg transition-colors flex items-center justify-center"
          @click="emit('select', addDaysIso(weekStart, 7))"
        >
          <svg viewBox="0 0 24 24" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="m9 6 6 6-6 6" /></svg>
        </button>
      </div>
    </div>

    <!-- Totals -->
    <div class="grid grid-cols-3 gap-2 mb-5">
      <div class="bg-bg rounded-card-tight p-3">
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute mb-1">Time</div>
        <div class="font-display font-bold text-[18px] leading-none">{{ formatDuration(totals.sec) }}</div>
        <div v-if="totalDelta !== null" class="text-[11px] font-mono mt-1 text-mute-2">{{ deltaLabel(totalDelta) }} vs last wk</div>
      </div>
      <div class="bg-bg rounded-card-tight p-3">
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute mb-1">TSS</div>
        <div class="font-display font-bold text-[18px] leading-none">{{ Math.round(totals.load) }}</div>
      </div>
      <div class="bg-bg rounded-card-tight p-3">
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute mb-1">Sessions</div>
        <div class="font-display font-bold text-[18px] leading-none">{{ totals.count }}</div>
      </div>
    </div>

    <!-- Per discipline -->
    <div class="space-y-4">
      <div v-for="r in rows" :key="r.sport" :class="r.cur.sec === 0 && r.remaining === 0 && r.prev.sec === 0 && MAIN.includes(r.sport) ? 'opacity-60' : ''">
        <div class="flex items-center gap-2.5 mb-1.5">
          <div class="w-7 h-7 rounded-lg flex items-center justify-center shrink-0" :style="{ background: sportTint(r.sport, 0.08) }">
            <svg viewBox="0 0 24 24" class="w-3.5 h-3.5" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" :style="{ stroke: sportColor(r.sport) }">
              <path :d="sportIcon(r.sport)" />
            </svg>
          </div>
          <div class="flex-1 min-w-0">
            <div class="flex items-baseline justify-between gap-2">
              <span class="text-[11px] font-mono font-medium capitalize" :style="{ color: sportColor(r.sport) }">{{ r.sport }}</span>
              <span class="font-display font-bold text-[15px] leading-none tabular-nums">
                {{ formatDuration(r.cur.sec) }}
                <span v-if="r.remaining > 0" class="text-mute-2 font-mono font-normal text-[11px]">/ {{ formatDuration(r.target) }}</span>
              </span>
            </div>
          </div>
        </div>

        <!-- Bar: done (solid) + remaining plan (ghost) + last-week tick -->
        <div class="relative h-2.5 rounded-full bg-bg overflow-hidden ml-[38px]">
          <div
            class="absolute inset-y-0 left-0 rounded-full transition-all duration-700"
            :style="{ width: `${r.donePct}%`, background: sportColor(r.sport) }"
          />
          <div
            v-if="r.remainPct > 0"
            class="absolute inset-y-0 rounded-r-full"
            :style="{
              left: `${r.donePct}%`,
              width: `${r.remainPct}%`,
              background: `repeating-linear-gradient(135deg, ${sportTint(r.sport, 0.35)} 0 3px, transparent 3px 6px)`,
              border: `1px dashed ${sportTint(r.sport, 0.5)}`,
              borderLeft: 'none',
            }"
          />
          <div
            v-if="r.prev.sec > 0"
            class="absolute top-0 bottom-0 w-[2px] bg-ink/60"
            :style="{ left: `calc(${Math.min(r.prevPct, 100)}% - 1px)` }"
            :title="`Last week: ${formatDuration(r.prev.sec)}`"
          />
        </div>

        <div class="flex items-center justify-between gap-2 mt-1.5 ml-[38px] text-[11px] font-mono text-mute-2">
          <span
            :class="{
              'text-warn': status(r).tone === 'warn',
              'text-positive': status(r).tone === 'positive',
            }"
          >{{ status(r).text }}</span>
          <span class="flex items-center gap-2 tabular-nums">
            <span v-if="r.cur.dist > 0">{{ dist(r.sport, r.cur.dist) }}</span>
            <span v-if="r.delta !== null" :class="r.delta >= 0 ? 'text-ink-2' : ''">{{ deltaLabel(r.delta) }}</span>
          </span>
        </div>
      </div>
    </div>

    <div class="flex items-center gap-4 mt-5 pt-3 border-t border-line/60 text-[11px] font-mono uppercase tracking-mono text-mute-2 flex-wrap">
      <span class="flex items-center gap-1.5"><span class="w-3 h-2 rounded-sm bg-ink/70 inline-block" />done</span>
      <span v-if="plannedWeek.any" class="flex items-center gap-1.5"><span class="w-3 h-2 rounded-sm border border-dashed border-mute-2 inline-block" />still planned</span>
      <span class="flex items-center gap-1.5"><span class="w-[2px] h-3 bg-ink/60 inline-block" />last week</span>
    </div>
  </div>
</template>

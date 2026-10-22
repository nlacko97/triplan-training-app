<script setup lang="ts">
import {
  sessionLogKey,
  PHASE_LABELS,
  type ApiPlanRace,
  type ApiPlanSession,
  type ApiPlanWeek,
  type ApiSessionLogEntry,
} from '~~/shared/schemas/plan'

/**
 * Week overview hero. The "at a glance, what does this week look like" surface.
 *
 *   - Meta row: week N · phase · date range · "Now" badge if current · race chip.
 *   - Big numbers: TIME · DISTANCE · LOAD (TSS) · SESSIONS — with a small subtitle
 *     under each ("vs plan target", "intensity split", "done").
 *   - Sport breakdown table with a stacked-bar header.
 *   - Intensity mix with easy/tempo/hard split.
 *
 * Follows the *selected* week, not always the current week — the user explicitly
 * wants to browse the arc to evaluate whether the generated plan looks right.
 */
const props = defineProps<{
  week: ApiPlanWeek
  sessions: ApiPlanSession[]
  logs: Record<string, ApiSessionLogEntry>
  races: ApiPlanRace[]
  isCurrent: boolean
}>()

const training = computed(() => props.sessions.filter((s) => s.type !== 'rest'))

/* ─────────────────────────── TSS estimation ──────────────────────────── */
// Same model as WeekTargets so the numbers don't drift.
function estimateTss(s: ApiPlanSession): number {
  const dur = s.durationMin ?? 0
  if (dur === 0) return 0
  const target = s.target ?? {}
  let ifx = 0.65
  if (typeof target.rpe === 'number') {
    ifx = Math.max(0.4, Math.min(1.1, target.rpe / 10 + 0.1))
  } else if (target.zone) {
    const zone = String(target.zone).toLowerCase()
    if (/z1|recovery/.test(zone)) ifx = 0.55
    else if (/z2|easy|endurance|aerobic/.test(zone)) ifx = 0.68
    else if (/z3|tempo/.test(zone)) ifx = 0.85
    else if (/z4|threshold|t-pace|css/.test(zone)) ifx = 0.95
    else if (/z5|vo2|hard|max/.test(zone)) ifx = 1.05
  } else if (s.type === 'strength') {
    ifx = 0.55
  }
  return Math.round((dur / 60) * ifx * ifx * 100)
}

/* ─────────────────────────── totals + breakdowns ──────────────────────── */

const totalMinutes = computed(() => training.value.reduce((s, x) => s + (x.durationMin ?? 0), 0))
const totalTss = computed(() => training.value.reduce((s, x) => s + estimateTss(x), 0))
const totalDistanceKm = computed(() =>
  training.value.reduce((s, x) => s + (x.target?.distanceKm ?? 0), 0),
)
const hasDistanceData = computed(() => totalDistanceKm.value > 0)

/* Completion stats — only meaningful for current/past weeks. */
const completed = computed(() =>
  training.value.filter(
    (s) => props.logs[sessionLogKey(s.sessionKey, s.weekNumber)]?.status === 'completed',
  ),
)
const completedMinutes = computed(() =>
  completed.value.reduce((sum, s) => {
    const log = props.logs[sessionLogKey(s.sessionKey, s.weekNumber)]
    return sum + (log?.actualDurationMin ?? s.durationMin ?? 0)
  }, 0),
)
const completedDistanceKm = computed(() =>
  completed.value.reduce((s, x) => s + (x.target?.distanceKm ?? 0), 0),
)

/* Planned vs actually-trained — how much of this week's planned time has been
 * logged/synced. Replaces the old frozen generation-time volume target, which
 * never moved when sessions were edited and confused more than it helped. */
const trainedPct = computed(() =>
  totalMinutes.value > 0 ? Math.round((completedMinutes.value / totalMinutes.value) * 100) : null,
)

/* Sport rows: minutes, distance, TSS, sessions, share% (by minutes). */
type SportRow = {
  type: string
  label: string
  color: string
  minutes: number
  distanceKm: number
  tss: number
  sessions: number
  sharePct: number
}

const sportRows = computed<SportRow[]>(() => {
  const by = new Map<string, { minutes: number; distanceKm: number; tss: number; sessions: number }>()
  for (const s of training.value) {
    const cur = by.get(s.type) ?? { minutes: 0, distanceKm: 0, tss: 0, sessions: 0 }
    cur.minutes += s.durationMin ?? 0
    cur.distanceKm += s.target?.distanceKm ?? 0
    cur.tss += estimateTss(s)
    cur.sessions += 1
    by.set(s.type, cur)
  }
  const totalMin = [...by.values()].reduce((acc, v) => acc + v.minutes, 0)
  return [...by.entries()]
    .map(([type, v]) => ({
      type,
      label: sportLabel(type),
      color: sportColor(type),
      minutes: v.minutes,
      distanceKm: v.distanceKm,
      tss: v.tss,
      sessions: v.sessions,
      sharePct: totalMin ? Math.round((v.minutes / totalMin) * 100) : 0,
    }))
    .sort((a, b) => b.minutes - a.minutes)
})

/* Intensity mix: easy / tempo / hard by minutes. */
const intensity = computed(() => {
  let easy = 0
  let tempo = 0
  let hard = 0
  for (const s of training.value) {
    const t = s.target ?? {}
    const rpe = typeof t.rpe === 'number' ? t.rpe : null
    const zone = (t.zone ?? '').toString().toLowerCase()
    const m = s.durationMin ?? 0
    const isEasy = rpe !== null ? rpe <= 4 : /z1|z2|easy|recovery|endurance/.test(zone)
    const isHard = rpe !== null ? rpe >= 7 : /z4|z5|threshold|vo2|hard|intervals/.test(zone)
    if (isHard) hard += m
    else if (isEasy) easy += m
    else tempo += m
  }
  const total = easy + tempo + hard
  return {
    total,
    easyMin: easy,
    tempoMin: tempo,
    hardMin: hard,
    easyPct: total ? Math.round((easy / total) * 100) : 0,
    tempoPct: total ? Math.round((tempo / total) * 100) : 0,
    hardPct: total ? Math.round((hard / total) * 100) : 0,
  }
})

/* ─────────────────────────── formatters ──────────────────────────────── */

function fmtTime(min: number): string {
  if (!min) return '0h'
  const h = Math.floor(min / 60)
  const m = min % 60
  if (h === 0) return `${m}m`
  if (m === 0) return `${h}h`
  return `${h}h ${m}m`
}

function fmtDistance(km: number): string {
  if (km === 0) return '—'
  if (km >= 100) return `${Math.round(km)}`
  return km.toFixed(1).replace(/\.0$/, '')
}

const weekDateRange = computed(() => {
  const start = new Date(`${props.week.weekStartDate}T00:00:00Z`)
  const end = new Date(start)
  end.setUTCDate(end.getUTCDate() + 6)
  const fmt = (d: Date) => d.toLocaleDateString('en-US', { day: 'numeric', month: 'short' })
  return `${fmt(start)} → ${fmt(end)}`
})

/* Race chip — first race on or after this week's start. */
const todayIso = computed(() => localTodayIso())
const nextRace = computed(() => {
  return (
    props.races
      .filter((r) => r.raceDate >= todayIso.value)
      .sort((a, b) => a.raceDate.localeCompare(b.raceDate))[0] ?? null
  )
})
const daysToRace = computed(() => {
  if (!nextRace.value) return null
  const a = new Date(`${todayIso.value}T00:00:00Z`).getTime()
  const b = new Date(`${nextRace.value.raceDate}T00:00:00Z`).getTime()
  return Math.max(0, Math.round((b - a) / 86_400_000))
})

const PHASE_TONE: Record<string, string> = {
  base: 'bg-line text-ink-2',
  build: 'bg-accent-soft text-accent',
  peak: 'bg-accent text-bg',
  taper: 'bg-accent-soft text-accent',
  race: 'bg-ink text-bg',
  recovery: 'bg-positive-soft text-positive',
}
</script>

<template>
  <section class="relative pb-6 border-b border-line">
    <!-- Eyebrow -->
    <div class="flex items-center justify-between gap-3 mb-3 flex-wrap text-[11px] font-mono uppercase tracking-mono">
      <div class="flex items-center gap-2 text-mute-2">
        <span class="text-ink-2 font-semibold">Week {{ week.weekNumber }}</span>
        <span
          class="px-1.5 py-0.5 rounded-full text-[11px] font-semibold tracking-mono"
          :class="PHASE_TONE[week.phase] ?? 'bg-line text-ink-2'"
        >
          {{ PHASE_LABELS[week.phase] }}
        </span>
        <span class="text-mute-2">·</span>
        <span class="text-mute">{{ weekDateRange }}</span>
        <span
          v-if="isCurrent"
          class="ml-1 inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded-full bg-accent text-bg text-[11px] font-mono font-bold uppercase tracking-mono"
        >
          <span class="w-1 h-1 rounded-full bg-bg animate-pulse" />
          Now
        </span>
      </div>
      <div
        v-if="nextRace && daysToRace !== null"
        class="flex items-center gap-2"
      >
        <span class="text-mute-2">{{ nextRace.priority }} race</span>
        <span class="font-display font-extrabold text-[14px] tracking-tight leading-none text-accent normal-case">
          {{ daysToRace === 0 ? 'TODAY' : `${daysToRace}d` }}
        </span>
        <span class="text-mute truncate max-w-[140px] normal-case font-sans text-[11px] tracking-normal">
          {{ nextRace.name }}
        </span>
      </div>
    </div>

    <!-- Focus headline -->
    <h2
      v-if="week.focus"
      class="font-display font-extrabold text-[24px] md:text-[32px] leading-[1.05] tracking-tight mb-5 max-w-3xl"
    >
      {{ week.focus }}
    </h2>
    <div v-else class="mb-5" />

    <!-- 4 big numbers -->
    <div class="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
      <!-- TIME -->
      <div class="relative bg-card border border-line rounded-card-tight p-4">
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-1.5">
          Time
        </div>
        <div class="flex items-baseline gap-1.5">
          <span class="font-display font-extrabold text-[28px] md:text-[32px] leading-none tabular-nums">
            {{ fmtTime(totalMinutes) }}
          </span>
        </div>
        <div class="mt-2 text-[11px] font-mono leading-tight">
          <span v-if="completedMinutes > 0" class="text-mute-2">
            trained <span class="tabular-nums text-ink font-semibold">{{ fmtTime(completedMinutes) }}</span>
            <span
              v-if="trainedPct !== null"
              class="ml-1 font-semibold"
              :class="trainedPct >= 90 ? 'text-positive' : 'text-mute-2'"
            >· {{ trainedPct }}% of plan</span>
          </span>
          <span v-else class="text-mute-2">Nothing trained yet</span>
        </div>
      </div>

      <!-- DISTANCE -->
      <div class="relative bg-card border border-line rounded-card-tight p-4">
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-1.5">
          Distance
        </div>
        <div class="flex items-baseline gap-1.5">
          <span
            v-if="hasDistanceData"
            class="font-display font-extrabold text-[28px] md:text-[32px] leading-none tabular-nums"
          >
            {{ fmtDistance(totalDistanceKm) }}
          </span>
          <span
            v-if="hasDistanceData"
            class="text-[12px] font-mono text-mute"
          >km</span>
          <span
            v-else
            class="font-display font-extrabold text-[28px] md:text-[32px] leading-none text-mute-2"
          >—</span>
        </div>
        <div class="mt-2 text-[11px] font-mono leading-tight text-mute-2">
          <span v-if="hasDistanceData && completedDistanceKm > 0">
            {{ fmtDistance(completedDistanceKm) }} km done
          </span>
          <span v-else-if="!hasDistanceData">Not specified by plan</span>
          <span v-else>0 km done</span>
        </div>
      </div>

      <!-- LOAD (TSS) -->
      <div class="relative bg-card border border-line rounded-card-tight p-4">
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-1.5">
          Load
        </div>
        <div class="flex items-baseline gap-1.5">
          <span class="font-display font-extrabold text-[28px] md:text-[32px] leading-none tabular-nums">
            {{ totalTss }}
          </span>
          <span class="text-[12px] font-mono text-mute">TSS</span>
        </div>
        <div class="mt-2 text-[11px] font-mono leading-tight text-mute-2">
          <span v-if="intensity.total > 0">
            {{ intensity.easyPct }}% easy · {{ intensity.hardPct }}% hard
          </span>
          <span v-else>—</span>
        </div>
      </div>

      <!-- SESSIONS -->
      <div class="relative bg-card border border-line rounded-card-tight p-4">
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-1.5">
          Sessions
        </div>
        <div class="flex items-baseline gap-1.5">
          <span class="font-display font-extrabold text-[28px] md:text-[32px] leading-none tabular-nums">
            {{ training.length }}
          </span>
        </div>
        <div class="mt-2 text-[11px] font-mono leading-tight text-mute-2">
          <span v-if="completed.length > 0" class="text-positive font-semibold">
            {{ completed.length }} done
          </span>
          <span v-else>None logged yet</span>
          <span v-if="training.length > 0">
            · {{ Math.round((totalMinutes / Math.max(1, training.length))) }} min avg
          </span>
        </div>
      </div>
    </div>

    <!-- Progress strip: trained vs planned (only once something's been trained) -->
    <div v-if="totalMinutes > 0 && completedMinutes > 0" class="mb-6">
      <div class="flex items-center justify-between text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-1.5">
        <span>Trained vs planned</span>
        <span class="font-semibold text-ink tabular-nums">
          {{ fmtTime(completedMinutes) }} / {{ fmtTime(totalMinutes) }}
        </span>
      </div>
      <div class="h-2 rounded-full bg-line overflow-hidden relative">
        <div
          class="absolute inset-y-0 left-0 bg-positive transition-all duration-500"
          :style="{ width: `${Math.min(100, (completedMinutes / totalMinutes) * 100)}%` }"
        />
        <div class="absolute top-0 bottom-0 w-px bg-ink" style="left: 100%; transform: translateX(-1px)" />
      </div>
    </div>

    <!-- ── Breakdown grid: by sport (wide) + intensity (narrow) ───────────── -->
    <div class="grid grid-cols-1 md:grid-cols-[1.6fr_1fr] gap-5">
      <!-- BY SPORT -->
      <div>
        <div class="flex items-baseline justify-between mb-2">
          <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2">By sport</span>
          <span class="text-[11px] font-mono text-mute-2 tabular-nums">
            {{ sportRows.length }} discipline{{ sportRows.length === 1 ? '' : 's' }}
          </span>
        </div>

        <div v-if="sportRows.length === 0" class="text-[12.5px] text-mute italic">
          No sessions scheduled.
        </div>
        <template v-else>
          <!-- Stacked bar -->
          <div class="h-3 rounded-full overflow-hidden bg-line flex mb-3">
            <div
              v-for="seg in sportRows"
              :key="seg.type"
              class="h-full transition-all"
              :style="{ width: `${seg.sharePct}%`, background: seg.color }"
              :title="`${seg.label}: ${seg.sharePct}%`"
            />
          </div>

          <!-- Table -->
          <div class="overflow-hidden">
            <div class="grid grid-cols-[1fr_auto_auto_auto_auto] gap-x-4 gap-y-1.5 items-baseline text-[11.5px]">
              <!-- Header row -->
              <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2">Sport</span>
              <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2 text-right">Time</span>
              <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2 text-right">Dist</span>
              <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2 text-right">TSS</span>
              <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2 text-right">Share</span>

              <template v-for="row in sportRows" :key="row.type">
                <div class="flex items-center gap-2 min-w-0">
                  <span class="w-2 h-2 rounded-full shrink-0" :style="{ background: row.color }" />
                  <span class="font-medium truncate">{{ row.label }}</span>
                  <span class="text-mute-2 text-[11px] font-mono tabular-nums shrink-0">
                    × {{ row.sessions }}
                  </span>
                </div>
                <span class="font-mono tabular-nums text-right">{{ fmtTime(row.minutes) }}</span>
                <span class="font-mono tabular-nums text-right text-mute">
                  {{ row.distanceKm > 0 ? `${fmtDistance(row.distanceKm)} km` : '—' }}
                </span>
                <span class="font-mono tabular-nums text-right text-mute">{{ row.tss }}</span>
                <span class="font-mono tabular-nums text-right font-semibold">{{ row.sharePct }}%</span>
              </template>
            </div>
          </div>
        </template>
      </div>

      <!-- INTENSITY -->
      <div>
        <div class="flex items-baseline justify-between mb-2">
          <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2">Intensity</span>
          <span
            v-if="intensity.total > 0"
            class="text-[11px] font-mono text-mute-2 tabular-nums"
          >
            {{ fmtTime(intensity.total) }} planned
          </span>
        </div>

        <div v-if="intensity.total === 0" class="text-[12.5px] text-mute italic">
          Add zone or RPE targets to see this.
        </div>
        <template v-else>
          <div class="h-3 rounded-full overflow-hidden bg-line flex mb-3">
            <div class="h-full bg-positive" :style="{ width: `${intensity.easyPct}%` }" />
            <div class="h-full bg-warn" :style="{ width: `${intensity.tempoPct}%` }" />
            <div class="h-full bg-accent" :style="{ width: `${intensity.hardPct}%` }" />
          </div>
          <ul class="space-y-1.5 text-[11.5px]">
            <li class="flex items-center justify-between">
              <div class="flex items-center gap-2">
                <span class="w-2 h-2 rounded-full bg-positive" />
                <span>Easy · Z1–Z2</span>
              </div>
              <div class="font-mono tabular-nums flex items-baseline gap-2">
                <span class="text-mute">{{ fmtTime(intensity.easyMin) }}</span>
                <span class="font-semibold w-9 text-right">{{ intensity.easyPct }}%</span>
              </div>
            </li>
            <li class="flex items-center justify-between">
              <div class="flex items-center gap-2">
                <span class="w-2 h-2 rounded-full bg-warn" />
                <span>Tempo · Z3</span>
              </div>
              <div class="font-mono tabular-nums flex items-baseline gap-2">
                <span class="text-mute">{{ fmtTime(intensity.tempoMin) }}</span>
                <span class="font-semibold w-9 text-right">{{ intensity.tempoPct }}%</span>
              </div>
            </li>
            <li class="flex items-center justify-between">
              <div class="flex items-center gap-2">
                <span class="w-2 h-2 rounded-full bg-accent" />
                <span>Hard · Z4+</span>
              </div>
              <div class="font-mono tabular-nums flex items-baseline gap-2">
                <span class="text-mute">{{ fmtTime(intensity.hardMin) }}</span>
                <span class="font-semibold w-9 text-right">{{ intensity.hardPct }}%</span>
              </div>
            </li>
          </ul>
        </template>
      </div>
    </div>

    <p
      v-if="week.notes"
      class="mt-5 text-[12.5px] text-ink-2 italic leading-relaxed border-l-2 border-line pl-3 max-w-3xl"
    >
      {{ week.notes }}
    </p>
  </section>
</template>

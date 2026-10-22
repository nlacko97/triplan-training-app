<script setup lang="ts">
import { sessionLogKey, type ApiPlanSession, type ApiPlanWeek, type ApiSessionLogEntry } from '~~/shared/schemas/plan'

/**
 * Week-at-a-glance with three explicit pillars:
 *  1. **Goal** — what the planner targets for the week (hours + sessions + est. TSS).
 *  2. **Plan** — what's actually scheduled (sessions × durations).
 *  3. **Done** — what the athlete has logged so far.
 *
 * Estimated TSS uses a simple "duration × intensity factor" model with IF
 * derived from RPE (and zone as fallback). It's directional, not lab-precise.
 */
const props = defineProps<{
  week: ApiPlanWeek
  sessions: ApiPlanSession[]
  logs: Record<string, ApiSessionLogEntry>
}>()

const training = computed(() => props.sessions.filter((s) => s.type !== 'rest'))

/* ─── target ─── */
const targetMinutes = computed(() => props.week.targetMinutes ?? null)
const targetHours = computed(() =>
  targetMinutes.value !== null ? Math.round((targetMinutes.value / 60) * 10) / 10 : null,
)

// Phase-aware session count expectation (mirrors the generator's contract).
const targetSessionCount = computed(() => {
  if (!targetHours.value) return null
  if (props.week.phase === 'race') return 3
  if (props.week.phase === 'taper') return Math.max(4, Math.round(2 + targetHours.value * 0.4))
  return Math.max(5, Math.min(14, Math.round(4 + targetHours.value * 0.55)))
})

// Estimated TSS for a session: duration × IF². IF derived from RPE (rpe/10),
// fallback to zone name pattern, then 0.65 baseline.
function estimateSessionTss(s: ApiPlanSession): number {
  const dur = s.durationMin ?? 0
  if (dur === 0) return 0
  const target = s.target ?? {}
  let intensityFactor = 0.65
  if (typeof target.rpe === 'number') {
    intensityFactor = Math.max(0.4, Math.min(1.1, target.rpe / 10 + 0.1))
  } else if (target.zone) {
    const zone = String(target.zone).toLowerCase()
    if (/z1|recovery/.test(zone)) intensityFactor = 0.55
    else if (/z2|easy|endurance|aerobic/.test(zone)) intensityFactor = 0.68
    else if (/z3|tempo/.test(zone)) intensityFactor = 0.85
    else if (/z4|threshold|t-pace|css/.test(zone)) intensityFactor = 0.95
    else if (/z5|vo2|hard|max/.test(zone)) intensityFactor = 1.05
  } else if (s.type === 'strength') {
    intensityFactor = 0.55
  }
  // TSS = (duration_hours * IF²) * 100
  return Math.round((dur / 60) * intensityFactor * intensityFactor * 100)
}

const plannedMinutes = computed(() => training.value.reduce((s, x) => s + (x.durationMin ?? 0), 0))
const plannedSessions = computed(() => training.value.length)
const plannedTss = computed(() => training.value.reduce((sum, s) => sum + estimateSessionTss(s), 0))
const plannedHours = computed(() => Math.round((plannedMinutes.value / 60) * 10) / 10)

/* ─── actual ─── */
const completedSessions = computed(() =>
  training.value.filter(
    (s) => props.logs[sessionLogKey(s.sessionKey, s.weekNumber)]?.status === 'completed',
  ),
)
const skippedSessions = computed(() =>
  training.value.filter(
    (s) => props.logs[sessionLogKey(s.sessionKey, s.weekNumber)]?.status === 'skipped',
  ),
)
const actualMinutes = computed(() =>
  completedSessions.value.reduce((sum, s) => {
    const log = props.logs[sessionLogKey(s.sessionKey, s.weekNumber)]
    return sum + (log?.actualDurationMin ?? s.durationMin ?? 0)
  }, 0),
)
const actualHours = computed(() => Math.round((actualMinutes.value / 60) * 10) / 10)
const actualTss = computed(() =>
  completedSessions.value.reduce((sum, s) => sum + estimateSessionTss(s), 0),
)

/* ─── planning health vs target ─── */
const planVsTargetPct = computed(() =>
  targetMinutes.value && targetMinutes.value > 0
    ? Math.round((plannedMinutes.value / targetMinutes.value) * 100)
    : null,
)
const planHealth = computed(() => {
  const pct = planVsTargetPct.value
  if (pct === null) return { label: 'No target set', tone: 'text-mute' }
  if (pct >= 92 && pct <= 110) return { label: 'On target', tone: 'text-positive' }
  if (pct > 110) return { label: 'Over-scheduled', tone: 'text-accent' }
  if (pct >= 75) return { label: 'A bit light', tone: 'text-warn' }
  return { label: 'Well below target', tone: 'text-warn' }
})

/* ─── adherence (done vs planned) ─── */
const adherencePct = computed(() =>
  plannedMinutes.value === 0
    ? 0
    : Math.round((actualMinutes.value / plannedMinutes.value) * 100),
)
const adherenceStatus = computed(() => {
  if (plannedMinutes.value === 0) return { label: '—', tone: 'text-mute' }
  if (adherencePct.value >= 110) return { label: 'Over', tone: 'text-accent' }
  if (adherencePct.value >= 85) return { label: 'On target', tone: 'text-positive' }
  if (adherencePct.value >= 50) return { label: 'Behind', tone: 'text-warn' }
  return { label: 'Catch up', tone: 'text-warn' }
})

/* ─── sport + intensity mixes ─── */
const sportMix = computed(() => {
  const tally = new Map<string, number>()
  for (const s of training.value) tally.set(s.type, (tally.get(s.type) ?? 0) + (s.durationMin ?? 0))
  const total = [...tally.values()].reduce((a, b) => a + b, 0)
  return [...tally.entries()]
    .map(([type, mins]) => ({
      type,
      hours: Math.round((mins / 60) * 10) / 10,
      sharePct: total ? Math.round((mins / total) * 100) : 0,
      color: sportColor(type),
    }))
    .sort((a, b) => b.sharePct - a.sharePct)
})

const intensityMix = computed(() => {
  let easy = 0
  let moderate = 0
  let hard = 0
  for (const s of training.value) {
    const target = s.target ?? {}
    const rpe = typeof target.rpe === 'number' ? target.rpe : null
    const zone = (target.zone ?? '').toString().toLowerCase()
    const minutes = s.durationMin ?? 0
    const isEasy = rpe !== null ? rpe <= 4 : /z1|z2|easy|recovery|endurance/.test(zone)
    const isHard = rpe !== null ? rpe >= 7 : /z4|z5|threshold|vo2|hard|intervals/.test(zone)
    if (isHard) hard += minutes
    else if (isEasy) easy += minutes
    else moderate += minutes
  }
  const total = easy + moderate + hard
  return {
    total,
    easyPct: total ? Math.round((easy / total) * 100) : 0,
    moderatePct: total ? Math.round((moderate / total) * 100) : 0,
    hardPct: total ? Math.round((hard / total) * 100) : 0,
  }
})

// Adherence ring: full circle = 100% of training sessions logged completed.
const ringCircumference = 2 * Math.PI * 36
const ringDash = computed(() => {
  if (training.value.length === 0) return 0
  return (completedSessions.value.length / training.value.length) * ringCircumference
})
const ringSkippedDash = computed(() => {
  if (training.value.length === 0) return 0
  return (skippedSessions.value.length / training.value.length) * ringCircumference
})
</script>

<template>
  <div class="space-y-3">
    <!-- Headline KPI strip: Goal / Plan / Done -->
    <div class="bg-card border border-line rounded-card-tight overflow-hidden">
      <div class="grid grid-cols-3 divide-x divide-line">
        <!-- GOAL -->
        <div class="p-4 md:p-5">
          <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-1">
            Week goal
          </div>
          <div class="font-display font-extrabold text-[26px] md:text-[30px] leading-none tracking-tight">
            {{ targetHours !== null ? targetHours : '—' }}<span class="text-[12px] text-mute font-mono ml-1">h</span>
          </div>
          <div class="text-[11px] font-mono text-mute mt-1.5 leading-tight">
            <span v-if="targetSessionCount" class="block">~{{ targetSessionCount }} sessions</span>
            <span class="block text-mute-2">{{ week.focus ?? '—' }}</span>
          </div>
        </div>

        <!-- PLAN -->
        <div class="p-4 md:p-5">
          <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-1">
            Planned
          </div>
          <div class="font-display font-extrabold text-[26px] md:text-[30px] leading-none tracking-tight">
            {{ plannedHours }}<span class="text-[12px] text-mute font-mono ml-1">h</span>
          </div>
          <div class="text-[11px] font-mono text-mute mt-1.5 leading-tight">
            <span class="block">{{ plannedSessions }} sessions · {{ plannedTss }} TSS</span>
            <span class="block font-semibold" :class="planHealth.tone">
              {{ planHealth.label }}<span v-if="planVsTargetPct !== null"> · {{ planVsTargetPct }}%</span>
            </span>
          </div>
        </div>

        <!-- DONE -->
        <div class="p-4 md:p-5">
          <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-1">
            Completed
          </div>
          <div class="font-display font-extrabold text-[26px] md:text-[30px] leading-none tracking-tight">
            {{ actualHours }}<span class="text-[12px] text-mute font-mono ml-1">h</span>
          </div>
          <div class="text-[11px] font-mono text-mute mt-1.5 leading-tight">
            <span class="block">{{ completedSessions.length }}/{{ plannedSessions }} · {{ actualTss }} TSS</span>
            <span class="block font-semibold" :class="adherenceStatus.tone">
              {{ adherenceStatus.label }}<span v-if="plannedMinutes > 0"> · {{ adherencePct }}%</span>
            </span>
          </div>
        </div>
      </div>

      <!-- Progress strip vs goal -->
      <div v-if="targetMinutes" class="px-4 md:px-5 pb-4 md:pb-5">
        <div class="flex items-center justify-between text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-1.5">
          <span>Toward weekly goal</span>
          <span class="font-semibold text-ink">{{ actualHours }} / {{ targetHours }}h</span>
        </div>
        <div class="h-2 rounded-full bg-line overflow-hidden relative">
          <!-- Planned bar (light) -->
          <div
            class="absolute inset-y-0 left-0 bg-ink/15"
            :style="{ width: `${Math.min(100, plannedMinutes / targetMinutes * 100)}%` }"
          />
          <!-- Completed bar (positive) -->
          <div
            class="absolute inset-y-0 left-0 bg-positive transition-all duration-500"
            :style="{ width: `${Math.min(100, actualMinutes / targetMinutes * 100)}%` }"
          />
          <!-- Skipped slice (warn) -->
          <div
            v-if="skippedSessions.length"
            class="absolute inset-y-0 bg-warn/60"
            :style="{
              left: `${Math.min(100, actualMinutes / targetMinutes * 100)}%`,
              width: `${Math.min(100, (skippedSessions.length / Math.max(plannedSessions, 1)) * 10)}%`,
            }"
          />
          <!-- Goal tick at 100% (overshoot zone after) -->
          <div class="absolute top-0 bottom-0 w-px bg-ink" style="left: 100%; transform: translateX(-1px)" />
        </div>
        <div class="flex items-center gap-3 mt-2 text-[11px] font-mono uppercase tracking-mono text-mute-2">
          <span class="flex items-center gap-1"><span class="w-2 h-2 rounded-full bg-positive" /> Done</span>
          <span class="flex items-center gap-1"><span class="w-2 h-2 rounded-full bg-ink/15" /> Planned</span>
          <span v-if="skippedSessions.length" class="flex items-center gap-1"><span class="w-2 h-2 rounded-full bg-warn/60" /> Skipped</span>
        </div>
      </div>
    </div>

    <!-- Adherence ring + sport mix + intensity row -->
    <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
      <div class="bg-card border border-line rounded-card-tight p-5">
        <UiMonoLabel class="mb-3">Adherence</UiMonoLabel>
        <div class="flex items-center gap-4">
          <svg viewBox="0 0 80 80" class="w-[80px] h-[80px] -rotate-90 shrink-0">
            <circle cx="40" cy="40" r="36" fill="none" stroke="var(--line)" stroke-width="6" />
            <circle
              cx="40"
              cy="40"
              r="36"
              fill="none"
              stroke="var(--positive)"
              stroke-width="6"
              stroke-linecap="round"
              :stroke-dasharray="`${ringDash} ${ringCircumference}`"
            />
            <circle
              v-if="skippedSessions.length > 0"
              cx="40"
              cy="40"
              r="36"
              fill="none"
              stroke="var(--warn)"
              stroke-width="6"
              stroke-linecap="round"
              :stroke-dasharray="`${ringSkippedDash} ${ringCircumference}`"
              :stroke-dashoffset="-ringDash"
            />
          </svg>
          <div class="min-w-0">
            <div class="font-display font-extrabold text-[28px] leading-none">
              {{ completedSessions.length }}<span class="text-[14px] text-mute font-mono">/{{ training.length }}</span>
            </div>
            <div class="text-[11px] font-mono uppercase tracking-mono text-mute mt-1">
              Sessions done
            </div>
            <div v-if="skippedSessions.length > 0" class="text-[11px] font-mono uppercase tracking-mono text-warn mt-0.5">
              {{ skippedSessions.length }} skipped
            </div>
          </div>
        </div>
      </div>

      <div class="bg-card border border-line rounded-card-tight p-5">
        <UiMonoLabel class="mb-3">Sport mix</UiMonoLabel>
        <div v-if="sportMix.length === 0" class="text-[12.5px] text-mute italic">
          No sessions scheduled yet.
        </div>
        <template v-else>
          <div class="h-2.5 rounded-full overflow-hidden bg-line flex mb-3">
            <div
              v-for="seg in sportMix"
              :key="seg.type"
              class="h-full"
              :style="{ width: `${seg.sharePct}%`, background: seg.color }"
              :title="`${seg.type}: ${seg.sharePct}%`"
            />
          </div>
          <ul class="space-y-1.5">
            <li
              v-for="seg in sportMix"
              :key="seg.type"
              class="flex items-center justify-between text-[12px]"
            >
              <div class="flex items-center gap-2">
                <span class="w-2 h-2 rounded-full shrink-0" :style="{ background: seg.color }" />
                <span class="capitalize">{{ seg.type }}</span>
              </div>
              <div class="font-mono tabular-nums flex items-baseline gap-2">
                <span class="text-mute">{{ seg.hours }}h</span>
                <span class="font-semibold">{{ seg.sharePct }}%</span>
              </div>
            </li>
          </ul>
        </template>
      </div>

      <div class="bg-card border border-line rounded-card-tight p-5">
        <UiMonoLabel class="mb-3">Intensity</UiMonoLabel>
        <div v-if="intensityMix.total === 0" class="text-[12.5px] text-mute italic">
          Add zone or RPE targets to see this.
        </div>
        <template v-else>
          <div class="h-2.5 rounded-full overflow-hidden bg-line flex mb-3">
            <div class="h-full bg-positive" :style="{ width: `${intensityMix.easyPct}%` }" />
            <div class="h-full bg-warn" :style="{ width: `${intensityMix.moderatePct}%` }" />
            <div class="h-full bg-accent" :style="{ width: `${intensityMix.hardPct}%` }" />
          </div>
          <ul class="space-y-1.5">
            <li class="flex items-center justify-between text-[12px]">
              <div class="flex items-center gap-2">
                <span class="w-2 h-2 rounded-full bg-positive" /> Easy / Z1–Z2
              </div>
              <span class="font-mono tabular-nums font-semibold">{{ intensityMix.easyPct }}%</span>
            </li>
            <li class="flex items-center justify-between text-[12px]">
              <div class="flex items-center gap-2">
                <span class="w-2 h-2 rounded-full bg-warn" /> Tempo / Z3
              </div>
              <span class="font-mono tabular-nums font-semibold">{{ intensityMix.moderatePct }}%</span>
            </li>
            <li class="flex items-center justify-between text-[12px]">
              <div class="flex items-center gap-2">
                <span class="w-2 h-2 rounded-full bg-accent" /> Hard / Z4+
              </div>
              <span class="font-mono tabular-nums font-semibold">{{ intensityMix.hardPct }}%</span>
            </li>
          </ul>
        </template>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { sessionLogKey, type ApiPlanSession, type ApiSessionLogEntry } from '~~/shared/schemas/plan'

/**
 * The three or four sessions that actually define the week: long ride, long
 * run, hardest interval set, and a brick if one's on the calendar. We pick
 * automatically rather than rely on the model to flag them — duration +
 * intensity heuristics work well enough.
 */
const props = defineProps<{
  sessions: ApiPlanSession[]
  logs: Record<string, ApiSessionLogEntry>
}>()

const emit = defineEmits<{
  'open-log': [session: ApiPlanSession]
  jump: [dayOfWeek: number]
}>()

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

type Spot = {
  label: string
  spotline: string
  session: ApiPlanSession
}

function intensityScore(s: ApiPlanSession): number {
  const t = s.target ?? {}
  if (typeof t.rpe === 'number') return t.rpe
  const zone = String(t.zone ?? '').toLowerCase()
  if (/z5|vo2|max/.test(zone)) return 9
  if (/z4|threshold|t-pace|css/.test(zone)) return 8
  if (/z3|tempo/.test(zone)) return 6
  if (/z2|endurance|aerobic/.test(zone)) return 4
  if (/z1|recovery|easy/.test(zone)) return 2
  return 5
}

const featured = computed<Spot[]>(() => {
  const training = props.sessions.filter((s) => s.type !== 'rest')
  if (training.length === 0) return []

  const out: Spot[] = []
  const used = new Set<number>()

  // Long ride
  const longRide = [...training]
    .filter((s) => s.type === 'bike')
    .sort((a, b) => (b.durationMin ?? 0) - (a.durationMin ?? 0))[0]
  if (longRide && (longRide.durationMin ?? 0) >= 75) {
    out.push({
      label: 'Long ride',
      spotline: 'Anchor for aerobic capacity',
      session: longRide,
    })
    used.add(longRide.id)
  }

  // Long run
  const longRun = [...training]
    .filter((s) => s.type === 'run' && !used.has(s.id))
    .sort((a, b) => (b.durationMin ?? 0) - (a.durationMin ?? 0))[0]
  if (longRun && (longRun.durationMin ?? 0) >= 50) {
    out.push({
      label: 'Long run',
      spotline: 'Specific endurance + leg durability',
      session: longRun,
    })
    used.add(longRun.id)
  }

  // Brick
  const brick = training.find((s) => s.type === 'brick' && !used.has(s.id))
  if (brick) {
    out.push({ label: 'Brick', spotline: 'Race-specific transition work', session: brick })
    used.add(brick.id)
  }

  // Hardest interval / quality session not already picked
  const quality = [...training]
    .filter((s) => !used.has(s.id))
    .map((s) => ({ s, score: intensityScore(s) }))
    .sort((a, b) => b.score - a.score)[0]
  if (quality && quality.score >= 7) {
    out.push({
      label: 'Key quality',
      spotline: 'Hardest session of the week',
      session: quality.s,
    })
    used.add(quality.s.id)
  }

  // Test or race highlights
  const test = training.find((s) => s.type === 'test' && !used.has(s.id))
  if (test) {
    out.push({ label: 'Field test', spotline: 'Recalibrate your zones', session: test })
  }

  return out.slice(0, 4)
})

function getLog(s: ApiPlanSession): ApiSessionLogEntry | null {
  return props.logs[sessionLogKey(s.sessionKey, s.weekNumber)] ?? null
}
</script>

<template>
  <div v-if="featured.length > 0" class="bg-card border border-line rounded-card-tight p-5">
    <div class="flex items-end justify-between gap-3 mb-3">
      <UiMonoLabel>Key sessions this week</UiMonoLabel>
      <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2">
        The sessions that decide the week
      </span>
    </div>
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
      <button
        v-for="spot in featured"
        :key="spot.session.id"
        type="button"
        class="text-left bg-bg rounded-card-tight p-3.5 hover:bg-line/40 transition relative overflow-hidden group border border-transparent hover:border-line"
        @click="emit('jump', spot.session.dayOfWeek); emit('open-log', spot.session)"
      >
        <span
          class="absolute left-0 top-0 bottom-0 w-1"
          :style="{ background: sportColor(spot.session.type) }"
        />
        <div class="pl-2">
          <div class="flex items-center justify-between mb-1.5">
            <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2">
              {{ spot.label }}
            </span>
            <span class="text-[11px] font-mono uppercase tracking-mono text-mute">
              {{ DAY_NAMES[spot.session.dayOfWeek - 1] }}
            </span>
          </div>
          <h4 class="font-display font-bold text-[15px] leading-tight mb-1">
            {{ spot.session.title }}
          </h4>
          <p class="text-[11px] text-mute leading-snug mb-2">{{ spot.spotline }}</p>
          <div class="flex items-center gap-2 text-[11px] font-mono">
            <span class="text-ink-2 font-semibold">
              {{ spot.session.durationMin ?? '—' }} min
            </span>
            <span
              v-if="spot.session.target?.zone"
              class="text-mute"
            >
              · {{ spot.session.target.zone }}
            </span>
            <UiChipLabel
              v-if="getLog(spot.session)?.status === 'completed'"
              tone="positive"
              dot
              class="!text-[11px] !py-0.5 !px-1.5 ml-auto"
            >
              Done
            </UiChipLabel>
          </div>
        </div>
      </button>
    </div>
  </div>
</template>

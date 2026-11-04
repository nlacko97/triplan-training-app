<script setup lang="ts">
/**
 * One session inside the focused day. Before: what to do (title, targets,
 * profile) and one primary action — send it to the watch. After: how it went,
 * in the plan-vs-actual vocabulary (on target / cut short / too hard / missed),
 * with a link to the activity's full plan-vs-actual chart. Everything else
 * (log details, edit, remove) sits in the ⋯ menu.
 */
import type { ApiPlanSession, ApiSessionLogEntry, ApiSessionMatch } from '~~/shared/schemas/plan'
import type { ExtraWorkout, SessionOutcome } from '~~/server/services/review/types'
import type { PairCandidate } from '~~/server/services/reconcile/pair'
import { parseWorkout } from '~~/shared/workout/parse'
import { resolveWorkout } from '~~/shared/workout/resolve'
import { VERDICT, type Verdict } from '~/utils/plan-outcome'

const props = defineProps<{
  session: ApiPlanSession
  log: ApiSessionLogEntry | null
  match: ApiSessionMatch | null
  outcome: SessionOutcome | null
  verdict: Verdict
  isKey: boolean
  /** The day hasn't passed: the session can still be sent to the watch. */
  upcoming: boolean
  pushing?: boolean
  /** Unpaired workouts on this day: one-tap suggestions when the session shows as missed. */
  dayExtras?: ExtraWorkout[]
}>()

const emit = defineEmits<{
  'quick-mark': [status: 'completed' | 'skipped']
  'clear-log': []
  'open-log': []
  'open-edit': []
  'accept-match': []
  'reject-match': []
  push: []
  delete: []
  pair: [workoutId: string]
  unpair: []
}>()

const color = computed(() => sportColor(props.session.type))
const v = computed(() => VERDICT[props.verdict])
const done = computed(() => props.verdict !== 'pending')

const actualMin = computed(() => {
  if (props.outcome?.actualMin != null) return props.outcome.actualMin
  if (props.log?.actualDurationMin != null) return props.log.actualDurationMin
  const p = props.match?.primary
  return p?.durationMin != null ? p.durationMin + (props.match?.secondary?.durationMin ?? 0) : null
})
const activityId = computed(() => props.outcome?.workoutIds[0] ?? props.match?.primary?.externalId ?? null)
const reviewMatch = computed(() => props.match?.status === 'matched_review' && !!props.match.primary)

const targets = computed(() => {
  const t = props.session.target ?? {}
  return [
    t.zone,
    t.heartRate ? `HR ${t.heartRate}` : null,
    t.power ? t.power : null,
    t.pacePerKm ? t.pacePerKm : null,
    typeof t.distanceKm === 'number' ? `${t.distanceKm} km` : null,
    typeof t.rpe === 'number' && t.rpe > 0 ? `RPE ${t.rpe}` : null,
  ].filter((x): x is string => !!x)
})

const { settings: workoutSettings } = useWorkoutSettings()
const textWorkout = computed(() => {
  const text = props.session.target?.workoutText
  if (!text?.trim() || !['run', 'bike', 'brick'].includes(props.session.type)) return null
  const sport = props.session.type === 'run' ? 'run' : 'bike'
  const doc = parseWorkout(text, { sport, zoneCounts: workoutSettings.value?.zoneCounts[sport] }).doc
  return resolveWorkout(doc, sport, workoutSettings.value?.settings[sport] ?? {})
})
const canBuild = computed(() => ['run', 'bike', 'brick'].includes(props.session.type))
/** A profile only earns its space when the session has structure; a steady run is one flat bar. */
const hasStructure = computed(() => {
  const t = props.session.target
  return (t?.structure?.blocks.length ?? 0) > 1 || !!t?.intervals?.trim()
})

const pushLabel = computed(() => {
  if (props.pushing) return 'Sending…'
  const p = props.session.push
  if (!p) return 'Send to watch'
  return p.stale ? 'Update on watch' : 'On your watch'
})

/* ── pairing a synced workout by hand ── */
const api = useApi()
const paired = computed(() => !!props.match?.primary && props.match.status !== 'matched_review')
const suggestions = computed(() => (props.verdict === 'missed' && !paired.value ? (props.dayExtras ?? []) : []))
const picker = ref<{ open: boolean; loading: boolean; items: PairCandidate[]; error: string | null }>({
  open: false,
  loading: false,
  items: [],
  error: null,
})
async function openPicker() {
  picker.value = { open: true, loading: true, items: [], error: null }
  try {
    const res = await api<{ candidates: PairCandidate[] }>(`/api/plan/sessions/${props.session.id}/pair`, {
      query: { date: props.session.scheduledDate },
    })
    picker.value.items = res.candidates
  } catch {
    picker.value.error = "Couldn't load your activities."
  } finally {
    picker.value.loading = false
  }
}
function pick(id: string) {
  picker.value.open = false
  emit('pair', id)
}
const fmtDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })

const expanded = ref(false)
const menuOpen = ref(false)
// "Train with a friend…": runs, rides and swims only.
const canTrainWith = computed(() => ['run', 'bike', 'swim'].includes(props.session.type))
const trainWithOpen = ref(false)
</script>

<template>
  <article class="relative pl-4">
    <span class="absolute left-0 top-0.5 bottom-0.5 w-[3px] rounded-full" :style="{ background: color }" aria-hidden="true" />

    <div class="flex items-start justify-between gap-3">
      <div class="min-w-0">
        <div class="flex items-center gap-2 flex-wrap text-[11px] font-mono uppercase tracking-mono">
          <span class="font-semibold" :style="{ color }">{{ sportLabel(session.type) }}</span>
          <span class="text-mute-2 tnum">{{ fmtMinutes(session.durationMin) }}</span>
          <span v-if="isKey" class="inline-flex items-center gap-1 text-ink-2">
            <span class="w-1.5 h-1.5 rounded-full bg-ink" aria-hidden="true" />Key
          </span>
          <span v-if="done" class="inline-flex items-center gap-1 rounded-full px-2 py-0.5" :style="{ color: v.color, background: `color-mix(in srgb, ${v.color} 13%, transparent)` }">
            {{ v.label }}
          </span>
        </div>
        <h3 class="font-display font-bold text-[18px] md:text-[20px] leading-tight tracking-tight mt-1">{{ session.title }}</h3>
        <FriendsPartnerAvatars v-if="session.target?.sharedSessionId" :shared-session-id="session.target.sharedSessionId" class="mt-1" />
      </div>

      <div class="relative shrink-0">
        <button
          type="button"
          class="w-8 h-8 rounded-full hover:bg-bg text-mute-2 hover:text-ink transition flex items-center justify-center focus-coral"
          :aria-label="`More for ${session.title}`"
          aria-haspopup="menu"
          :aria-expanded="menuOpen"
          @click="menuOpen = !menuOpen"
          @keydown.escape="menuOpen = false"
        >
          <svg viewBox="0 0 24 24" class="w-4 h-4" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></svg>
        </button>
        <div
          v-if="menuOpen"
          role="menu"
          class="absolute right-0 top-9 z-20 w-48 bg-card border border-line rounded-card-tight shadow-lg overflow-hidden py-1"
          @click="menuOpen = false"
          @keydown.escape="menuOpen = false"
        >
          <button v-if="log?.status !== 'completed'" type="button" role="menuitem" class="menu-item" @click="emit('quick-mark', 'completed')">Mark done</button>
          <button v-if="log?.status !== 'skipped'" type="button" role="menuitem" class="menu-item" @click="emit('quick-mark', 'skipped')">Skip</button>
          <button v-if="log" type="button" role="menuitem" class="menu-item" @click="emit('clear-log')">Clear log</button>
          <button type="button" role="menuitem" class="menu-item" @click="emit('open-log')">{{ log ? 'Edit log' : 'Log details' }}</button>
          <button type="button" role="menuitem" class="menu-item" @click="openPicker">{{ paired ? 'Pair a different activity…' : 'Pair an activity…' }}</button>
          <button v-if="paired" type="button" role="menuitem" class="menu-item" @click="emit('unpair')">Unpair activity</button>
          <button type="button" role="menuitem" class="menu-item" @click="emit('open-edit')">Edit session</button>
          <NuxtLink v-if="canBuild" :to="`/workouts/session/${session.id}`" role="menuitem" class="menu-item block">Edit workout</NuxtLink>
          <button v-if="canTrainWith" type="button" role="menuitem" class="menu-item" @click="trainWithOpen = true">Train with a friend…</button>
          <button v-if="session.push && !upcoming" type="button" role="menuitem" class="menu-item" @click="emit('push')">Push again</button>
          <button type="button" role="menuitem" class="menu-item text-danger" @click="emit('delete')">{{ session.source === 'custom' ? 'Delete' : 'Remove from plan' }}</button>
        </div>
      </div>
    </div>

    <p v-if="targets.length" class="mt-1.5 text-[12px] font-mono text-ink-2 leading-relaxed">{{ targets.join(' · ') }}</p>

    <p
      v-if="session.description"
      class="mt-1.5 text-[13px] text-mute leading-relaxed whitespace-pre-line"
      :class="expanded ? '' : 'line-clamp-2'"
    >
      {{ session.description }}
    </p>
    <button
      v-if="session.description && session.description.length > 140"
      type="button"
      class="mt-0.5 text-[11px] font-mono uppercase tracking-mono text-mute-2 hover:text-ink transition rounded focus-coral"
      @click="expanded = !expanded"
    >
      {{ expanded ? 'Less' : 'More' }}
    </button>

    <!-- Profile -->
    <NuxtLink v-if="textWorkout && textWorkout.timeline.length > 1 && !done" :to="`/workouts/session/${session.id}`" class="block mt-3" :aria-label="`Open workout ${session.title}`">
      <WorkoutChart :timeline="textWorkout.timeline" compact />
    </NuxtLink>
    <div v-else-if="!done && !textWorkout && hasStructure && session.durationMin && session.type !== 'strength' && session.type !== 'rest'" class="mt-3">
      <PlanStructuredWorkout variant="compact" :session-type="session.type" :duration-min="session.durationMin" :target="session.target" />
    </div>

    <!-- Outcome: planned vs done time on one track, like the HRV band -->
    <div v-if="done && verdict !== 'missed' && verdict !== 'skipped'" class="mt-3 flex items-center gap-3">
      <div class="relative h-2 flex-1 rounded-full bg-line overflow-hidden" aria-hidden="true">
        <div
          class="absolute inset-y-0 left-0 rounded-full"
          :style="{ width: `${Math.min(100, ((actualMin ?? session.durationMin ?? 0) / Math.max(1, session.durationMin ?? actualMin ?? 1)) * 100)}%`, background: v.color }"
        />
      </div>
      <span class="text-[12px] font-mono text-ink-2 tnum shrink-0">
        {{ fmtMinutes(actualMin) }} <span class="text-mute-2">/ {{ fmtMinutes(session.durationMin) }}</span>
      </span>
      <NuxtLink
        v-if="activityId"
        :to="`/activities/${activityId}`"
        class="shrink-0 text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink transition rounded focus-coral"
      >
        Plan vs actual →
      </NuxtLink>
    </div>
    <p v-else-if="verdict === 'missed' || verdict === 'skipped'" class="mt-2 text-[12px] text-mute">
      {{ verdict === 'missed' ? 'Nothing synced for this session.' : 'You skipped this one.' }}
    </p>

    <!-- Missed, but something unplanned happened that day -->
    <div v-if="suggestions.length" class="mt-2.5 flex flex-wrap items-center gap-1.5">
      <span class="text-[12px] text-ink-2">Was it this?</span>
      <button
        v-for="e in suggestions"
        :key="e.workoutId"
        type="button"
        class="inline-flex items-center gap-1.5 rounded-full border border-line px-2.5 py-1 text-[12px] hover:border-ink transition focus-coral"
        @click="emit('pair', e.workoutId)"
      >
        <span class="w-1.5 h-1.5 rounded-full" :style="{ background: sportColor(e.sport) }" aria-hidden="true" />
        {{ e.title }} · {{ fmtMinutes(e.durationMin) }}
      </button>
    </div>

    <!-- Pick any activity from that day or the days around it -->
    <div v-if="picker.open" class="mt-3 rounded-card-tight border border-line p-3">
      <div class="flex items-center justify-between gap-2 mb-2">
        <span class="text-[11px] font-mono uppercase tracking-mono text-mute">Pair with an activity</span>
        <button type="button" class="text-[12px] text-mute hover:text-ink rounded focus-coral" aria-label="Close" @click="picker.open = false">✕</button>
      </div>
      <p v-if="picker.loading" class="text-[12px] text-mute">Loading…</p>
      <p v-else-if="picker.error" class="text-[12px] text-danger">{{ picker.error }}</p>
      <p v-else-if="!picker.items.length" class="text-[12px] text-mute">No synced activities within a day of this session.</p>
      <ul v-else class="divide-y divide-line">
        <li v-for="c in picker.items" :key="c.externalId">
          <button
            type="button"
            class="w-full flex items-center gap-2 py-2 text-left hover:bg-bg rounded transition focus-coral disabled:opacity-50"
            :disabled="c.externalId === match?.primary?.externalId"
            @click="pick(c.externalId)"
          >
            <span class="w-1.5 h-1.5 rounded-full shrink-0" :style="{ background: sportColor(c.sport) }" aria-hidden="true" />
            <span class="min-w-0 flex-1">
              <span class="block text-[12.5px] truncate">{{ c.title }}</span>
              <span v-if="c.pairedWith" class="block text-[11px] text-mute-2 truncate">Now paired with {{ c.pairedWith }}</span>
            </span>
            <span class="text-[11px] font-mono text-mute tnum shrink-0">{{ fmtDay(c.date) }} · {{ fmtMinutes(c.durationMin) }}</span>
          </button>
        </li>
      </ul>
    </div>

    <!-- Uncertain pairing -->
    <div v-if="reviewMatch && match?.primary" class="mt-3 rounded-card-tight border border-warn/40 bg-warn-soft/60 p-3">
      <p class="text-[12.5px] text-ink-2 leading-snug">
        Was <span class="font-semibold">{{ match.primary.title || 'this workout' }}</span> ({{ fmtMinutes(match.primary.durationMin) }}) this session?
      </p>
      <div class="mt-2 flex items-center gap-2">
        <button type="button" class="rounded-full bg-ink text-bg px-3 py-1 text-[12px] font-semibold hover:opacity-90 transition focus-coral" @click="emit('accept-match')">Yes</button>
        <button type="button" class="px-2 py-1 text-[12px] text-mute hover:text-ink transition rounded focus-coral" @click="emit('reject-match')">No</button>
        <NuxtLink :to="`/activities/${match.primary.externalId}`" class="ml-auto text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink">View →</NuxtLink>
      </div>
    </div>

    <!-- Primary action -->
    <div v-if="upcoming && !done && session.type !== 'rest'" class="mt-3 flex items-center gap-2 flex-wrap">
      <button
        type="button"
        class="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold transition focus-coral disabled:opacity-60"
        :class="session.push && !session.push.stale ? 'border border-line text-mute hover:text-ink' : 'bg-ink text-bg hover:opacity-90'"
        :disabled="pushing"
        @click="emit('push')"
      >
        <svg viewBox="0 0 24 24" class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <rect x="6" y="6" width="12" height="12" rx="3" /><path d="M9 6V3h6v3M9 18v3h6v-3" />
        </svg>
        {{ pushLabel }}
      </button>
      <span v-if="session.push?.parseMismatch" class="text-[11px] text-warn">intervals.icu reads it differently. Check it in the builder.</span>
    </div>
    <FriendsTrainWithSheet v-if="trainWithOpen" :session="session" @close="trainWithOpen = false" />
  </article>
</template>

<style scoped>
.menu-item {
  @apply w-full text-left px-3 py-2 text-[12.5px] hover:bg-bg transition;
}
</style>

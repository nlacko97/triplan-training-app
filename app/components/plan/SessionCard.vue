<script setup lang="ts">
import type { ApiPlanSession, ApiSessionLogEntry, ApiSessionMatch } from '~~/shared/schemas/plan'
import { parseWorkout } from '~~/shared/workout/parse'
import { resolveWorkout } from '~~/shared/workout/resolve'

/**
 * Session card with Phase 4 controls. The "done / skipped" state and the kebab
 * menu both emit events upward — the page owns the state and the dialogs.
 *
 * Quick-mark: clicking the ✓ pill marks complete with default values (no RPE,
 * no actual duration). Clicking it again clears the log. For full detail the
 * user opens "Log details" from the menu.
 *
 * Reconciliation (`match`): when a synced intervals.icu workout has been paired
 * with this session, the card surfaces it directly — a confident match auto-
 * completes the session and shows the actual numbers; an uncertain match asks
 * the athlete to confirm. Manual logs always take precedence over the engine.
 */
const props = defineProps<{
  session: ApiPlanSession
  log: ApiSessionLogEntry | null
  match?: ApiSessionMatch | null
  pushing?: boolean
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
}>()

const matchPrimary = computed(() => props.match?.primary ?? null)

/** A confident pairing (engine auto-matched, or the athlete accepted a review). */
const isConfirmedMatch = computed(
  () =>
    !!matchPrimary.value &&
    (props.match?.status === 'matched_auto' || props.match?.status === 'manual_locked'),
)
/** An uncertain pairing the athlete should confirm or reject. */
const isReviewMatch = computed(
  () => props.match?.status === 'matched_review' && !!matchPrimary.value,
)
/** Confirmed by the engine but not yet manually logged — counts as done. */
const isAutoCompleted = computed(() => isConfirmedMatch.value && !props.log)

const matchConfidencePct = computed(() =>
  props.match?.confidence != null ? Math.round(props.match.confidence * 100) : null,
)

const matchTitle = computed(() => {
  const p = props.match?.primary
  const s = props.match?.secondary
  if (!p) return ''
  return s ? `${p.title || 'Bike'} + ${s.title || 'Run'}` : p.title || 'Workout'
})

const actualStats = computed(() => {
  const p = props.match?.primary
  if (!p) return [] as Array<{ label: string; value: string }>
  const s = props.match?.secondary
  const dur = (p.durationMin ?? 0) + (s?.durationMin ?? 0)
  const dist = (p.distanceKm ?? 0) + (s?.distanceKm ?? 0)
  const load = (p.trainingLoad ?? 0) + (s?.trainingLoad ?? 0)
  const out: Array<{ label: string; value: string }> = []
  if (dur > 0) out.push({ label: 'Time', value: `${Math.round(dur)} min` })
  if (dist > 0) out.push({ label: 'Dist', value: `${Math.round(dist * 10) / 10} km` })
  if (p.avgHr) out.push({ label: 'HR', value: `${p.avgHr}` })
  if (p.avgPower) out.push({ label: 'Power', value: `${p.avgPower} W` })
  if (load > 0) out.push({ label: 'Load', value: `${Math.round(load)}` })
  return out
})

const activityHref = computed(() =>
  matchPrimary.value ? `/activities/${matchPrimary.value.externalId}` : '#',
)

/** Border / "done" affordance reflects manual logs first, then a confident
 *  synced match. The manual Done/Skip pills stay bound to `log` only so tapping
 *  them remains an explicit action. */
const effectiveStatus = computed<'completed' | 'skipped' | null>(() => {
  if (props.log?.status) return props.log.status
  if (isConfirmedMatch.value) return 'completed'
  return null
})

// Rest days have nothing to send; everything else can go to intervals.icu.
const canPush = computed(() => props.session.type !== 'rest')

// The workout builder handles run and bike (bricks open as their bike leg).
const canBuild = computed(() => ['run', 'bike', 'brick'].includes(props.session.type))

/** Sessions written in the builder render their own text-based profile. */
const { settings: workoutSettings } = useWorkoutSettings()
const textWorkout = computed(() => {
  const text = props.session.target?.workoutText
  if (!text?.trim()) return null
  const sport = props.session.type === 'run' ? 'run' : 'bike'
  const doc = parseWorkout(text, { sport, zoneCounts: workoutSettings.value?.zoneCounts[sport] }).doc
  return resolveWorkout(doc, sport, workoutSettings.value?.settings[sport] ?? {})
})

const accent = computed(() => sportColor(props.session.type))

const targetEntries = computed(() => {
  const t = props.session.target ?? {}
  const out: Array<{ key: string; label: string; value: string }> = []
  if (t.zone) out.push({ key: 'zone', label: 'Zone', value: t.zone })
  if (typeof t.rpe === 'number') out.push({ key: 'rpe', label: 'RPE', value: String(t.rpe) })
  if (t.pacePerKm) out.push({ key: 'pace', label: 'Pace', value: t.pacePerKm })
  if (t.power) out.push({ key: 'power', label: 'Power', value: t.power })
  if (t.heartRate) out.push({ key: 'hr', label: 'HR', value: t.heartRate })
  if (typeof t.distanceKm === 'number')
    out.push({ key: 'distance', label: 'Distance', value: `${t.distanceKm} km` })
  return out
})

// "Train with a friend…" opens the shared-session sheet prefilled from this session.
const canTrainWith = computed(() => ['run', 'bike', 'swim'].includes(props.session.type))
const trainWithOpen = ref(false)

const menuOpen = ref(false)
function toggleMenu() {
  menuOpen.value = !menuOpen.value
}
function closeMenu() {
  menuOpen.value = false
}
function onQuick(status: 'completed' | 'skipped') {
  if (props.log?.status === status) {
    emit('clear-log')
  } else {
    emit('quick-mark', status)
  }
}
</script>

<template>
  <article
    class="bg-card border rounded-card-tight p-4 relative overflow-hidden transition"
    :class="effectiveStatus === 'completed' ? 'border-positive/40' : effectiveStatus === 'skipped' ? 'border-warn/40' : 'border-line'"
  >
    <div class="absolute left-0 top-0 bottom-0 w-1" :style="{ background: accent }" />
    <div class="pl-2">
      <div class="flex items-start justify-between gap-3 mb-2">
        <div class="min-w-0">
          <div class="flex items-center gap-2 mb-1 flex-wrap">
            <span
              class="text-[11px] font-mono uppercase tracking-mono font-semibold"
              :style="{ color: accent }"
            >
              {{ session.type }}
            </span>
            <span v-if="session.durationMin" class="text-[11px] font-mono uppercase tracking-mono text-mute-2">
              · {{ session.durationMin }} min
            </span>
            <UiChipLabel
              v-if="session.source === 'custom'"
              tone="ink"
              class="!text-[11px] !py-0.5 !px-1.5"
            >
              Custom
            </UiChipLabel>
            <UiChipLabel
              v-else-if="session.overridden"
              tone="accent"
              class="!text-[11px] !py-0.5 !px-1.5"
            >
              Edited
            </UiChipLabel>
            <UiChipLabel
              v-if="log?.status === 'completed'"
              tone="positive"
              dot
              class="!text-[11px] !py-0.5 !px-1.5"
            >
              Done
              <span v-if="log?.rpe" class="ml-1 font-bold">RPE {{ log.rpe }}</span>
            </UiChipLabel>
            <UiChipLabel
              v-else-if="log?.status === 'skipped'"
              tone="warn"
              class="!text-[11px] !py-0.5 !px-1.5"
            >
              Skipped
            </UiChipLabel>
            <UiChipLabel
              v-if="isAutoCompleted"
              tone="positive"
              dot
              class="!text-[11px] !py-0.5 !px-1.5"
            >
              Synced
            </UiChipLabel>
            <UiChipLabel
              v-if="session.push && !session.push.stale && !session.push.parseMismatch"
              tone="ink"
              class="!text-[11px] !py-0.5 !px-1.5"
              :title="`Pushed ${new Date(session.push.pushedAt).toLocaleString('en-GB')}`"
            >
              On intervals
            </UiChipLabel>
            <UiChipLabel
              v-else-if="session.push"
              tone="warn"
              class="!text-[11px] !py-0.5 !px-1.5"
              :title="session.push.stale ? 'Changed since it was pushed. Push again to update your watch.' : 'intervals.icu read this workout differently from the preview.'"
            >
              {{ session.push.stale ? 'Push outdated' : 'Check on intervals' }}
            </UiChipLabel>
          </div>
          <h4 class="font-display font-bold text-[15px] leading-tight">{{ session.title }}</h4>
          <FriendsPartnerAvatars v-if="session.target?.sharedSessionId" :shared-session-id="session.target.sharedSessionId" class="mt-1" />
        </div>

        <!-- Kebab menu -->
        <div class="relative shrink-0">
          <button
            type="button"
            class="w-7 h-7 rounded-full hover:bg-bg text-mute-2 hover:text-ink transition flex items-center justify-center"
            :aria-label="`Actions for ${session.title}`"
            aria-haspopup="menu"
            :aria-expanded="menuOpen"
            @click="toggleMenu"
            @keydown.escape="closeMenu"
          >
            <svg viewBox="0 0 24 24" class="w-4 h-4" fill="currentColor" aria-hidden="true">
              <circle cx="5" cy="12" r="1.6" />
              <circle cx="12" cy="12" r="1.6" />
              <circle cx="19" cy="12" r="1.6" />
            </svg>
          </button>
          <div
            v-if="menuOpen"
            role="menu"
            class="absolute right-0 top-9 z-10 w-44 bg-card border border-line rounded-card-tight shadow-lg overflow-hidden"
            @click="closeMenu"
            @keydown.escape="closeMenu"
          >
            <button
              type="button"
              role="menuitem"
              class="w-full text-left px-3 py-2 text-[12px] hover:bg-bg transition"
              @click="emit('open-log')"
            >
              {{ log ? 'Edit completion' : 'Log details' }}
            </button>
            <button
              type="button"
              role="menuitem"
              class="w-full text-left px-3 py-2 text-[12px] hover:bg-bg transition"
              @click="emit('open-edit')"
            >
              Edit session
            </button>
            <NuxtLink
              v-if="canBuild"
              :to="`/workouts/session/${session.id}`"
              role="menuitem"
              class="block w-full text-left px-3 py-2 text-[12px] hover:bg-bg transition"
            >
              Edit workout
            </NuxtLink>
            <button
              v-if="canTrainWith"
              type="button"
              role="menuitem"
              class="w-full text-left px-3 py-2 text-[12px] hover:bg-bg transition"
              @click="trainWithOpen = true"
            >
              Train with a friend…
            </button>
            <button
              v-if="canPush"
              type="button"
              role="menuitem"
              class="w-full text-left px-3 py-2 text-[12px] hover:bg-bg transition disabled:opacity-50"
              :disabled="pushing"
              @click="emit('push')"
            >
              {{ pushing ? 'Pushing…' : session.push && !session.push.stale ? 'Push again' : 'Push to intervals.icu' }}
            </button>
            <button
              type="button"
              role="menuitem"
              class="w-full text-left px-3 py-2 text-[12px] text-danger hover:bg-bg transition"
              @click="emit('delete')"
            >
              {{ session.source === 'custom' ? 'Delete' : 'Remove from plan' }}
            </button>
          </div>
        </div>
      </div>

      <p
        v-if="session.description"
        class="text-[12.5px] leading-relaxed text-mute mt-2 whitespace-pre-line"
      >
        {{ session.description }}
      </p>

      <div v-if="targetEntries.length" class="flex flex-wrap gap-1.5 mt-3">
        <span
          v-for="t in targetEntries"
          :key="t.key"
          class="text-[11px] font-mono uppercase tracking-mono bg-bg border border-line rounded-full px-2.5 py-1"
        >
          <span class="text-mute-2">{{ t.label }}:</span>
          <span class="text-ink ml-1 font-semibold">{{ t.value }}</span>
        </span>
      </div>

      <!-- Builder workouts: their own profile, straight from the text -->
      <NuxtLink
        v-if="textWorkout"
        :to="`/workouts/session/${session.id}`"
        class="block mt-3"
        :aria-label="`Edit workout ${session.title}`"
      >
        <WorkoutChart :timeline="textWorkout.timeline" compact />
      </NuxtLink>
      <!-- Visual workout structure (compact timeline) -->
      <div
        v-else-if="session.durationMin && session.type !== 'rest' && session.type !== 'strength'"
        class="mt-3"
      >
        <PlanStructuredWorkout
          variant="compact"
          :session-type="session.type"
          :duration-min="session.durationMin"
          :target="session.target"
        />
      </div>

      <p
        v-if="session.target?.notes"
        class="text-[11.5px] text-mute mt-2 leading-relaxed"
      >
        {{ session.target.notes }}
      </p>

      <!-- Log notes excerpt -->
      <p
        v-if="log?.notes"
        class="text-[11.5px] text-mute mt-2.5 leading-relaxed italic border-l-2 border-line pl-2.5"
      >
        “{{ log.notes }}”
      </p>

      <!-- Reconciliation: confirmed synced workout -->
      <div
        v-if="isConfirmedMatch"
        class="mt-3 rounded-card-tight border border-positive/30 bg-positive/5 p-3"
      >
        <div class="flex items-center justify-between gap-2 mb-2">
          <div class="flex items-center gap-1.5 min-w-0">
            <span class="text-[11px] font-mono uppercase tracking-mono text-positive font-semibold shrink-0">
              ✓ Synced
            </span>
            <span class="text-[12px] text-ink-2 truncate">{{ matchTitle }}</span>
          </div>
          <NuxtLink
            :to="activityHref"
            class="text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink transition shrink-0"
          >
            View →
          </NuxtLink>
        </div>
        <div v-if="actualStats.length" class="flex flex-wrap gap-1.5">
          <span
            v-for="st in actualStats"
            :key="st.label"
            class="text-[11px] font-mono bg-card border border-line rounded-full px-2 py-0.5"
          >
            <span class="text-mute-2">{{ st.label }}:</span>
            <span class="text-ink ml-1 font-semibold">{{ st.value }}</span>
          </span>
        </div>
        <p v-if="isAutoCompleted" class="text-[11px] text-mute mt-2 leading-snug">
          Auto-logged from your synced workout<span v-if="matchConfidencePct"> · {{ matchConfidencePct }}% match</span>.
          Open “Details” to add RPE or notes.
        </p>
      </div>

      <!-- Reconciliation: uncertain match needs a yes/no -->
      <div
        v-else-if="isReviewMatch"
        class="mt-3 rounded-card-tight border border-warn/40 bg-warn/5 p-3"
      >
        <div class="flex items-center gap-1.5 mb-1">
          <span class="text-[11px] font-mono uppercase tracking-mono text-warn font-semibold">
            ? Possible match
          </span>
          <span v-if="matchConfidencePct" class="text-[11px] font-mono text-mute-2">
            {{ matchConfidencePct }}%
          </span>
        </div>
        <p class="text-[12px] text-ink-2 leading-snug mb-2">
          Did you do this as <span class="font-semibold">{{ matchTitle }}</span>?
        </p>
        <div v-if="actualStats.length" class="flex flex-wrap gap-1.5 mb-2.5">
          <span
            v-for="st in actualStats"
            :key="st.label"
            class="text-[11px] font-mono bg-card border border-line rounded-full px-2 py-0.5"
          >
            <span class="text-mute-2">{{ st.label }}:</span>
            <span class="text-ink ml-1 font-semibold">{{ st.value }}</span>
          </span>
        </div>
        <div class="flex items-center gap-1.5">
          <button
            type="button"
            class="flex-1 py-1.5 rounded text-[11px] font-mono uppercase tracking-mono font-medium border border-positive bg-positive text-bg hover:opacity-90 transition"
            @click="emit('accept-match')"
          >
            Yes, log it
          </button>
          <button
            type="button"
            class="flex-1 py-1.5 rounded text-[11px] font-mono uppercase tracking-mono font-medium border border-line text-mute hover:border-warn hover:text-warn transition"
            @click="emit('reject-match')"
          >
            Not this one
          </button>
          <NuxtLink
            :to="activityHref"
            class="px-3 py-1.5 rounded text-[11px] font-mono uppercase tracking-mono border border-line text-mute hover:text-ink hover:border-ink transition"
          >
            View
          </NuxtLink>
        </div>
      </div>

      <!-- Quick actions -->
      <div class="flex items-center gap-1.5 mt-3 pt-3 border-t border-line">
        <button
          type="button"
          class="flex-1 py-1.5 rounded text-[11px] font-mono uppercase tracking-mono font-medium border transition"
          :class="log?.status === 'completed' ? 'bg-positive text-bg border-positive' : 'bg-bg border-line text-mute hover:border-positive hover:text-positive'"
          @click="onQuick('completed')"
        >
          ✓ Done
        </button>
        <button
          type="button"
          class="flex-1 py-1.5 rounded text-[11px] font-mono uppercase tracking-mono font-medium border transition"
          :class="log?.status === 'skipped' ? 'bg-warn text-bg border-warn' : 'bg-bg border-line text-mute hover:border-warn hover:text-warn'"
          @click="onQuick('skipped')"
        >
          ✕ Skip
        </button>
        <button
          type="button"
          class="px-3 py-1.5 rounded text-[11px] font-mono uppercase tracking-mono border border-line text-mute hover:text-ink hover:border-ink transition"
          @click="emit('open-log')"
        >
          Details
        </button>
      </div>
    </div>
    <FriendsTrainWithSheet v-if="trainWithOpen" :session="session" @close="trainWithOpen = false" />
  </article>
</template>

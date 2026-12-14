<script setup lang="ts">
/**
 * Activity detail — an analysis document, not a dashboard:
 *
 *   1. Hero      what it was + a deterministic one-line verdict + the numbers
 *                that matter for this sport + planned-vs-done
 *   2. Canvas    one synchronised surface: stacked telemetry, route map,
 *                replay transport, ghost compare (client-only, lazy streams)
 *   3. Plan      linked planned workout + plan-vs-actual steps (run / bike)
 *   4. Laps      intervals / laps / km splits; selecting a row zooms the canvas
 *   5. Analysis  scannable insights: zones, peaks, durability, details, load, effort
 *   6. Notes + provenance + delete
 *
 * Paces everywhere are MOVING paces; elapsed and stopped time are shown next
 * to moving time where they differ.
 */
import type { ActivityDetailResponse, StreamsResponse } from '~~/server/services/replay/types'
import {
  buildVerdict,
  detectWork,
  summarizeReps,
  type Verdict,
} from '~~/server/services/replay/analysis'
import type { Track } from '~~/server/services/replay/align'
import type { LapSelection } from '~/components/activity/Laps.vue'
import type { ApiLinkedPlanned } from '~~/shared/schemas/workouts'

definePageMeta({ middleware: 'auth' })

const route = useRoute()
const api = useApi()
const { confirm } = useConfirm()
const externalId = computed(() => String(route.params.id))

// lazy: navigation shows the page at once (skeleton) and the activity fills in.
// Cached + lazy: navigation shows the page at once (last copy of this activity, else a skeleton).
const { data, error: fetchError, refresh: refreshActivity } = useCachedAsyncData(
  `activity-${externalId.value}`,
  () => api<ActivityDetailResponse>(`/api/activities/${externalId.value}`),
)
const activity = computed(() => data.value?.activity ?? null)
const extras = computed(() => data.value?.extras ?? null)
const planMatch = computed(() => data.value?.planMatch ?? null)
const trackSession = computed(() => data.value?.trackSession ?? null)
/** A new lane changes the distance, paces, laps and splits: reload both. */
async function onTrackChanged() {
  await Promise.all([refreshActivity(), refreshStreams()])
}

useHead({ title: () => (activity.value ? `${activity.value.title} · TriPlan` : 'Activity · TriPlan') })

// Strength / manual sessions have no streams worth fetching.
const wantsStreams = computed(() => !!activity.value && activity.value.sport !== 'strength')
const {
  data: streamsData,
  status: streamsStatus,
  error: streamsError,
  refresh: refreshStreams,
} = await useAsyncData(
  `streams-${externalId.value}`,
  () => (wantsStreams.value ? api<StreamsResponse>(`/api/activities/${externalId.value}/streams`) : Promise.resolve(null)),
  // The activity loads lazily too: fetch the streams once it says they are worth it.
  { lazy: true, server: false, watch: [wantsStreams] },
)
const streams = computed(() => streamsData.value ?? null)
// `server: false` leaves status 'idle' during SSR; count it as loading so the
// server and first client render agree.
const streamsLoading = computed(() => wantsStreams.value && (streamsStatus.value === 'pending' || streamsStatus.value === 'idle'))
const hasStreams = computed(() => !streamsError.value && !!streams.value && streams.value.time.length > 1)

// ── thresholds ───────────────────────────────────────────────────────────
const ftp = computed(() => activity.value?.ftpAtTime ?? streams.value?.zones.ftp ?? null)
const thresholdSpeed = computed(() => {
  const x = extras.value?.thresholdSpeed
  if (x) return x
  const p = streams.value?.zones.thresholdPace
  return activity.value?.sport === 'run' && p ? 1000 / p : null
})
/** Run cadence arrives per foot from most devices — show steps per minute. */
const cadenceScale = computed(() => {
  const a = activity.value
  return a?.sport === 'run' && a.avgCadence && a.avgCadence < 120 ? 2 : 1
})

// ── laps, work detection, reps ───────────────────────────────────────────
const laps = computed(() => (hasStreams.value ? streams.value!.laps : []))
const detection = computed(() => (activity.value ? detectWork(laps.value, activity.value.sport) : { work: [], structured: false, method: 'none' as const }))
// Only structured sessions get work/rest semantics (shading, filters, rep summary).
const workSet = computed(() => new Set(detection.value.structured ? detection.value.work : []))
const reps = computed(() =>
  activity.value && detection.value.structured
    ? summarizeReps(laps.value, detection.value.work, activity.value.sport, { ftp: ftp.value, thresholdSpeed: thresholdSpeed.value })
    : null,
)

// ── verdict ──────────────────────────────────────────────────────────────
const zoneSecondsForVerdict = computed(() => {
  const a = activity.value
  if (!a) return null
  const pz = a.powerZoneTimesSec?.filter((z) => /^Z\d$/.test(z.id)).map((z) => z.secs)
  if (a.sport === 'bike' && pz?.length) return pz
  return a.hrZoneTimesSec ?? a.paceZoneTimesSec ?? null
})
/** Lap structure can change the verdict, so wait for streams when laps exist. */
const verdictNeedsLaps = computed(() => wantsStreams.value && (extras.value?.lapCount ?? 0) > 1)
const verdict = computed<Verdict | null>(() => {
  const a = activity.value
  if (!a) return null
  if (verdictNeedsLaps.value && streamsLoading.value) return null
  const moving = a.movingTimeSec ?? a.durationSec
  return buildVerdict({
    sport: a.sport,
    title: a.title,
    movingSec: moving,
    distanceM: a.distanceM,
    intensity: a.intensity,
    np: a.weightedAvgPower,
    ftp: ftp.value,
    avgSpeed: a.distanceM && moving ? a.distanceM / moving : null,
    thresholdSpeed: thresholdSpeed.value,
    decoupling: a.decoupling,
    variabilityIndex: extras.value?.variabilityIndex ?? null,
    isRace: !!a.isRace,
    rpe: a.perceivedExertion,
    zoneSeconds: zoneSecondsForVerdict.value,
    reps: reps.value,
    structured: detection.value.structured,
  })
})

// ── playhead + selection ─────────────────────────────────────────────────
const track = computed<Track | null>(() =>
  hasStreams.value ? { time: streams.value!.time, distance: streams.value!.distance } : null,
)
const ph = usePlayhead(track)
const activeLap = computed(() => {
  const t = ph.cursorT.value
  if (t === null || !laps.value.length) return null
  const i = laps.value.findIndex((l) => t >= l.start && t < l.end)
  return i >= 0 ? i : null
})
const selection = ref<LapSelection | null>(null)
const canvasEl = ref<HTMLElement | null>(null)
function onSelect(sel: LapSelection | null) {
  selection.value = sel
  if (sel && track.value) {
    ph.pause()
    ph.seek(sel.start)
    // On narrow screens the canvas is above the fold — bring it back into view.
    const el = canvasEl.value
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
}

// ── linked planned workout ───────────────────────────────────────────────
const canLink = computed(() => activity.value?.sport === 'run' || activity.value?.sport === 'bike')
const { data: plannedData } = useCachedAsyncData(
  `planned-${externalId.value}`,
  () => (canLink.value ? api<ApiLinkedPlanned | null>(`/api/activities/${externalId.value}/planned`) : Promise.resolve(null)),
  { watch: [canLink] },
)
const planned = ref<ApiLinkedPlanned | null>(plannedData.value ?? null)
watch(plannedData, (v) => (planned.value = v ?? null))

// ── postcard ─────────────────────────────────────────────────────────────
const postcardOpen = ref(false)

// ── delete ───────────────────────────────────────────────────────────────
const deleting = ref(false)
async function onDelete() {
  if (!activity.value) return
  const ok = await confirm({
    title: 'Delete this workout?',
    message: `“${activity.value.title}” will be removed from TriPlan. It stays on intervals.icu and won't come back on the next sync.`,
    confirmLabel: 'Delete workout',
    tone: 'danger',
  })
  if (!ok) return
  deleting.value = true
  try {
    await api(`/api/activities/${externalId.value}`, { method: 'DELETE' })
    await navigateTo('/activities')
  } finally {
    deleting.value = false
  }
}

// ── footer details ───────────────────────────────────────────────────────
const details = computed(() => {
  const a = activity.value
  const e = extras.value
  if (!a || !e) return []
  // Elevation, temperature, energy etc. live in the Details card; this is provenance.
  const out: { label: string; value: string }[] = []
  if (e.coastingSec && a.sport === 'bike') out.push({ label: 'Coasting', value: `${Math.round(e.coastingSec / 60)} min` })
  if (a.device) out.push({ label: 'Device', value: a.device })
  if (e.powerMeter) out.push({ label: 'Power meter', value: e.powerMeter })
  out.push({ label: 'Source', value: `${a.sourceApp ?? 'intervals.icu'} · ${a.externalId}` })
  return out
})
</script>

<template>
  <div class="pb-10">
    <nav class="mb-6 mt-4 flex items-center justify-between" aria-label="Activity">
      <NuxtLink to="/activities" class="inline-flex items-center gap-1.5 rounded-full py-1 pr-2 text-[11px] font-mono uppercase tracking-mono text-mute transition hover:text-ink focus-coral">
        <svg viewBox="0 0 24 24" class="h-3.5 w-3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
        Activities
      </NuxtLink>
      <button
        v-if="activity && extras"
        type="button"
        class="inline-flex items-center gap-1.5 rounded-full border border-line px-3.5 py-1.5 text-[11px] font-mono uppercase tracking-mono text-ink transition hover:border-ink focus-coral"
        @click="postcardOpen = true"
      >
        <svg viewBox="0 0 24 24" class="h-3.5 w-3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="2.5" width="14" height="19" rx="2.5" /><path d="m8 15 2.5-3 2 2 3-4" /></svg>
        Postcard
      </button>
    </nav>

    <ClientOnly>
      <Teleport to="body">
        <PostcardSheet
          v-if="postcardOpen && activity && extras"
          :activity="activity"
          :extras="extras"
          :verdict="verdict"
          :laps="laps"
          :work="workSet"
          :structured="detection.structured"
          :streams="streams"
          :ftp="ftp"
          :threshold-speed="thresholdSpeed"
          :cadence-scale="cadenceScale"
          @close="postcardOpen = false"
        />
      </Teleport>
    </ClientOnly>

    <div v-if="fetchError" class="rounded-card border border-line bg-card p-6">
      <UiChipLabel tone="warn" class="mb-3">Activity not found</UiChipLabel>
      <p class="text-[13px] leading-relaxed text-mute">
        This activity isn't in your synced data (or was deleted). Try
        <NuxtLink to="/settings/integrations" class="text-accent hover:underline">running a sync</NuxtLink>.
      </p>
    </div>

    <article v-else-if="activity && extras" class="stagger space-y-10 md:space-y-14">
      <!-- 1 · Hero -->
      <ActivityHero
        :activity="activity"
        :extras="extras"
        :verdict="verdict"
        :plan="planMatch"
        :cadence-scale="cadenceScale"
      />

      <!-- Track run: laps × lane, not the watch's GPS distance -->
      <ActivityTrackSession v-if="trackSession" :activity-id="externalId" :summary="trackSession" @changed="onTrackChanged" />

      <!-- Friends' reactions (renders nothing without any) -->
      <FriendsReactionsRow :external-id="externalId" />
      <FriendsTogetherRow :external-id="externalId" :sport="activity?.sport" />

      <!-- Coach debrief + "how did it feel?" -->
      <ActivityDebrief :external-id="externalId" />

      <!-- 2 · Canvas -->
      <div v-if="wantsStreams" ref="canvasEl" class="scroll-mt-4">
        <ClientOnly>
          <ActivityCanvas
            v-if="hasStreams && track"
            :activity-id="externalId"
            :sport="activity.sport"
            :streams="streams!"
            :track="track"
            :ph="ph"
            :laps="laps"
            :work="workSet"
            :selected="selection"
            :active-lap="activeLap"
            @clear-selection="selection = null"
          />
          <div v-else-if="!streamsLoading" class="rounded-card border border-dashed border-line px-5 py-8 text-center text-[12px] font-mono text-mute">
            No stream data for this activity — telemetry and laps are unavailable.
          </div>
          <UiSkeleton v-else :tight="false" class="h-[460px]" aria-label="Loading telemetry" />
          <template #fallback>
            <UiSkeleton :tight="false" class="h-[460px]" aria-label="Loading telemetry" />
          </template>
        </ClientOnly>
      </div>

      <!-- 3 · Planned workout + plan vs actual -->
      <div v-if="canLink" class="space-y-6">
        <ActivityPlannedLink :activity-id="externalId" :planned="planned" @changed="planned = $event" />
        <ClientOnly>
          <ActivityPlanVsActual
            v-if="planned && hasStreams"
            :key="planned.link.plannedExternalId"
            :sport="activity.sport"
            :laps="laps"
            :planned="planned"
            @select="onSelect"
          />
        </ClientOnly>
      </div>

      <!-- 4 · Laps -->
      <ClientOnly>
        <ActivityLaps
          v-if="hasStreams && (laps.length > 1 || streams!.splits.length > 1)"
          :sport="activity.sport"
          :laps="laps"
          :splits="streams!.splits"
          :split-dist-m="streams!.splitDistM"
          :work="workSet"
          :structured="detection.structured"
          :reps="reps"
          :ftp="ftp"
          :selected-key="selection?.key ?? null"
          :active-lap="activeLap"
          :device-lap-count="extras.lapCount"
          @select="onSelect"
        />
      </ClientOnly>

      <!-- 5 · Analysis -->
      <section aria-labelledby="analysis-h">
        <h2 id="analysis-h" class="mb-4 font-display text-[22px] font-extrabold leading-none tracking-tight md:text-[26px]">Analysis</h2>
        <div class="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          <ActivityInsightZones v-if="activity.sport !== 'strength'" :activity="activity" :extras="extras" :ftp="ftp" :pace-zones="streams?.paceZones ?? null" :hr-zones="streamsLoading ? undefined : (streams?.hrZones ?? null)" />
          <ClientOnly>
            <ActivityInsightPeaks
              v-if="hasStreams"
              :sport="activity.sport"
              :peaks="streams!.peaks"
              :ftp="ftp"
              :threshold-speed="thresholdSpeed"
              :extras="extras"
              :max-power="streams!.maxima?.power ?? null"
              :np="activity.weightedAvgPower"
              :avg-power="activity.avgPower"
            />
          </ClientOnly>
          <ClientOnly>
            <ActivityInsightDurability
              v-if="activity.sport === 'bike' || activity.sport === 'run'"
              :activity="activity"
              :extras="extras"
              :structured="detection.structured"
            />
          </ClientOnly>
          <ClientOnly>
            <ActivityInsightForm v-if="activity.sport === 'run'" :activity="activity" />
          </ClientOnly>
          <ActivityInsightDetails :activity="activity" :extras="extras" :maxima="streams?.maxima ?? null" :cadence-scale="cadenceScale" />
          <ActivityInsightLoad :activity="activity" :extras="extras" />
          <ActivityInsightEffort :activity="activity" :kind="verdict?.kind ?? 'other'" />
        </div>
      </section>

      <!-- 6 · Notes + provenance -->
      <section v-if="activity.description" aria-labelledby="notes-h" class="max-w-3xl">
        <h2 id="notes-h" class="mb-3 text-[11px] font-mono uppercase tracking-mono text-mute">Notes</h2>
        <p class="whitespace-pre-line text-[14px] leading-relaxed text-ink-2">{{ activity.description }}</p>
      </section>

      <footer class="border-t border-line pt-5">
        <dl class="grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
          <div v-for="d in details" :key="d.label" class="min-w-0">
            <dt class="text-[11px] font-mono uppercase tracking-mono text-mute-2">{{ d.label }}</dt>
            <dd class="mt-0.5 break-words text-[12px] font-mono text-ink-2">{{ d.value }}</dd>
          </div>
        </dl>
        <div class="mt-6 flex justify-end">
          <button
            type="button"
            class="rounded-full border border-line px-4 py-2 text-[11px] font-mono uppercase tracking-mono text-danger transition hover:border-danger hover:bg-danger-soft disabled:opacity-50"
            :disabled="deleting"
            @click="onDelete"
          >
            {{ deleting ? 'Deleting…' : 'Delete workout' }}
          </button>
        </div>
      </footer>
    </article>

    <div v-else class="space-y-6" role="status" aria-label="Loading activity">
      <div class="space-y-3">
        <UiSkeleton class="h-3 w-40 rounded-full" />
        <UiSkeleton class="h-10 w-3/4 max-w-[520px]" />
      </div>
      <div class="grid grid-cols-2 md:grid-cols-4 gap-3">
        <UiSkeleton v-for="i in 4" :key="i" class="h-[76px]" />
      </div>
      <UiSkeleton :tight="false" class="h-[460px]" />
    </div>
  </div>
</template>

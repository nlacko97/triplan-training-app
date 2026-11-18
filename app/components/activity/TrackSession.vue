<script setup lang="ts">
/**
 * A run on a 400 m track (shared/track/fix.ts). Wrist GPS reads a track 5-15%
 * long, so the app counts laps around the oval and multiplies by the lane.
 * GPS can't tell lanes apart, so the athlete picks the lane they ran most
 * (remembered for next time), or keeps the watch's distance.
 */
import type { TrackSessionSummary } from '~~/shared/track/fix'

const props = defineProps<{ activityId: string; summary: TrackSessionSummary }>()
const emit = defineEmits<{ changed: [summary: TrackSessionSummary] }>()

const api = useApi()
const busy = ref<number | 'watch' | null>(null)
const error = ref<string | null>(null)
const LANES = [1, 2, 3, 4, 5, 6, 7, 8]

const km = (m: number | null) => (m === null ? '–' : `${(m / 1000).toFixed(2)} km`)
const laps = computed(() => (Math.round(props.summary.laps * 10) / 10).toLocaleString('en-GB'))
const usingWatch = computed(() => props.summary.status !== 'corrected')
const active = computed<number | 'watch'>(() => (usingWatch.value ? 'watch' : props.summary.lane))

const chip = computed(() => {
  switch (props.summary.status) {
    case 'corrected':
      return { tone: 'positive' as const, text: 'Distance corrected' }
    case 'device':
      return { tone: 'ink' as const, text: 'Track mode' }
    default:
      return { tone: 'mute' as const, text: 'Watch distance' }
  }
})

async function pick(lane: number | 'watch') {
  if (busy.value !== null || lane === active.value) return
  busy.value = lane
  error.value = null
  try {
    emit('changed', await api<TrackSessionSummary>(`/api/activities/${props.activityId}/track`, { method: 'PUT', body: { lane } }))
  } catch (e) {
    const err = e as { data?: { statusMessage?: string }; message?: string }
    error.value = err?.data?.statusMessage || err?.message || 'Something went wrong'
  } finally {
    busy.value = null
  }
}
</script>

<template>
  <section class="rounded-card border border-line bg-card px-4 py-3" aria-label="Track session">
    <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
      <div class="text-[10px] font-mono uppercase tracking-mono text-mute-2">Track session</div>
      <UiChipLabel :tone="chip.tone">{{ chip.text }}</UiChipLabel>
    </div>

    <p class="mt-1.5 text-[13px] leading-snug text-ink">
      <template v-if="summary.status === 'device'">
        Your watch's track mode counted {{ laps }} laps in lane {{ summary.lane }}, so its distance ({{ km(summary.watchM) }}) is used.
      </template>
      <template v-else-if="summary.status === 'corrected'">
        {{ laps }} laps in lane {{ summary.lane }}: <strong class="font-semibold">{{ km(summary.correctedM) }}</strong>.
        Your watch measured {{ km(summary.watchM) }}; wrist GPS reads a track long, so paces and laps use the lap count.
      </template>
      <template v-else-if="summary.laneSource === 'watch'">
        Using your watch's distance ({{ km(summary.watchM) }}). {{ laps }} laps in lane {{ summary.lane }} would be {{ km(summary.correctedM) }}.
      </template>
      <template v-else>
        {{ laps }} laps in lane {{ summary.lane }} is {{ km(summary.correctedM) }}, close to your watch ({{ km(summary.watchM) }}), so the watch distance is kept.
      </template>
    </p>

    <template v-if="summary.status !== 'device'">
      <p class="mt-1 text-[12px] text-mute">
        <template v-if="summary.laneSource === 'default'">Lane {{ summary.lane }} is assumed. </template>Pick the lane you ran most; GPS can't tell lanes apart.
      </p>
      <div class="mt-2.5 flex flex-wrap items-center gap-1.5" role="group" aria-label="Lane">
        <button
          v-for="l in LANES"
          :key="l"
          type="button"
          class="h-8 w-8 rounded-full border text-[12px] font-mono transition focus-coral disabled:opacity-50"
          :class="active === l ? 'border-ink bg-ink text-bg' : 'border-line text-ink hover:border-ink'"
          :aria-pressed="active === l"
          :aria-label="`Lane ${l}`"
          :disabled="busy !== null"
          @click="pick(l)"
        >
          {{ l }}
        </button>
        <button
          type="button"
          class="h-8 rounded-full border px-3 text-[11px] font-mono uppercase tracking-mono transition focus-coral disabled:opacity-50"
          :class="active === 'watch' ? 'border-ink bg-ink text-bg' : 'border-line text-mute hover:border-ink hover:text-ink'"
          :aria-pressed="active === 'watch'"
          :disabled="busy !== null"
          @click="pick('watch')"
        >
          Watch
        </button>
      </div>
    </template>

    <p v-if="error" class="mt-2 text-[12px] text-danger" role="alert">{{ error }}</p>
  </section>
</template>

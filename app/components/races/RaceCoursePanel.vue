<script setup lang="ts">
import type { CourseProfile } from '~~/server/services/predictor/types'

/** GPX upload + summary for one leg (bike or run). */
const props = defineProps<{
  raceId: number
  leg: 'bike' | 'run'
  profile: CourseProfile
}>()
const emit = defineEmits<{ updated: [] }>()

const api = useApi()
const busy = ref(false)
const error = ref<string | null>(null)
const input = ref<HTMLInputElement | null>(null)

const sourceLabel = computed(() =>
  props.profile.source === 'gpx'
    ? 'GPX'
    : props.profile.source === 'synthetic'
      ? 'Estimated from activity gain'
      : props.profile.source === 'activity'
        ? 'Activity'
        : 'Flat fallback',
)

async function onFile(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0]
  if (!file) return
  error.value = null
  busy.value = true
  try {
    const gpx = await file.text()
    await api<{ ok?: boolean }>(`/api/races/${props.raceId}/course`, {
      method: 'POST',
      body: { leg: props.leg, gpx, fileName: file.name },
    })
    emit('updated')
  } catch (err) {
    const msg = (err as { statusMessage?: string; data?: { statusMessage?: string } })?.data?.statusMessage
    error.value = msg ?? (err instanceof Error ? err.message : 'Upload failed.')
  } finally {
    busy.value = false
    if (input.value) input.value.value = ''
  }
}

async function reset() {
  busy.value = true
  try {
    await api<{ ok: boolean }>(`/api/races/${props.raceId}/course`, {
      query: { leg: props.leg }, method: 'DELETE' })
    emit('updated')
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Reset failed.'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="flex flex-wrap items-center justify-between gap-3 text-[12.5px]">
    <div class="font-mono text-mute">
      {{ sourceLabel }} · {{ (profile.distanceM / 1000).toFixed(1) }} km · +{{ profile.gainM }} m / -{{ profile.lossM }} m
      <span v-if="profile.name"> · {{ profile.name }}</span>
    </div>
    <div class="flex items-center gap-3">
      <label
        class="text-[11px] font-mono uppercase tracking-mono cursor-pointer text-accent hover:text-ink transition"
        :class="{ 'opacity-50 pointer-events-none': busy }"
      >
        {{ profile.source === 'gpx' ? 'Replace GPX' : 'Upload GPX' }}
        <input ref="input" type="file" accept=".gpx,application/gpx+xml,text/xml" class="sr-only" @change="onFile" />
      </label>
      <button
        v-if="profile.source === 'gpx'"
        type="button"
        class="text-[11px] font-mono uppercase tracking-mono text-mute hover:text-warn transition"
        :disabled="busy"
        @click="reset"
      >
        Remove
      </button>
    </div>
    <p v-if="error" class="w-full text-[12px] text-warn font-mono">{{ error }}</p>
  </div>
</template>

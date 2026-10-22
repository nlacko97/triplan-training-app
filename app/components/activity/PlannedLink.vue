<script setup lang="ts">
/**
 * Which planned workout this activity was done from. Linked automatically
 * (intervals.icu's own pairing, else same day + sport + duration); here the
 * athlete can change or remove it, or pick one when nothing was linked.
 */
import type { ApiLinkCandidate, ApiLinkCandidates, ApiLinkedPlanned } from '~~/shared/schemas/workouts'

const props = defineProps<{
  activityId: string
  planned: ApiLinkedPlanned | null
}>()
const emit = defineEmits<{ changed: [planned: ApiLinkedPlanned | null] }>()

const api = useApi()
const open = ref(false)
const loading = ref(false)
const busy = ref<string | null>(null)
const error = ref<string | null>(null)
const candidates = ref<ApiLinkCandidate[]>([])

function errText(e: unknown): string {
  const err = e as { data?: { statusMessage?: string }; statusMessage?: string; message?: string }
  return err?.data?.statusMessage || err?.statusMessage || err?.message || 'Something went wrong'
}

async function toggle() {
  open.value = !open.value
  if (!open.value) return
  error.value = null
  loading.value = true
  try {
    candidates.value = (await api<ApiLinkCandidates>(`/api/activities/${props.activityId}/link-candidates`)).candidates
  } catch (e) {
    error.value = errText(e)
  } finally {
    loading.value = false
  }
}

async function pick(c: ApiLinkCandidate) {
  busy.value = c.key
  error.value = null
  try {
    const res = await api<ApiLinkedPlanned | null>(`/api/activities/${props.activityId}/link`, { method: 'PUT', body: c.input })
    open.value = false
    emit('changed', res)
  } catch (e) {
    error.value = errText(e)
  } finally {
    busy.value = null
  }
}

async function unlink() {
  busy.value = 'unlink'
  error.value = null
  try {
    await api(`/api/activities/${props.activityId}/link`, { method: 'DELETE' })
    open.value = false
    emit('changed', null)
  } catch (e) {
    error.value = errText(e)
  } finally {
    busy.value = null
  }
}

const sourceLabel = computed(() => {
  switch (props.planned?.link.source) {
    case 'paired':
      return 'Paired by intervals.icu'
    case 'matched':
      return 'Matched by day and duration'
    default:
      return 'Linked by you'
  }
})
const href = computed(() => {
  const l = props.planned?.link
  if (!l) return null
  if (l.planSessionId) return `/workouts/session/${l.planSessionId}`
  if (l.libraryWorkoutId) return `/workouts/${l.libraryWorkoutId}`
  return null
})
const groups = computed(() => {
  const label = { calendar: 'On your calendar that day', plan: 'In your plan that day', library: 'Workout library' } as const
  return (['calendar', 'plan', 'library'] as const)
    .map((g) => ({ g, label: label[g], items: candidates.value.filter((c) => c.group === g) }))
    .filter((x) => x.items.length)
})
</script>

<template>
  <div class="rounded-card border border-line bg-card px-4 py-3">
    <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div class="min-w-0">
        <template v-if="planned">
          <div class="text-[10px] font-mono uppercase tracking-mono text-mute-2">Planned workout</div>
          <div class="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <NuxtLink v-if="href" :to="href" class="truncate text-[14px] font-semibold text-ink hover:underline focus-coral">{{ planned.link.title }}</NuxtLink>
            <span v-else class="truncate text-[14px] font-semibold text-ink">{{ planned.link.title }}</span>
            <UiChipLabel :tone="planned.link.source === 'manual' ? 'ink' : 'positive'">{{ sourceLabel }}</UiChipLabel>
          </div>
        </template>
        <template v-else>
          <div class="text-[10px] font-mono uppercase tracking-mono text-mute-2">Planned workout</div>
          <p class="mt-0.5 text-[13px] text-mute">Not linked. Link one to see the laps against the planned steps.</p>
        </template>
      </div>
      <div class="flex gap-2">
        <button
          type="button"
          class="rounded-full border border-line px-3 py-1.5 text-[11px] font-mono uppercase tracking-mono text-ink transition hover:border-ink focus-coral"
          :aria-expanded="open"
          @click="toggle"
        >
          {{ planned ? 'Change' : 'Link a workout' }}
        </button>
        <button
          v-if="planned"
          type="button"
          class="rounded-full border border-line px-3 py-1.5 text-[11px] font-mono uppercase tracking-mono text-mute transition hover:text-danger focus-coral disabled:opacity-50"
          :disabled="busy === 'unlink'"
          @click="unlink"
        >
          Unlink
        </button>
      </div>
    </div>

    <p v-if="error" class="mt-2 text-[12px] text-danger" role="alert">{{ error }}</p>

    <div v-if="open" class="mt-3 border-t border-line pt-3">
      <p v-if="loading" class="text-[12px] font-mono text-mute">Loading…</p>
      <p v-else-if="!groups.length" class="text-[12px] text-mute">Nothing to link yet. Build a workout in the <NuxtLink to="/workouts" class="text-accent hover:underline">workout library</NuxtLink> first.</p>
      <div v-else class="space-y-3">
        <div v-for="grp in groups" :key="grp.g">
          <div class="mb-1 text-[10px] font-mono uppercase tracking-mono text-mute-2">{{ grp.label }}</div>
          <ul class="max-h-60 divide-y divide-line/70 overflow-y-auto rounded-card-tight border border-line">
            <li v-for="c in grp.items" :key="c.key">
              <button
                type="button"
                class="flex w-full items-center justify-between gap-3 px-3 py-2 text-left transition hover:bg-ink/[0.04] focus-coral disabled:opacity-50"
                :disabled="busy !== null"
                @click="pick(c)"
              >
                <span class="min-w-0">
                  <span class="block truncate text-[13px] font-semibold text-ink">{{ c.title }}</span>
                  <span class="block truncate text-[11px] font-mono text-mute">{{ c.sub }}</span>
                </span>
                <span class="shrink-0 text-[11px] font-mono uppercase tracking-mono text-mute">{{ busy === c.key ? '…' : 'Link' }}</span>
              </button>
            </li>
          </ul>
        </div>
      </div>
    </div>
  </div>
</template>

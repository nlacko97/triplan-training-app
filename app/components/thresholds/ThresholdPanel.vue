<script setup lang="ts">
import {
  METRIC_LABEL,
  ageText,
  confidenceTone,
  formatThreshold,
  type ThresholdSuggestion,
} from './format'

const emit = defineEmits<{ applied: [] }>()

const api = useApi()
// Cached across navigation: a return visit shows the last copy at once while it refreshes.
const suggestions = usePageCache<ThresholdSuggestion[]>('thresholds:suggestions', () => [])
const busyId = ref<number | null>(null)
const checking = ref(false)
const error = ref<string | null>(null)
const checked = ref(false)
const loaded = usePageCache('thresholds:loaded', () => false)

async function load() {
  try {
    const res = await api<{ suggestions: ThresholdSuggestion[] }>('/api/thresholds')
    suggestions.value = res.suggestions
  } catch {
    suggestions.value = []
  } finally {
    loaded.value = true
  }
}
// Never awaited: an awaited load here holds up navigation to the whole page.
load()

async function detect() {
  error.value = null
  checking.value = true
  try {
    const res = await api<{ suggestions: ThresholdSuggestion[]; connected: boolean }>('/api/thresholds/detect', {
      method: 'POST',
    })
    suggestions.value = res.suggestions
    checked.value = true
    if (!res.connected) error.value = 'Connect Garmin or intervals.icu to detect thresholds from your training.'
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : 'Detection failed.'
  } finally {
    checking.value = false
  }
}

async function resolve(s: ThresholdSuggestion, action: 'accept' | 'reject') {
  error.value = null
  busyId.value = s.id
  try {
    const url: string = `/api/thresholds/${s.id}/${action}`
    await (api as (r: string, o?: { method: 'POST' }) => Promise<unknown>)(url, { method: 'POST' })
    suggestions.value = suggestions.value.filter((x) => x.id !== s.id)
    if (action === 'accept') emit('applied')
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : `Could not ${action}.`
  } finally {
    busyId.value = null
  }
}

function delta(s: ThresholdSuggestion): string | null {
  if (s.currentValue === null) return null
  const d = s.proposedValue - s.currentValue
  const sign = d > 0 ? '+' : '−'
  const abs = Math.abs(d)
  if (s.metric === 'ftp') return `${sign}${Math.round(abs)} W`
  if (s.metric === 'lthr') return `${sign}${Math.round(abs)} bpm`
  return `${sign}${Math.round(abs)} s`
}
</script>

<template>
  <section class="mb-10">
    <div class="flex items-center justify-between mb-3">
      <UiMonoLabel>Detected thresholds</UiMonoLabel>
      <button
        type="button"
        class="text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink transition disabled:opacity-50"
        :disabled="checking"
        @click="detect"
      >
        {{ checking ? 'Checking…' : 'Check now' }}
      </button>
    </div>

    <UiSkeleton v-if="!loaded" :lines="1" class="max-w-[420px]" />
    <p v-else-if="!suggestions.length" class="text-[12.5px] text-mute-2 font-mono">
      {{ checked ? 'Your saved thresholds match your recent training.' : 'No threshold changes detected from your recent training.' }}
    </p>

    <div v-else class="space-y-3">
      <UiCard v-for="s in suggestions" :key="s.id" tight>
        <div class="flex items-start justify-between gap-3">
          <div class="font-display font-bold text-[18px]">{{ METRIC_LABEL[s.metric] }}</div>
          <UiChipLabel :tone="confidenceTone(s.confidence)" dot>{{ s.confidence }} confidence</UiChipLabel>
        </div>

        <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1 mt-2 font-mono">
          <span class="text-mute text-[15px]">{{ formatThreshold(s.metric, s.currentValue) }}</span>
          <span class="text-mute-2">→</span>
          <span class="text-[20px] font-bold">{{ formatThreshold(s.metric, s.proposedValue) }}</span>
          <span v-if="delta(s)" class="text-[12px] text-mute">{{ delta(s) }}</span>
        </div>
        <div v-if="ageText(s.evidence.storedAgeDays)" class="text-[11px] text-mute-2 font-mono mt-1">
          Saved value is {{ ageText(s.evidence.storedAgeDays) }}
        </div>

        <p class="text-[12.5px] text-mute mt-3 leading-relaxed">{{ s.evidence.summary }}</p>
        <ul v-if="s.evidence.flags?.length" class="mt-2 space-y-1">
          <li v-for="f in s.evidence.flags" :key="f" class="text-[12px] text-warn leading-relaxed">{{ f }}</li>
        </ul>

        <div v-if="s.evidence.activities?.length" class="mt-3 pt-3 border-t border-line space-y-1">
          <NuxtLink
            v-for="a in s.evidence.activities"
            :key="a.externalId + a.label"
            :to="`/activities/${a.externalId}`"
            class="flex items-baseline justify-between gap-3 text-[12px] hover:text-accent transition"
          >
            <span class="text-mute truncate">{{ a.label }}</span>
            <span class="font-mono text-mute-2 shrink-0">{{ a.date }}</span>
          </NuxtLink>
        </div>

        <div class="flex items-center justify-end gap-3 mt-4">
          <button
            type="button"
            class="text-[12px] font-mono uppercase tracking-mono text-mute hover:text-ink transition disabled:opacity-50"
            :disabled="busyId === s.id"
            @click="resolve(s, 'reject')"
          >
            Reject
          </button>
          <button
            type="button"
            class="px-5 py-2.5 rounded-card-tight font-medium text-sm bg-ink text-bg disabled:opacity-50"
            :disabled="busyId === s.id"
            @click="resolve(s, 'accept')"
          >
            Accept
          </button>
        </div>
      </UiCard>
    </div>

    <p v-if="error" class="text-[12.5px] text-warn font-mono mt-3">{{ error }}</p>
  </section>
</template>

<script setup lang="ts">
/**
 * "Compare with…" — picks a ghost for the replay. Candidates come from
 * GET /api/activities/:id/similar (same-route matches via GPS, plus recent
 * same-sport activities). Loaded lazily on first open because route matching
 * can cost a few intervals.icu GETs.
 */
import { formatDistance, formatDuration, formatPace, isoToLocalDate } from '~/composables/useFormat'

export type GhostCandidate = {
  externalId: string
  title: string
  date: string
  distanceM: number | null
  durationSec: number | null
  movingTimeSec: number | null
  avgPower: number | null
  avgHr: number | null
  paceSecondsPerKm: number | null
  isTrainer: boolean
  overlap?: number
}

type SimilarResponse = {
  sport: string
  targetHasGps: boolean
  checked: number
  rateLimited: boolean
  sameRoute: GhostCandidate[]
  recent: GhostCandidate[]
}

const props = defineProps<{
  activityId: string
  sport: string
  /** Currently selected ghost (shown on the button). */
  selected: GhostCandidate | null
  loading?: boolean
}>()

const emit = defineEmits<{ select: [c: GhostCandidate | null] }>()

const api = useApi()
const open = ref(false)
const tab = ref<'route' | 'any'>('route')
const data = ref<SimilarResponse | null>(null)
const fetching = ref(false)
const failed = ref(false)
const root = ref<HTMLElement | null>(null)

async function load() {
  if (data.value || fetching.value) return
  fetching.value = true
  failed.value = false
  try {
    data.value = await api<SimilarResponse>(`/api/activities/${props.activityId}/similar`)
    if (!data.value.sameRoute.length) tab.value = 'any'
  } catch {
    failed.value = true
  } finally {
    fetching.value = false
  }
}

function toggle() {
  open.value = !open.value
  if (open.value) load()
}

const list = computed(() => (tab.value === 'route' ? data.value?.sameRoute : data.value?.recent) ?? [])

function pick(c: GhostCandidate | null) {
  open.value = false
  emit('select', c)
}

function dateLabel(iso: string): string {
  return isoToLocalDate(iso).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: '2-digit' })
}
function stat(c: GhostCandidate): string {
  const parts: string[] = []
  if (c.distanceM) parts.push(formatDistance(c.distanceM))
  const dur = c.movingTimeSec ?? c.durationSec
  if (dur) parts.push(formatDuration(dur))
  if (props.sport === 'bike' && c.avgPower) parts.push(`${Math.round(c.avgPower)} W`)
  else if (props.sport === 'run' && c.paceSecondsPerKm) parts.push(`${formatPace(c.paceSecondsPerKm)}/km`)
  return parts.join(' · ')
}

function onDocClick(e: MouseEvent) {
  if (open.value && root.value && !root.value.contains(e.target as Node)) open.value = false
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') open.value = false
}
onMounted(() => {
  document.addEventListener('pointerdown', onDocClick)
  document.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocClick)
  document.removeEventListener('keydown', onKey)
})
</script>

<template>
  <div ref="root" class="relative">
    <div class="flex items-center gap-1.5">
      <button
        type="button"
        class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-line text-[11px] font-mono uppercase tracking-mono transition hover:border-ink-2 max-w-full"
        :class="selected ? 'text-ink border-ink-2' : 'text-mute hover:text-ink'"
        :aria-expanded="open"
        aria-haspopup="dialog"
        @click="toggle"
      >
        <span class="w-3.5 h-3.5 shrink-0 rounded-full bg-ink-2 text-bg text-[11px] font-bold leading-[14px] text-center" aria-hidden="true">G</span>
        <span class="truncate max-w-[11rem]">{{ selected ? `vs ${dateLabel(selected.date)}` : 'Compare' }}</span>
        <span v-if="loading" class="w-3 h-3 shrink-0 rounded-full border-2 border-line border-t-ink animate-spin" />
      </button>
      <button
        v-if="selected"
        type="button"
        class="shrink-0 w-6 h-6 rounded-full text-mute hover:text-ink hover:bg-surface transition text-[14px] leading-none"
        aria-label="Remove ghost"
        @click="pick(null)"
      >
        ×
      </button>
    </div>

    <div
      v-if="open"
      class="absolute bottom-full right-0 mb-2 z-30 w-[min(24rem,calc(100vw-2rem))] rounded-card border border-line bg-card shadow-lift overflow-hidden"
      role="dialog"
      aria-label="Pick an activity to race as a ghost"
    >
      <div class="flex border-b border-line text-[11px] font-mono uppercase tracking-mono">
        <button
          type="button"
          class="flex-1 px-3 py-2 transition"
          :class="tab === 'route' ? 'text-ink bg-surface' : 'text-mute hover:text-ink'"
          @click="tab = 'route'"
        >
          Same route<span v-if="data"> · {{ data.sameRoute.length }}</span>
        </button>
        <button
          type="button"
          class="flex-1 px-3 py-2 transition"
          :class="tab === 'any' ? 'text-ink bg-surface' : 'text-mute hover:text-ink'"
          @click="tab = 'any'"
        >
          Any {{ sport }}
        </button>
      </div>

      <div class="max-h-72 overflow-y-auto">
        <div v-if="fetching" class="py-6 flex flex-col items-center gap-2">
          <div class="w-6 h-6 rounded-full border-2 border-line border-t-ink animate-spin" />
          <span class="text-[11px] font-mono text-mute-2">Matching routes…</span>
        </div>
        <div v-else-if="failed" class="p-4 text-[11.5px] font-mono text-mute">
          Couldn't load candidates.
          <button type="button" class="text-accent hover:underline" @click="load">Retry</button>
        </div>
        <template v-else>
          <p v-if="tab === 'route' && data && !data.sameRoute.length" class="p-4 text-[11.5px] font-mono text-mute leading-relaxed">
            <template v-if="!data.targetHasGps">No GPS route to match (indoor or no map) — try “Any {{ sport }}”.</template>
            <template v-else>No earlier activity on this route.</template>
          </p>
          <p v-else-if="tab === 'any' && data && !data.recent.length" class="p-4 text-[11.5px] font-mono text-mute">No other {{ sport }} activities.</p>
          <button
            v-for="c in list"
            :key="c.externalId"
            type="button"
            :aria-pressed="selected?.externalId === c.externalId"
            class="w-full text-left px-3 py-2 border-b border-line last:border-b-0 hover:bg-surface transition"
            :class="selected?.externalId === c.externalId ? 'bg-surface' : ''"
            @click="pick(c)"
          >
            <div class="flex items-baseline justify-between gap-2">
              <span class="text-[12.5px] font-medium text-ink truncate">{{ c.title }}</span>
              <span class="text-[11px] font-mono text-mute-2 shrink-0">{{ dateLabel(c.date) }}</span>
            </div>
            <div class="text-[11px] font-mono text-mute tabular-nums">
              {{ stat(c) }}<span v-if="c.isTrainer"> · indoor</span>
            </div>
          </button>
          <p v-if="tab === 'route' && data?.rateLimited" class="px-3 py-2 text-[11px] font-mono text-warn">
            intervals.icu rate limit hit — some routes weren't checked.
          </p>
        </template>
      </div>
    </div>
  </div>
</template>

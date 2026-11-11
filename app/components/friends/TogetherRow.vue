<script setup lang="ts">
import { formatDuration } from '~/composables/useFormat'
import { cardStats, firstName } from './format'
import type { ApiActivityPartner, ApiActivityPartners } from '~~/shared/friends'

/**
 * "Together with Emma · 58 min" on your own activity page, under the
 * reactions line. Detected pairs (GPS) show the friend's shared stats at THEIR share
 * level; suggestions (no GPS, e.g. a pool swim) ask "Swam with Emma?".
 * Renders nothing without partners. Colours are tokens only (dark mode).
 */
const props = defineProps<{ externalId: string; sport?: string }>()
const api = useApi()
const { confirm } = useConfirm()

const { data, status, refresh } = useAsyncData(
  () => `together-${props.externalId}`,
  () => api<ApiActivityPartners>(`/api/friends/pairs/by-activity/${props.externalId}`).catch(() => null),
  { server: false, watch: [() => props.externalId] },
)
// `idle` during SSR counts as loading; the row only ever renders on the client.
const loading = computed(() => status.value === 'idle' || status.value === 'pending')

// Optimistic: ids already answered this visit.
const answered = ref(new Map<number, 'yes' | 'no'>())
const failed = ref<string | null>(null)

const partners = computed<ApiActivityPartner[]>(() =>
  (data.value?.partners ?? []).filter((p) => answered.value.get(p.pairId) !== 'no').map((p) =>
    answered.value.get(p.pairId) === 'yes' ? { ...p, status: 'together' as const } : p,
  ),
)

function statsOf(p: ApiActivityPartner): string[] {
  if (!p.activity) return []
  const s = cardStats(p.activity)
  const parts = [s.big.unit ? `${s.big.value} ${s.big.unit}` : s.big.value, ...s.small.map((x) => x.value)]
  return parts.filter(Boolean)
}

function verb(sport?: string): string {
  return sport === 'swim' ? 'Swam' : sport === 'bike' ? 'Rode' : sport === 'run' ? 'Ran' : 'Trained'
}

async function answer(p: ApiActivityPartner, yes: boolean) {
  failed.value = null
  answered.value.set(p.pairId, yes ? 'yes' : 'no')
  try {
    await api(`/api/friends/pairs/${p.pairId}/${yes ? 'confirm' : 'dismiss'}`, { method: 'POST' })
  } catch {
    answered.value.delete(p.pairId)
    failed.value = 'Could not save that. Try again.'
  }
}

async function notTogether(p: ApiActivityPartner) {
  const ok = await confirm({
    title: 'Remove this match?',
    message: `${firstName(p.person.name)} will no longer be shown as having done this session with you.`,
    confirmLabel: 'Remove',
    tone: 'danger',
  })
  if (!ok) return
  await answer(p, false)
  await refresh()
}
</script>

<template>
  <div v-if="!loading && partners.length" class="space-y-2" data-testid="together-row">
    <div
      v-for="p in partners"
      :key="p.pairId"
      class="rounded-xl border border-line bg-surface px-3.5 py-3 flex items-start gap-3"
    >
      <UiUserAvatar :size="32" :name="p.person.name" :image="p.person.image" class="shrink-0" />
      <div class="min-w-0 flex-1">
        <template v-if="p.status === 'together'">
          <p class="text-[14px] leading-snug">
            <span class="font-medium text-positive">Together with {{ firstName(p.person.name) }}</span>
            <span v-if="p.togetherSec >= 60" class="text-mute"> · {{ formatDuration(p.togetherSec) }}</span>
          </p>
          <p v-if="statsOf(p).length" class="mt-0.5 text-[13px] text-ink-2 tabular-nums">
            {{ firstName(p.person.name) }}: {{ statsOf(p).join(' · ') }}
          </p>
          <!-- Where the match came from, and the correction as a quiet secondary action
               (a bare "NOT TOGETHER" under "Together with…" read as a contradiction). -->
          <p class="mt-1 text-[12px] text-mute">
            {{ p.method === 'gps' ? 'Matched by GPS' : 'You confirmed this' }}
            <span aria-hidden="true">·</span>
            <button
              type="button"
              class="underline underline-offset-2 decoration-line hover:text-ink focus-visible:text-ink"
              :aria-label="`Wrong match: remove ${firstName(p.person.name)} from this session`"
              @click="notTogether(p)"
            >
              Wrong match?
            </button>
          </p>
        </template>
        <template v-else>
          <p class="text-[14px] leading-snug">
            <span class="font-medium">{{ verb(sport ?? undefined) }} with {{ firstName(p.person.name) }}?</span>
            <span class="ml-1.5 align-middle inline-block rounded-full border border-line px-2 py-px text-[10.5px] font-mono uppercase tracking-mono text-mute">Not confirmed</span>
          </p>
          <p class="mt-0.5 text-[12.5px] text-mute">You were both out at the same time, but there's no GPS to match. Only you can confirm it.</p>
          <div class="mt-2 flex items-center gap-2">
            <button
              type="button"
              class="rounded-full bg-positive-soft text-positive px-3.5 py-1 text-[12px] font-medium hover:opacity-80"
              @click="answer(p, true)"
            >
              Yes
            </button>
            <button
              type="button"
              class="rounded-full border border-line text-ink-2 px-3.5 py-1 text-[12px] hover:text-ink"
              @click="answer(p, false)"
            >
              No
            </button>
          </div>
        </template>
      </div>
    </div>
    <p v-if="failed" class="text-[12px] text-danger" role="alert">{{ failed }}</p>
  </div>
</template>

<script setup lang="ts">
import { errorText } from './data'
import type { ApiPersonSearchResult } from '~~/shared/friends'

/**
 * "Find someone on TriPlan": type a name (3+ letters) or a full email, pick
 * the person, send a request. There is no list of all users; results appear
 * only for a query and show a name and avatar, nothing else.
 */
const emit = defineEmits<{ changed: [] }>()
const api = useApi()

const MIN = 3
const q = ref('')
const results = ref<ApiPersonSearchResult[]>([])
const searching = ref(false)
const searched = ref(false)
const error = ref<string | null>(null)
const busyId = ref<string | null>(null)

let timer: ReturnType<typeof setTimeout> | undefined
let seq = 0

const trimmed = computed(() => q.value.trim())
const tooShort = computed(() => trimmed.value.length > 0 && trimmed.value.length < MIN)

watch(trimmed, (val) => {
  clearTimeout(timer)
  error.value = null
  if (val.length < MIN) {
    results.value = []
    searched.value = false
    searching.value = false
    return
  }
  searching.value = true
  timer = setTimeout(() => void run(val), 300)
})
onBeforeUnmount(() => clearTimeout(timer))

async function run(val: string) {
  const mine = ++seq
  try {
    const res = await api<{ results: ApiPersonSearchResult[] }>('/api/friends/search', { query: { q: val } })
    if (mine !== seq) return
    results.value = res.results
    searched.value = true
  } catch (e) {
    if (mine === seq) error.value = errorText(e, 'Search failed. Try again.')
  } finally {
    if (mine === seq) searching.value = false
  }
}

async function after() {
  await refreshNuxtData(['friends-list', 'friends-summary'])
  emit('changed')
}

async function send(p: ApiPersonSearchResult) {
  busyId.value = p.id
  error.value = null
  try {
    const res = await api<{ status: 'pending' | 'accepted' }>('/api/friends/requests', {
      method: 'POST',
      body: { userId: p.id },
    })
    p.relation = res.status === 'accepted' ? 'friends' : 'outgoing'
    await after()
  } catch (e) {
    error.value = errorText(e, 'Couldn’t send the request.')
  } finally {
    busyId.value = null
  }
}

async function accept(p: ApiPersonSearchResult) {
  if (!p.friendshipId) return
  busyId.value = p.id
  error.value = null
  try {
    await api(`/api/friends/${p.friendshipId}/accept`, { method: 'POST' })
    p.relation = 'friends'
    await after()
  } catch (e) {
    error.value = errorText(e, 'Couldn’t accept.')
  } finally {
    busyId.value = null
  }
}
</script>

<template>
  <section class="card p-4 sm:p-5" aria-labelledby="friend-search-h">
    <h2 id="friend-search-h" class="font-display font-bold text-[17px] leading-tight">Find a friend on TriPlan</h2>
    <p class="mt-1 text-[12.5px] text-mute leading-snug">Type a name or their full email, then send a request.</p>

    <div class="relative mt-3">
      <svg
        viewBox="0 0 24 24"
        class="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-mute pointer-events-none"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        aria-hidden="true"
      >
        <path d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-3.5-3.5" />
      </svg>
      <input
        v-model="q"
        type="search"
        inputmode="search"
        autocomplete="off"
        spellcheck="false"
        maxlength="60"
        placeholder="Name or email"
        aria-label="Search for a friend by name or email"
        class="w-full rounded-full border border-line bg-transparent pl-10 pr-4 py-2.5 text-[14px] focus:outline-none focus:border-ink"
      />
    </div>

    <p v-if="tooShort" class="mt-2 px-1 text-[12px] text-mute">Keep typing: at least {{ MIN }} letters.</p>
    <p v-if="error" class="mt-2 px-1 text-[12.5px] font-mono text-warn" role="alert">{{ error }}</p>

    <div v-if="searching && !results.length" class="mt-3 h-14 card-tight animate-pulse" aria-busy="true" />

    <ul v-else-if="results.length" class="mt-3 divide-y divide-line" aria-live="polite">
      <li v-for="p in results" :key="p.id" class="flex items-center gap-3 py-2.5">
        <UiUserAvatar :size="40" :name="p.name" :image="p.image" />
        <span class="min-w-0 flex-1 text-[14px] font-medium truncate">{{ p.name }}</span>

        <button
          v-if="p.relation === 'none'"
          type="button"
          class="rounded-full bg-ink text-bg px-4 py-2 text-[12px] font-medium disabled:opacity-50 focus-coral"
          :disabled="busyId === p.id"
          @click="send(p)"
        >
          Add friend
        </button>
        <button
          v-else-if="p.relation === 'incoming'"
          type="button"
          class="rounded-full bg-ink text-bg px-4 py-2 text-[12px] font-medium disabled:opacity-50 focus-coral"
          :disabled="busyId === p.id"
          @click="accept(p)"
        >
          Accept request
        </button>
        <span v-else-if="p.relation === 'outgoing'" class="text-[11px] font-mono uppercase tracking-mono text-mute">Requested</span>
        <span v-else class="text-[11px] font-mono uppercase tracking-mono text-positive">Friends</span>
      </li>
    </ul>

    <p v-else-if="searched && !searching" class="mt-3 px-1 text-[12.5px] text-mute" aria-live="polite">
      Nobody found. If they're not on TriPlan yet, send them an invite link instead.
    </p>
  </section>
</template>

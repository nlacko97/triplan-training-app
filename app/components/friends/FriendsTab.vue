<script setup lang="ts">
import { errorText, useFriendsList } from './data'
import { firstName } from './format'
import { SHARE_LEVELS, SHARE_LEVEL_HELP, SHARE_LEVEL_LABEL, type ApiFriend, type ShareLevel } from '~~/shared/friends'

/** Invite card, incoming / outgoing requests, and the friends list with per-friend sharing. */
const api = useApi()
const { confirm } = useConfirm()
const { data: list, status, refresh } = useFriendsList()
const loading = computed(() => !list.value && (status.value === 'idle' || status.value === 'pending'))
const error = ref<string | null>(null)
const busyId = ref<number | null>(null)

async function run(id: number, fn: () => Promise<unknown>, fail: string) {
  busyId.value = id
  error.value = null
  try {
    await fn()
    await refresh()
    await refreshNuxtData('friends-summary')
  } catch (e) {
    error.value = errorText(e, fail)
  } finally {
    busyId.value = null
  }
}

const accept = (id: number) => run(id, () => api(`/api/friends/${id}/accept`, { method: 'POST' }), 'Couldn’t accept.')
const decline = (id: number) => run(id, () => api(`/api/friends/${id}`, { method: 'DELETE' }), 'Couldn’t decline.')

async function remove(f: ApiFriend) {
  const ok = await confirm({
    title: `Remove ${f.name}?`,
    message: `You'll stop seeing each other's sessions and any reactions between you will be removed. They won't be notified. You can always invite them again.`,
    confirmLabel: 'Remove friend',
    tone: 'danger',
  })
  if (ok) await run(f.friendshipId, () => api(`/api/friends/${f.friendshipId}`, { method: 'DELETE' }), 'Couldn’t remove.')
}

async function setLevel(f: ApiFriend, level: ShareLevel) {
  const prev = f.iShare
  f.iShare = level
  busyId.value = f.friendshipId
  error.value = null
  try {
    await api(`/api/friends/${f.friendshipId}/share`, { method: 'PUT', body: { level } })
  } catch (e) {
    f.iShare = prev
    error.value = errorText(e, 'Couldn’t change sharing.')
  } finally {
    busyId.value = null
  }
}
</script>

<template>
  <div class="space-y-5">
    <FriendsSearch />
    <FriendsInviteCard variant="card" />

    <p v-if="error" class="text-[12.5px] font-mono text-warn" role="alert">{{ error }}</p>

    <div v-if="loading" class="card h-24 animate-pulse" aria-busy="true" aria-label="Loading friends" />

    <template v-else-if="list">
      <section v-if="list.incoming.length" aria-labelledby="req-h">
        <h2 id="req-h" class="px-1 mb-2 text-[11px] font-mono uppercase tracking-mono text-mute-2">Requests</h2>
        <ul class="card-tight overflow-hidden divide-y divide-line">
          <li v-for="r in list.incoming" :key="r.friendshipId" class="flex items-center gap-3 px-4 py-3">
            <UiUserAvatar :size="40" :name="r.name" :image="r.image" />
            <div class="min-w-0 flex-1">
              <div class="text-[14px] font-medium truncate">{{ r.name }}</div>
              <div class="text-[12.5px] text-mute">wants to train together</div>
            </div>
            <button
              type="button"
              class="rounded-full bg-ink text-bg px-4 py-2 text-[12px] font-medium disabled:opacity-50 focus-coral"
              :disabled="busyId === r.friendshipId"
              @click="accept(r.friendshipId)"
            >
              Accept
            </button>
            <button
              type="button"
              class="rounded-full border border-line px-3.5 py-2 text-[12px] hover:border-ink disabled:opacity-50 focus-coral"
              :disabled="busyId === r.friendshipId"
              @click="decline(r.friendshipId)"
            >
              Decline
            </button>
          </li>
        </ul>
      </section>

      <section v-if="list.friends.length" aria-labelledby="fr-h">
        <h2 id="fr-h" class="px-1 mb-2 text-[11px] font-mono uppercase tracking-mono text-mute-2">
          Friends · {{ list.friends.length }}
        </h2>
        <ul class="space-y-3">
          <li v-for="f in list.friends" :key="f.friendshipId" class="card p-4">
            <div class="flex items-center gap-3">
              <UiUserAvatar :size="44" :name="f.name" :image="f.image" />
              <div class="min-w-0 flex-1">
                <div class="font-display font-bold text-[17px] leading-tight truncate">{{ f.name }}</div>
                <div class="text-[12.5px] text-mute">
                  <template v-if="f.theyShare === 'none'">Shares nothing with you</template>
                  <template v-else>You see their {{ f.theyShare === 'sessions_load' ? 'sessions and load' : 'sessions' }}</template>
                </div>
              </div>
              <button
                type="button"
                class="rounded-full px-3 py-1.5 text-[11px] font-mono uppercase tracking-mono text-danger hover:bg-danger-soft transition focus-coral"
                :aria-label="`Remove ${f.name}`"
                @click="remove(f)"
              >
                Remove
              </button>
            </div>

            <div class="mt-3 pt-3 border-t border-line">
              <label class="flex items-center justify-between gap-3 flex-wrap" :for="`share-${f.friendshipId}`">
                <span class="text-[13px]">What {{ firstName(f.name) }} sees of you</span>
                <select
                  :id="`share-${f.friendshipId}`"
                  :value="f.iShare"
                  class="bg-bg border border-line rounded-full px-3.5 py-2 text-[13px] focus:outline-none focus:border-ink"
                  :disabled="busyId === f.friendshipId"
                  @change="setLevel(f, ($event.target as HTMLSelectElement).value as ShareLevel)"
                >
                  <option v-for="l in SHARE_LEVELS" :key="l" :value="l">{{ SHARE_LEVEL_LABEL[l] }}</option>
                </select>
              </label>
              <p class="mt-1.5 text-[12px] text-mute leading-snug">{{ SHARE_LEVEL_HELP[f.iShare] }}</p>
            </div>
          </li>
        </ul>
      </section>

      <section v-if="list.outgoing.length" aria-labelledby="out-h">
        <h2 id="out-h" class="px-1 mb-2 text-[11px] font-mono uppercase tracking-mono text-mute-2">Waiting for an answer</h2>
        <ul class="card-tight overflow-hidden divide-y divide-line">
          <li v-for="r in list.outgoing" :key="r.friendshipId" class="flex items-center gap-3 px-4 py-3">
            <UiUserAvatar :size="36" :name="r.name" :image="r.image" />
            <span class="min-w-0 flex-1 text-[14px] truncate">{{ r.name }}</span>
            <button
              type="button"
              class="rounded-full border border-line px-3.5 py-1.5 text-[12px] hover:border-ink disabled:opacity-50 focus-coral"
              :disabled="busyId === r.friendshipId"
              @click="decline(r.friendshipId)"
            >
              Cancel
            </button>
          </li>
        </ul>
      </section>

      <p v-if="!list.friends.length && !list.incoming.length && !list.outgoing.length" class="text-[13px] text-mute px-1">
        Nobody here yet. Search for a training partner above, or send them the link; when they open it you're friends.
      </p>

      <aside class="card-tight p-4 text-[12.5px] leading-relaxed text-mute">
        <p class="font-medium text-ink mb-1">What friends can never see</p>
        HRV, sleep, resting heart rate, weight, your notebook, coach chat, debriefs, effort ratings, your plan, and maps or GPS.
        Average heart rate isn't shared either. Remove a friend or set them to “Nothing” whenever you like.
      </aside>
    </template>
  </div>
</template>

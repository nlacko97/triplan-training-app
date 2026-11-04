<script setup lang="ts">
import { errorText, useFriendsList } from './data'
import type { ApiFeed, ApiFeedItem, FriendPerson } from '~~/shared/friends'

/**
 * The friends timeline: newest first, "Load more" paging, optimistic kudos.
 * With no friends yet it IS the invite screen (hero card), which is where
 * every new user starts.
 */
const emit = defineEmits<{ 'go-friends': [] }>()
const api = useApi()
const todayIso = ref('')
const { data: list, status: listStatus } = useFriendsList()

const items = ref<ApiFeedItem[]>([])
const people = ref<Record<string, FriendPerson>>({})
const next = ref<string | null>(null)
const loading = ref(true)
const loadingMore = ref(false)
const error = ref<string | null>(null)
const kudosError = ref<string | null>(null)

async function load(more = false) {
  if (more) loadingMore.value = true
  else loading.value = true
  error.value = null
  try {
    const feed = await api<ApiFeed>('/api/friends/feed', { query: { limit: 20, ...(more && next.value ? { before: next.value } : {}) } })
    items.value = more ? [...items.value, ...feed.items] : feed.items
    people.value = { ...people.value, ...feed.people }
    next.value = feed.nextBefore
  } catch (e) {
    error.value = errorText(e, 'Couldn’t load the timeline.')
  } finally {
    loading.value = false
    loadingMore.value = false
  }
}

onMounted(() => {
  todayIso.value = localTodayIso()
  load()
})

const friendsLoaded = computed(() => listStatus.value === 'success')
const hasFriends = computed(() => (list.value?.friends.length ?? 0) > 0)
const hasFriendActivity = computed(() => items.value.some((i) => !i.mine))

async function toggleKudos(item: ApiFeedItem) {
  const was = item.kudosByMe
  kudosError.value = null
  item.kudosByMe = !was
  item.kudosCount += was ? -1 : 1
  try {
    await api(`/api/friends/kudos/${item.workoutId}`, { method: was ? 'DELETE' : 'POST' })
  } catch (e) {
    item.kudosByMe = was
    item.kudosCount += was ? 1 : -1
    kudosError.value = errorText(e, 'Couldn’t save your kudos.')
  }
}
</script>

<template>
  <div class="space-y-4">
    <div v-if="loading || !friendsLoaded" class="space-y-3" aria-busy="true" aria-label="Loading timeline">
      <div v-for="n in 3" :key="n" class="card h-36 animate-pulse" />
    </div>

    <p v-else-if="error" class="card p-5 text-[13px] text-warn" role="alert">
      {{ error }}
      <button type="button" class="underline ml-1" @click="load()">Try again</button>
    </p>

    <template v-else>
      <!-- Zero friends: the whole screen is the invitation. -->
      <FriendsInviteCard v-if="!hasFriends" variant="hero" />

      <template v-else>
        <p v-if="kudosError" class="text-[12.5px] text-warn font-mono" role="alert">{{ kudosError }}</p>

        <div v-if="!hasFriendActivity" class="card p-5 text-[13.5px] text-mute leading-relaxed">
          <p class="font-medium text-ink mb-1">Your friends haven't shared a session yet.</p>
          Their workouts will show up here once they sync one.
          <button type="button" class="text-ink underline underline-offset-2 ml-1" @click="emit('go-friends')">Check what you each share</button>
        </div>

        <ul class="space-y-3 stagger">
          <li v-for="it in items" :key="it.workoutId">
            <FriendsActivityCard
              v-if="people[it.ownerId]"
              :item="it"
              :owner="people[it.ownerId]!"
              :people="people"
              :today-iso="todayIso"
              @kudos="toggleKudos"
            />
          </li>
        </ul>

        <div v-if="next" class="flex justify-center pt-1">
          <button
            type="button"
            class="rounded-full border border-line px-5 py-2.5 text-[12px] font-mono uppercase tracking-mono hover:border-ink transition disabled:opacity-50 focus-coral"
            :disabled="loadingMore"
            @click="load(true)"
          >
            {{ loadingMore ? 'Loading…' : 'Load more' }}
          </button>
        </div>
      </template>
    </template>
  </div>
</template>

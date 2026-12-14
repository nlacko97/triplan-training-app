<script setup lang="ts">
import { formatDuration } from '~/composables/useFormat'
import { sportColor, sportLabel } from '~/utils/sport'
import { errorText, useFriendsList } from './data'
import { buildBlocks, dayParts, firstName, groupByDay, relativeDay, type TimelineBlock } from './format'
import { type ApiFeed, type ApiFeedItem, type ApiPulse, type FeedSport, type FriendPerson, type ReactionKind } from '~~/shared/friends'

/**
 * The friends timeline: the Squad pulse (everyone's week so far) on top,
 * one sticky filter bar (who + sport), then a day-by-day rail of activity cards with
 * optimistic reactions and "Further back" paging. With no friends yet it IS the
 * invite screen (hero card), which is where every new user starts.
 */
const emit = defineEmits<{ 'go-friends': [] }>()
const api = useApi()
const me = useCurrentUser()
const todayIso = ref('')
const { data: list, status: listStatus } = useFriendsList()
const { data: pulse } = useCachedAsyncData('friends-pulse', () => api<ApiPulse>('/api/friends/pulse').catch(() => null))

// The unfiltered first page is cached across navigation: a return visit shows it at once while it refreshes.
const feedCache = usePageCache<{ items: ApiFeedItem[]; people: Record<string, FriendPerson>; next: string | null } | null>(
  'friends:feed',
  () => null,
)
const items = ref<ApiFeedItem[]>(feedCache.value?.items ?? [])
const people = ref<Record<string, FriendPerson>>(feedCache.value?.people ?? {})
const next = ref<string | null>(feedCache.value?.next ?? null)
const loading = ref(!feedCache.value)
const refreshing = ref(false)
const loadingMore = ref(false)
const error = ref<string | null>(null)
const reactError = ref<string | null>(null)

const sport = ref<FeedSport | null>(null)
const owner = ref<string | null>(null)

let seq = 0
async function load(more = false) {
  const mine = ++seq
  if (more) loadingMore.value = true
  else if (items.value.length) refreshing.value = true
  else loading.value = true
  error.value = null
  try {
    const feed = await api<ApiFeed>('/api/friends/feed', {
      query: {
        limit: 20,
        ...(more && next.value ? { before: next.value } : {}),
        ...(sport.value ? { sport: sport.value } : {}),
        ...(owner.value ? { owner: owner.value } : {}),
      },
    })
    if (mine !== seq) return
    items.value = more ? [...items.value, ...feed.items] : feed.items
    people.value = { ...people.value, ...feed.people }
    next.value = feed.nextBefore
    if (!more && !sport.value && !owner.value) feedCache.value = { items: feed.items, people: feed.people, next: feed.nextBefore }
  } catch (e) {
    if (mine === seq) error.value = errorText(e, 'Couldn’t load the timeline.')
  } finally {
    if (mine === seq) {
      loading.value = false
      refreshing.value = false
      loadingMore.value = false
    }
  }
}

onMounted(() => {
  todayIso.value = localTodayIso()
  load()
})
watch([sport, owner], () => load())

// Loaded once there is data: a background refresh (e.g. after a search request) must not
// swap the screen for a skeleton and remount the search box.
const friendsLoaded = computed(() => list.value != null || listStatus.value === 'success')
const hasFriends = computed(() => (list.value?.friends.length ?? 0) > 0)
const hasFriendActivity = computed(() => items.value.some((i) => !i.mine))
const filtered = computed(() => !!(sport.value || owner.value))
const groups = computed(() => groupByDay(items.value))

const ownerName = computed(() => {
  if (!owner.value) return ''
  if (owner.value === me.value?.id) return 'You'
  const p = people.value[owner.value] ?? pulse.value?.info[owner.value]
  return p ? firstName(p.name) : 'Them'
})

/** Who the filter bar offers: me first, then everyone who shares sessions with me. */
const filterPeople = computed<Array<FriendPerson & { mine: boolean }>>(() => {
  const meId = me.value?.id
  const out: Array<FriendPerson & { mine: boolean }> = []
  if (meId) out.push({ id: meId, name: me.value?.name ?? 'You', image: me.value?.image ?? null, mine: true })
  for (const f of list.value?.friends ?? []) {
    if (f.theyShare !== 'none') out.push({ id: f.id, name: f.name, image: f.image, mine: false })
  }
  return out
})

// A new filter starts the list from the top; if you'd scrolled past it, bring the top back.
const listTop = ref<HTMLElement | null>(null)
watch([sport, owner], () => {
  const el = listTop.value
  if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
})

async function react(item: ApiFeedItem, kind: ReactionKind | null) {
  const meId = me.value?.id
  const prev = { ...item.reactions, byKind: { ...item.reactions.byKind }, fromIds: [...item.reactions.fromIds] }
  reactError.value = null
  const n = item.reactions
  if (n.mine) {
    n.byKind[n.mine] = Math.max(0, (n.byKind[n.mine] ?? 1) - 1)
    n.total = Math.max(0, n.total - 1)
    n.fromIds = n.fromIds.filter((id) => id !== meId)
  }
  n.mine = kind
  if (kind) {
    n.byKind[kind] = (n.byKind[kind] ?? 0) + 1
    n.total++
    if (meId) {
      n.fromIds = [meId, ...n.fromIds].slice(0, 4)
      if (!people.value[meId] && me.value) people.value[meId] = { id: meId, name: me.value.name ?? 'You', image: me.value.image ?? null }
    }
  }
  try {
    if (kind) await api(`/api/friends/reactions/${item.workoutId}`, { method: 'POST', body: { kind } })
    else await api(`/api/friends/reactions/${item.workoutId}`, { method: 'DELETE' })
  } catch (e) {
    item.reactions = prev
    reactError.value = errorText(e, 'Couldn’t save your reaction.')
  }
}

function blockKey(b: TimelineBlock): string {
  return b.kind === 'feature' ? `f${b.item.workoutId}` : `${b.kind}${b.items.map((i) => i.workoutId).join('+')}`
}

function daySummary(g: ReturnType<typeof groupByDay>[number]): string {
  const s = g.items.length
  const parts = [`${s} session${s === 1 ? '' : 's'}`]
  if (g.people > 1) parts.unshift(`${g.people} athletes`)
  if (g.movingSec >= 60) parts.push(formatDuration(g.movingSec))
  return parts.join(' · ')
}

</script>

<template>
  <div class="space-y-4">
    <div v-if="loading || !friendsLoaded" class="space-y-3" aria-busy="true" aria-label="Loading timeline">
      <UiSkeleton :tight="false" class="h-56" />
      <UiSkeleton v-for="n in 2" :key="n" :tight="false" class="h-64" />
    </div>

    <p v-else-if="error && !items.length" class="card p-5 text-[13px] text-warn" role="alert">
      {{ error }}
      <button type="button" class="underline ml-1" @click="load()">Try again</button>
    </p>

    <template v-else>
      <!-- Zero friends: the whole screen is the invitation. -->
      <template v-if="!hasFriends">
        <FriendsInviteCard variant="hero" />
        <FriendsSearch class="mt-4" />
      </template>

      <template v-else>
        <FriendsPulse v-if="pulse && pulse.people.length" :pulse="pulse" />

        <FriendsFilterBar v-model:owner="owner" v-model:sport="sport" :people="filterPeople" />

        <p v-if="reactError" class="text-[12.5px] text-warn font-mono" role="alert">{{ reactError }}</p>
        <p v-if="error && items.length" class="text-[12.5px] text-warn font-mono" role="alert">{{ error }}</p>

        <div v-if="!filtered && !hasFriendActivity" class="card p-5 text-[13.5px] text-mute leading-relaxed">
          <p class="font-medium text-ink mb-1">Your friends haven't shared a session yet.</p>
          Their workouts will show up here once they sync one.
          <button type="button" class="text-ink underline underline-offset-2 ml-1" @click="emit('go-friends')">Check what you each share</button>
        </div>

        <div v-if="filtered && !items.length && !refreshing" class="card p-6 text-center">
          <p class="font-display font-bold text-[18px]">Nothing here yet</p>
          <p class="mt-1 text-[13px] text-mute">
            No {{ sport ? (sport === 'other' ? 'other' : sportLabel(sport).toLowerCase()) : '' }} sessions{{ owner ? ` from ${ownerName === 'You' ? 'you' : ownerName}` : '' }} in the timeline.
          </p>
          <button type="button" class="mt-3 rounded-full border border-line px-4 py-2 text-[11.5px] font-mono uppercase tracking-mono hover:border-ink focus-coral" @click="(sport = null), (owner = null)">
            Show everything
          </button>
        </div>

        <div ref="listTop" class="scroll-mt-16 transition-opacity" :class="{ 'opacity-50': refreshing }" :aria-busy="refreshing">
          <section v-for="g in groups" :key="g.date" class="day-group relative pl-6 md:pl-10 pb-2" :aria-label="relativeDay(g.date, todayIso) ?? `${dayParts(g.date).weekday} ${dayParts(g.date).day} ${dayParts(g.date).month}`">
            <span class="rail absolute left-[7px] md:left-[15px] top-2 bottom-0 w-[2px]" aria-hidden="true" />

            <!-- Day header -->
            <header class="relative flex items-end gap-3 pt-2 pb-3">
              <span class="day-node absolute -left-6 md:-left-[33px] top-[22px] flex h-4 w-4 md:h-[18px] md:w-[18px] items-center justify-center rounded-full bg-ink ring-4 ring-bg" aria-hidden="true" />
              <div class="flex items-baseline gap-1.5 leading-none">
                <span class="font-display font-extrabold text-[34px] md:text-[40px] tracking-[-0.03em] tabular-nums">{{ dayParts(g.date).day }}</span>
                <span class="flex flex-col text-[10.5px] font-mono uppercase tracking-mono text-mute leading-[1.15]">
                  <span>{{ dayParts(g.date).weekday }}</span>
                  <span>{{ dayParts(g.date).month }}</span>
                </span>
              </div>
              <div class="min-w-0 flex-1 pb-1">
                <div class="flex items-baseline justify-between gap-2">
                  <span v-if="relativeDay(g.date, todayIso)" class="text-[11px] font-mono uppercase tracking-mono text-accent font-semibold">{{ relativeDay(g.date, todayIso) }}</span>
                  <span class="ml-auto truncate text-[11px] font-mono uppercase tracking-mono text-mute-2">{{ daySummary(g) }}</span>
                </div>
                <div class="mt-1.5 flex h-1 gap-[2px] overflow-hidden rounded-full bg-line/60" aria-hidden="true">
                  <span v-for="s in g.bySport" :key="s.sport" class="h-full" :style="{ width: `${g.movingSec ? (s.sec / g.movingSec) * 100 : 0}%`, background: sportColor(s.sport) }" />
                </div>
              </div>
            </header>

            <ul class="space-y-3 stagger">
              <li v-for="b in buildBlocks(g.items)" :key="blockKey(b)" class="relative">
                <!-- Rail marker: one ring for a card, two linked rings for a session together, a small dot for a list -->
                <span class="absolute -left-[22px] md:-left-[30px] top-[22px] flex flex-col items-center" aria-hidden="true">
                  <template v-if="b.kind === 'together'">
                    <span class="h-3 w-3 rounded-full border-[2.5px] bg-bg" :style="{ borderColor: sportColor(b.items[0]!.sport) }" />
                    <span class="-mt-1 h-3 w-3 rounded-full border-[2.5px] bg-bg" :style="{ borderColor: sportColor(b.items[0]!.sport) }" />
                  </template>
                  <span v-else-if="b.kind === 'feature'" class="h-3 w-3 rounded-full border-[2.5px] bg-bg" :style="{ borderColor: sportColor(b.item.sport) }" />
                  <span v-else class="mt-0.5 ml-px h-2 w-2 rounded-full bg-line" />
                </span>

                <FriendsTogetherCard v-if="b.kind === 'together'" :items="b.items" :people="people" @react="react" />
                <FriendsActivityCard
                  v-else-if="b.kind === 'feature' && people[b.item.ownerId]"
                  :item="b.item"
                  :owner="people[b.item.ownerId]!"
                  :people="people"
                  @react="react"
                 
                />
                <FriendsBriefList v-else-if="b.kind === 'list'" :items="b.items" :people="people" @react="react" />
              </li>
            </ul>
          </section>
        </div>

        <div v-if="next" class="flex justify-center pl-6 md:pl-10 pt-1">
          <button
            type="button"
            class="group inline-flex items-center gap-2 rounded-full border border-line px-5 py-2.5 text-[12px] font-mono uppercase tracking-mono hover:border-ink transition disabled:opacity-50 focus-coral"
            :disabled="loadingMore"
            @click="load(true)"
          >
            <svg viewBox="0 0 24 24" class="h-3.5 w-3.5 transition-transform group-hover:translate-y-0.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6" /></svg>
            {{ loadingMore ? 'Loading…' : 'Further back' }}
          </button>
        </div>
        <p v-else-if="items.length" class="pl-6 md:pl-10 pt-1 text-center text-[11px] font-mono uppercase tracking-mono text-mute-2">That’s the start of the story.</p>
      </template>
    </template>
  </div>
</template>

<style scoped>
.rail {
  background: linear-gradient(to bottom, var(--line), var(--line) 85%, transparent);
}
.day-group:last-child .rail {
  bottom: 1.5rem;
}
</style>

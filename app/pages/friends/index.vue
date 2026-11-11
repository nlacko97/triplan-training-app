<script setup lang="ts">
import { useFriendsList, useSharedSessions } from '~/components/friends/data'

/**
 * Friends: a timeline of what your training partners did (with reactions), the
 * people you share with, and sessions you plan together. Tabs live in
 * `?tab=` so links and the browser back button work.
 */
definePageMeta({ middleware: 'auth' })
useHead({ title: 'Friends · TriPlan' })

const TABS = [
  { key: 'timeline', label: 'Timeline' },
  { key: 'friends', label: 'Friends' },
  { key: 'together', label: 'Together' },
] as const
type TabKey = (typeof TABS)[number]['key']

const route = useRoute()
const router = useRouter()
const tab = computed<TabKey>(() => {
  const t = route.query.tab
  return TABS.some((x) => x.key === t) ? (t as TabKey) : 'timeline'
})
function select(key: TabKey) {
  router.replace({ query: key === 'timeline' ? {} : { tab: key } })
}

const { data: list } = useFriendsList()
const { data: sessions } = useSharedSessions()
const badge = computed<Record<TabKey, number>>(() => ({
  timeline: 0,
  friends: list.value?.incoming.length ?? 0,
  together: sessions.value?.invites.length ?? 0,
}))

function onKey(e: KeyboardEvent, i: number) {
  const n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : null
  if (n === null) return
  const next = TABS[(n + TABS.length) % TABS.length]!
  select(next.key)
  nextTick(() => document.getElementById(`tab-${next.key}`)?.focus())
}
</script>

<template>
  <div class="max-w-[760px] mx-auto pt-4 md:pt-8 pb-8">
    <UiSectionHeader eyebrow="Train together" title="Friends" size="lg" class="mb-4" />

    <div class="flex gap-1.5 mb-5 overflow-x-auto -mx-1 px-1" role="tablist" aria-label="Friends sections">
      <button
        v-for="(t, i) in TABS"
        :id="`tab-${t.key}`"
        :key="t.key"
        type="button"
        role="tab"
        :aria-selected="tab === t.key"
        :aria-controls="`panel-${t.key}`"
        :tabindex="tab === t.key ? 0 : -1"
        class="relative shrink-0 px-4 py-2 rounded-full text-[12px] font-mono uppercase tracking-mono border transition focus-coral"
        :class="tab === t.key ? 'bg-ink text-bg border-ink' : 'border-line text-mute hover:text-ink'"
        @click="select(t.key)"
        @keydown="onKey($event, i)"
      >
        {{ t.label }}
        <span
          v-if="badge[t.key]"
          class="ml-1.5 inline-flex min-w-[18px] h-[18px] px-1 items-center justify-center rounded-full bg-accent text-white text-[10px] leading-none"
          :aria-label="`${badge[t.key]} waiting`"
        >
          {{ badge[t.key] }}
        </span>
      </button>
    </div>

    <div :id="`panel-${tab}`" role="tabpanel" :aria-labelledby="`tab-${tab}`">
      <FriendsTimeline v-if="tab === 'timeline'" @go-friends="select('friends')" />
      <FriendsTab v-else-if="tab === 'friends'" />
      <FriendsTogetherTab v-else />
    </div>
  </div>
</template>

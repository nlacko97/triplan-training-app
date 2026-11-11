<script setup lang="ts">
import { SPORT_ICON, sportColor, sportLabel } from '~/utils/sport'
import { firstName } from './format'
import { FEED_SPORTS, type FeedSport, type FriendPerson } from '~~/shared/friends'

/**
 * The timeline's one place to narrow what you see: who (Everyone or one
 * person) and which sport. It sticks to the top while you scroll, so undoing
 * a filter is always one tap away (Everyone, or tap the lit sport again).
 * Nothing else on the page filters.
 */
defineProps<{
  people: Array<FriendPerson & { mine: boolean }>
  owner: string | null
  sport: FeedSport | null
}>()
const emit = defineEmits<{ 'update:owner': [id: string | null]; 'update:sport': [s: FeedSport | null] }>()

const label = (p: FriendPerson & { mine: boolean }) => (p.mine ? 'You' : firstName(p.name))
const sportName = (s: FeedSport) => (s === 'other' ? 'Other' : sportLabel(s))

// A hairline appears once the bar is stuck to the top.
const sentinel = ref<HTMLElement | null>(null)
const stuck = ref(false)
let io: IntersectionObserver | null = null
onMounted(() => {
  if (!sentinel.value || typeof IntersectionObserver === 'undefined') return
  io = new IntersectionObserver(([e]) => (stuck.value = !e!.isIntersecting), { threshold: 0 })
  io.observe(sentinel.value)
})
onBeforeUnmount(() => io?.disconnect())
</script>

<template>
  <div ref="sentinel" class="h-px -mb-px" aria-hidden="true" />
  <div
    class="sticky top-0 z-30 -mx-3 px-3 py-2 transition-[box-shadow,background-color] duration-200"
    :class="stuck ? 'bar-stuck' : 'bg-transparent'"
    role="toolbar"
    aria-label="Filter the timeline"
  >
    <div class="flex items-center gap-2">
      <!-- Who -->
      <div class="min-w-0 flex-1 overflow-x-auto no-scrollbar p-px">
        <div class="flex w-max items-center gap-1 rounded-full bg-bg p-1 ring-1 ring-line" role="radiogroup" aria-label="Whose sessions">
          <button
            type="button"
            role="radio"
            class="h-8 rounded-full px-3 text-[11.5px] font-mono uppercase tracking-mono transition focus-coral"
            :class="!owner ? 'bg-ink text-bg' : 'text-mute hover:text-ink'"
            :aria-checked="!owner"
            aria-label="Everyone"
            @click="emit('update:owner', null)"
          >
            <span class="md:hidden">All</span><span class="hidden md:inline">Everyone</span>
          </button>
          <button
            v-for="p in people"
            :key="p.id"
            type="button"
            role="radio"
            class="flex h-8 items-center gap-1.5 rounded-full transition focus-coral"
            :class="owner === p.id ? 'bg-ink text-bg pl-0.5 pr-3' : 'px-0.5 text-mute hover:text-ink'"
            :aria-checked="owner === p.id"
            :aria-label="p.mine ? 'Only your sessions' : `Only ${firstName(p.name)}’s sessions`"
            :title="label(p)"
            @click="emit('update:owner', owner === p.id ? null : p.id)"
          >
            <UiUserAvatar :size="28" :name="p.name" :image="p.image" :class="{ 'opacity-70': owner && owner !== p.id }" />
            <span v-if="owner === p.id" class="text-[12.5px] font-semibold">{{ label(p) }}</span>
          </button>
        </div>
      </div>

      <!-- Sport -->
      <div class="flex shrink-0 items-center gap-0.5 m-px rounded-full bg-bg p-1 ring-1 ring-line" role="radiogroup" aria-label="Sport">
        <button
          v-for="s in FEED_SPORTS"
          :key="s"
          type="button"
          role="radio"
          class="flex h-8 w-8 items-center justify-center rounded-full transition focus-coral"
          :class="sport === s ? 'text-white' : 'text-mute hover:text-ink'"
          :style="sport === s ? { background: sportColor(s) } : undefined"
          :aria-checked="sport === s"
          :aria-label="sport === s ? `${sportName(s)} only. Tap to show all sports` : `${sportName(s)} only`"
          :title="sportName(s)"
          @click="emit('update:sport', sport === s ? null : s)"
        >
          <svg v-if="s !== 'other'" viewBox="0 0 24 24" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path :d="SPORT_ICON[s]" />
          </svg>
          <svg v-else viewBox="0 0 24 24" class="h-4 w-4" fill="currentColor" aria-hidden="true">
            <circle cx="5.5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="18.5" cy="12" r="1.8" />
          </svg>
        </button>
      </div>

    </div>
  </div>
</template>

<style scoped>
.bar-stuck {
  background: rgb(var(--c-bg) / 0.86);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  box-shadow: 0 1px 0 var(--line);
}
.no-scrollbar {
  scrollbar-width: none;
}
.no-scrollbar::-webkit-scrollbar {
  display: none;
}
</style>

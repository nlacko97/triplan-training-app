<script setup lang="ts">
import { SPORT_ICON, sportColor, sportLabel, sportTint } from '~/utils/sport'
import { cardStats, firstName, whenLabel } from './format'
import type { ApiFeedItem, FriendPerson } from '~~/shared/friends'

/**
 * One activity on the friends timeline. A thin sport-coloured spine on the
 * left, the person and when, a big primary number, a few small ones, kudos.
 * Everything shown comes from the already-filtered API row (no heart rate,
 * notes or maps exist in it).
 */
const props = defineProps<{
  item: ApiFeedItem
  owner: FriendPerson
  people: Record<string, FriendPerson>
  todayIso: string
}>()
const emit = defineEmits<{ kudos: [item: ApiFeedItem] }>()

const stats = computed(() => cardStats(props.item))
const color = computed(() => sportColor(props.item.sport))
const partners = computed(() =>
  (props.item.together?.partnerIds ?? []).map((id) => props.people[id]).filter((p): p is FriendPerson => !!p),
)
const popping = ref(false)
function onKudos() {
  popping.value = true
  setTimeout(() => (popping.value = false), 420)
  emit('kudos', props.item)
}
</script>

<template>
  <article class="card relative overflow-hidden pl-5 pr-4 py-4 md:pl-6 md:pr-5 md:py-5" :aria-label="`${item.title} by ${owner.name}`">
    <span class="absolute inset-y-0 left-0 w-1.5" :style="{ background: color }" aria-hidden="true" />

    <header class="flex items-center gap-2.5">
      <UiUserAvatar :size="32" :name="owner.name" :image="owner.image" />
      <div class="min-w-0 flex-1 leading-tight">
        <div class="text-[13.5px] font-medium truncate">
          {{ item.mine ? 'You' : owner.name }}
        </div>
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2">{{ whenLabel(item, todayIso) }}</div>
      </div>
      <span
        class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-mono uppercase tracking-mono"
        :style="{ background: sportTint(item.sport, 0.1), color }"
      >
        <svg viewBox="0 0 24 24" class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path :d="SPORT_ICON[item.sport as keyof typeof SPORT_ICON] ?? SPORT_ICON.other" />
        </svg>
        {{ sportLabel(item.sport) }}
      </span>
    </header>

    <h3 class="mt-3 font-display font-bold text-[17px] leading-tight">{{ item.title }}</h3>

    <div class="mt-2 flex items-end gap-x-6 gap-y-2 flex-wrap">
      <div>
        <div class="font-display font-extrabold tracking-tight leading-none text-[44px] md:text-[52px]">
          {{ stats.big.value }}<span v-if="stats.big.unit" class="text-[20px] md:text-[22px] font-bold text-mute ml-1">{{ stats.big.unit }}</span>
        </div>
      </div>
      <dl class="flex gap-x-5 gap-y-1 flex-wrap pb-1">
        <div v-for="s in stats.small" :key="s.label">
          <dt class="text-[10.5px] font-mono uppercase tracking-mono text-mute-2">{{ s.label }}</dt>
          <dd class="text-[14px] font-medium tabular-nums">{{ s.value }}</dd>
        </div>
      </dl>
    </div>

    <footer class="mt-4 flex items-center gap-3">
      <button
        v-if="!item.mine"
        type="button"
        class="kudos inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition focus-coral"
        :class="item.kudosByMe ? 'border-accent bg-accent-soft text-accent' : 'border-line text-ink-2 hover:border-ink'"
        :aria-pressed="item.kudosByMe"
        :aria-label="item.kudosByMe ? `Remove kudos from ${owner.name}` : `Give kudos to ${owner.name}`"
        @click="onKudos"
      >
        <span class="text-[16px] leading-none inline-block" :class="{ 'kudos-pop': popping }" aria-hidden="true">👏</span>
        <span>{{ item.kudosByMe ? 'Kudos given' : 'Kudos' }}</span>
        <span v-if="item.kudosCount" class="tabular-nums text-mute">{{ item.kudosCount }}</span>
      </button>
      <span v-else-if="item.kudosCount" class="inline-flex items-center gap-1.5 text-[13px] text-mute">
        <span aria-hidden="true">👏</span> {{ item.kudosCount }} kudos
      </span>
      <NuxtLink
        v-if="item.mine && item.externalId"
        :to="`/activities/${item.externalId}`"
        class="text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink"
      >
        Open
      </NuxtLink>

      <span
        v-if="item.together && partners.length"
        class="ml-auto inline-flex items-center gap-2 rounded-full bg-positive-soft text-positive pl-1.5 pr-3 py-1 text-[11px] font-mono uppercase tracking-mono"
        :title="`Trained together with ${partners.map((p) => firstName(p.name)).join(', ')}`"
      >
        <span class="flex -space-x-1.5" aria-hidden="true">
          <UiUserAvatar :size="20" :name="owner.name" :image="owner.image" class="ring-2 !ring-positive-soft" />
          <UiUserAvatar v-for="p in partners.slice(0, 2)" :key="p.id" :size="20" :name="p.name" :image="p.image" class="ring-2 !ring-positive-soft" />
        </span>
        Together
      </span>
    </footer>
  </article>
</template>

<style scoped>
.kudos-pop {
  animation: kudos-pop 0.42s cubic-bezier(0.2, 1.6, 0.4, 1);
}
@keyframes kudos-pop {
  0% { transform: scale(1) rotate(0); }
  35% { transform: scale(1.55) rotate(-14deg); }
  70% { transform: scale(0.95) rotate(8deg); }
  100% { transform: scale(1) rotate(0); }
}
@media (prefers-reduced-motion: reduce) {
  .kudos-pop { animation: none; }
}
</style>

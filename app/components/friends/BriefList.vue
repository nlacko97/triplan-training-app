<script setup lang="ts">
import { formatDuration } from '~/composables/useFormat'
import { SPORT_ICON, sportColor } from '~/utils/sport'
import { activityPhrase, cardStats, firstName } from './format'
import { REACTION_KINDS, type ApiFeedItem, type FriendPerson, type ReactionKind } from '~~/shared/friends'

/**
 * Routine sessions as sentences: "Emma swam 2,750 m · 48m". One quiet list
 * between the feature cards, so the timeline reads like a log, not a grid.
 */
const props = defineProps<{ items: ApiFeedItem[]; people: Record<string, FriendPerson> }>()
const emit = defineEmits<{ react: [item: ApiFeedItem, kind: ReactionKind | null] }>()

const TOD: Record<string, string> = { morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening' }
function detail(it: ApiFeedItem): string {
  const s = cardStats(it)
  const pace = s.small.find((x) => x.label === 'Pace' || x.label === 'Speed')?.value
  return [it.title, it.timeOfDay ? TOD[it.timeOfDay] : null, pace].filter(Boolean).join(' · ')
}
const kinds = (it: ApiFeedItem) => REACTION_KINDS.filter((k) => (it.reactions.byKind[k] ?? 0) > 0).slice(0, 2)
const person = (it: ApiFeedItem) => props.people[it.ownerId]
</script>

<template>
  <ul class="card divide-y divide-line/70">
    <li v-for="it in items" :key="it.workoutId" class="flex items-center gap-3 px-4 py-3 md:px-5">
      <span class="relative shrink-0">
        <UiUserAvatar :size="34" :name="person(it)?.name" :image="person(it)?.image ?? null" />
        <span class="absolute -bottom-0.5 -right-1 flex h-[18px] w-[18px] items-center justify-center rounded-full ring-2 ring-surface" :style="{ background: sportColor(it.sport) }" aria-hidden="true">
          <svg viewBox="0 0 24 24" class="h-2.5 w-2.5" fill="none" stroke="white" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path :d="SPORT_ICON[it.sport as keyof typeof SPORT_ICON] ?? SPORT_ICON.other" /></svg>
        </span>
      </span>
      <div class="min-w-0 flex-1">
        <p class="text-[14px] leading-snug">
          <span class="font-semibold">{{ it.mine ? 'You' : firstName(person(it)?.name ?? '') }}</span>
          <span class="text-mute">{{ ` ${activityPhrase(it).verb} ` }}</span>
          <span class="font-semibold tabular-nums">{{ activityPhrase(it).what }}</span>
          <span v-if="it.distanceM && it.distanceM >= 100 && it.movingTimeSec" class="text-mute tabular-nums">{{ ` · ${formatDuration(it.movingTimeSec)}` }}</span>
        </p>
        <p class="mt-0.5 truncate text-[12px] text-mute-2">{{ detail(it) }}</p>
      </div>
      <span v-if="it.reactions.total" class="inline-flex shrink-0 items-center gap-0.5 text-[12px] text-mute tabular-nums" :aria-label="`${it.reactions.total} reaction${it.reactions.total === 1 ? '' : 's'}`">
        <FriendsReactionGlyph v-for="k in kinds(it)" :key="k" :kind="k" :size="14" />
        <span class="ml-0.5">{{ it.reactions.total }}</span>
      </span>
      <FriendsReactButton v-if="!it.mine" class="shrink-0" compact align="right" :mine="it.reactions.mine" :owner-name="firstName(person(it)?.name ?? '')" @react="(k) => emit('react', it, k)" />
      <NuxtLink v-else-if="it.externalId" :to="`/activities/${it.externalId}`" class="shrink-0 rounded-full p-1.5 text-mute hover:text-ink focus-coral" :aria-label="`Open ${it.title}`">
        <svg viewBox="0 0 24 24" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
      </NuxtLink>
    </li>
  </ul>
</template>

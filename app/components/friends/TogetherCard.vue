<script setup lang="ts">
import { formatDuration } from '~/composables/useFormat'
import { sportColor, sportLabel, sportTint } from '~/utils/sport'
import { activityPhrase, cardStats, effortBand, firstName } from './format'
import { HIGHLIGHT_ICON } from './icons'
import { REACTION_KINDS, type ApiFeedItem, type FriendPerson, type ReactionKind } from '~~/shared/friends'

/**
 * A session done together, told as one story: art on top (my own route as
 * two strands when I was there and it had GPS; otherwise the athletes' lanes
 * merging into one), then a sentence ("You & Emma ran 11.9 km together"),
 * the shared numbers, and one small fact per athlete. Reacting reacts to
 * every friend's side of it.
 */
const props = defineProps<{ items: ApiFeedItem[]; people: Record<string, FriendPerson> }>()
const emit = defineEmits<{ react: [item: ApiFeedItem, kind: ReactionKind | null] }>()

// Me first, then feed order.
const sides = computed(() => [...props.items].sort((a, b) => Number(b.mine) - Number(a.mine)))
const lead = computed(() => sides.value[0]!)
const sport = computed(() => lead.value.sport)
const color = computed(() => sportColor(sport.value))
const person = (it: ApiFeedItem) => props.people[it.ownerId]
const nameOf = (it: ApiFeedItem) => (it.mine ? 'You' : firstName(person(it)?.name ?? ''))

const names = computed(() => {
  const n = sides.value.map(nameOf)
  return n.length > 1 ? `${n.slice(0, -1).join(', ')} & ${n.at(-1)}` : (n[0] ?? '')
})
const phrase = computed(() => activityPhrase(lead.value))
const TOD: Record<string, string> = { morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening' }
const tod = computed(() => props.items.find((i) => i.timeOfDay)?.timeOfDay ?? null)

const togetherSec = computed(() => Math.max(0, ...props.items.map((i) => i.together?.togetherSec ?? 0)))
const planned = computed(() => props.items.every((i) => i.together?.source === 'planned'))
const shortest = computed(() => Math.min(...props.items.map((i) => i.movingTimeSec ?? Infinity)))
const wholeWay = computed(() => togetherSec.value > 0 && togetherSec.value >= 0.9 * shortest.value)
const togetherLine = computed(() =>
  planned.value ? 'Planned together' : wholeWay.value ? 'Side by side the whole way' : `Side by side for ${formatDuration(togetherSec.value)}`,
)

/** The shared numbers, from the lead side (mine when I was there). */
const facts = computed(() => {
  const s = cardStats(lead.value)
  const time = s.small.find((x) => x.label === 'Time')?.value
  const pace = s.small.find((x) => x.label === 'Pace' || x.label === 'Speed')?.value
  const climb = s.small.find((x) => x.label === 'Climb')?.value
  return [time, pace, climb ? `${climb} up` : null].filter(Boolean) as string[]
})

/** One small fact per athlete: their best highlight, else how hard it was for them. */
function chip(it: ApiFeedItem): { icon: string | null; text: string } {
  const h = it.highlights[0]
  if (h) return { icon: HIGHLIGHT_ICON[h.kind], text: h.label }
  const e = ['swim', 'bike', 'run'].includes(it.sport) ? effortBand(it.intensity, it.sport) : null
  if (e) return { icon: null, text: `${e.label} for ${it.mine ? 'you' : 'them'}` }
  return { icon: null, text: formatDuration(it.movingTimeSec) }
}

// My route, when I was part of it and it had GPS.
const mineSide = computed(() => props.items.find((i) => i.mine && i.hasRoute) ?? null)
const routeMissing = ref(false)
const showRoute = computed(() => !!mineSide.value && !routeMissing.value)

// Reactions: the friends' sides of the session.
const friendSides = computed(() => props.items.filter((i) => !i.mine))
const myReaction = computed(() => friendSides.value.find((i) => i.reactions.mine)?.reactions.mine ?? null)
function react(kind: ReactionKind | null) {
  for (const it of friendSides.value) emit('react', it, kind)
}
const reactionTotal = computed(() => props.items.reduce((s, i) => s + i.reactions.total, 0))
const reactionKinds = computed(() =>
  REACTION_KINDS.filter((k) => props.items.some((i) => (i.reactions.byKind[k] ?? 0) > 0)).slice(0, 3),
)
const myOpen = computed(() => props.items.find((i) => i.mine && i.externalId) ?? null)

// Lanes art geometry (viewBox 600 × 150): each athlete starts on their own lane and merges into one.
const laneYs = computed(() => {
  const n = sides.value.length
  return sides.value.map((_, i) => 30 + (i * 90) / Math.max(1, n - 1))
})
</script>

<template>
  <article class="tcard card relative overflow-hidden p-2" :aria-label="`${names} ${phrase.verb} ${phrase.what} together`">
    <!-- Art -->
    <FriendsRouteArt v-if="showRoute" :workout-id="mineSide!.workoutId" :sport="sport" together class="h-48 md:h-60" @missing="routeMissing = true">
      <span class="absolute left-3 top-3 flex -space-x-2.5">
        <UiUserAvatar v-for="it in sides" :key="it.workoutId" :size="34" :name="person(it)?.name" :image="person(it)?.image ?? null" class="ring-[3px] ring-surface" />
      </span>
    </FriendsRouteArt>
    <div v-else class="relative h-36 md:h-44 overflow-hidden rounded-2xl" :style="{ background: sportTint(sport, 0.06) }">
      <svg viewBox="0 0 600 150" preserveAspectRatio="none" class="absolute inset-0 h-full w-full" aria-hidden="true">
        <path
          v-for="(y, i) in laneYs"
          :key="i"
          class="lane"
          :d="`M40 ${y} C 190 ${y}, 220 75, 330 75`"
          fill="none"
          :stroke="color"
          :stroke-opacity="i === 0 ? 1 : 0.55"
          stroke-width="3"
          stroke-linecap="round"
          pathLength="1"
          vector-effect="non-scaling-stroke"
        />
        <path class="lane merged" d="M330 75 H585" fill="none" :stroke="color" stroke-width="7" stroke-linecap="round" pathLength="1" vector-effect="non-scaling-stroke" />
      </svg>
      <span
        v-for="(it, i) in sides"
        :key="it.workoutId"
        class="absolute -translate-x-1/2 -translate-y-1/2"
        :style="{ left: `${(40 / 600) * 100}%`, top: `${(laneYs[i]! / 150) * 100}%` }"
      >
        <UiUserAvatar :size="30" :name="person(it)?.name" :image="person(it)?.image ?? null" class="ring-[3px] ring-surface" />
      </span>
    </div>

    <!-- Story -->
    <div class="px-3 pt-3.5 pb-2 md:px-4">
      <p class="text-[11px] font-mono uppercase tracking-mono text-mute-2">
        <span :style="{ color }">{{ sportLabel(sport) }}</span><template v-if="tod"> · {{ TOD[tod] }}</template> · {{ togetherLine }}
      </p>
      <h3 class="mt-1.5 font-display font-bold text-[22px] md:text-[26px] leading-[1.12] tracking-tight">
        <span>{{ names }}</span>
        <span class="text-mute font-semibold">{{ ` ${phrase.verb} ` }}</span>
        <span class="whitespace-nowrap">{{ phrase.what }}</span>
        <span class="text-mute font-semibold">{{ ' together' }}</span>
      </h3>
      <p v-if="facts.length" class="mt-1.5 text-[14px] text-ink-2 tabular-nums">{{ facts.join(' · ') }}</p>

      <ul class="mt-3 flex flex-wrap gap-1.5">
        <li v-for="it in sides" :key="it.workoutId" class="inline-flex items-center gap-1.5 rounded-full bg-bg py-1 pl-1 pr-3 text-[12px] text-ink-2">
          <UiUserAvatar :size="20" :name="person(it)?.name" :image="person(it)?.image ?? null" />
          <svg v-if="chip(it).icon" viewBox="0 0 24 24" class="h-3.5 w-3.5 shrink-0" fill="none" :stroke="color" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="chip(it).icon!" /></svg>
          <span><span class="font-semibold text-ink">{{ nameOf(it) }}</span> · {{ chip(it).text }}</span>
        </li>
      </ul>
    </div>

    <footer class="mx-3 md:mx-4 mt-1 flex min-h-[44px] items-center gap-3 border-t border-dashed border-line pt-2.5 pb-1.5">
      <FriendsReactButton
        v-if="friendSides.length"
        :mine="myReaction"
        :owner-name="friendSides.map((i) => nameOf(i)).join(' & ')"
        @react="react"
      />
      <span v-if="reactionTotal" class="inline-flex items-center gap-1 text-[12.5px] text-mute">
        <FriendsReactionGlyph v-for="k in reactionKinds" :key="k" :kind="k" :size="15" />
        <span class="ml-0.5">{{ reactionTotal }} reaction{{ reactionTotal === 1 ? '' : 's' }}</span>
      </span>
      <NuxtLink
        v-if="myOpen"
        :to="`/activities/${myOpen.externalId}`"
        class="ml-auto shrink-0 rounded-full border border-line px-3 py-1 text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink hover:border-ink transition focus-coral"
      >
        Open ↗
      </NuxtLink>
    </footer>
  </article>
</template>

<style scoped>
.tcard {
  transition: border-color 0.25s ease, box-shadow 0.3s cubic-bezier(0.16, 1, 0.3, 1);
}
.tcard:hover {
  border-color: rgb(var(--c-ink) / 0.25);
  box-shadow: 0 2px 6px rgba(38, 30, 18, 0.04), 0 14px 34px rgba(38, 30, 18, 0.08);
}
.lane {
  stroke-dasharray: 1;
  stroke-dashoffset: 1;
  animation: draw 0.9s cubic-bezier(0.4, 0.1, 0.2, 1) forwards;
}
.lane.merged {
  animation-delay: 0.8s;
}
@keyframes draw {
  to { stroke-dashoffset: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .lane { animation: none; stroke-dashoffset: 0; }
}
</style>

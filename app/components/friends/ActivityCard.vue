<script setup lang="ts">
import { SPORT_ICON, sportColor, sportLabel, sportTint } from '~/utils/sport'
import { formatDuration } from '~/composables/useFormat'
import { cardStats, firstName, namesList } from './format'
import { HIGHLIGHT_ICON } from './icons'
import { REACTION_KINDS, type ApiFeedItem, type FriendPerson, type ReactionKind } from '~~/shared/friends'

/**
 * One activity on the friends timeline: who and when, the big number, the
 * distance as beads, effort (when they share load), highlights worked out
 * from their own shared history, the "together" ribbon, and reactions.
 * Everything shown comes from the already-filtered API row (no heart rate,
 * notes or maps exist in it).
 */
const props = defineProps<{
  item: ApiFeedItem
  owner: FriendPerson
  people: Record<string, FriendPerson>
}>()
const emit = defineEmits<{ react: [item: ApiFeedItem, kind: ReactionKind | null] }>()

const me = useCurrentUser()
// My own GPS session: route art beside the numbers (owner-only, see services/friends/route.ts).
const routeMissing = ref(false)
const routeOn = computed(() => props.item.hasRoute && !routeMissing.value)
const stats = computed(() => cardStats(props.item))
const color = computed(() => sportColor(props.item.sport))
const icon = computed(() => SPORT_ICON[props.item.sport as keyof typeof SPORT_ICON] ?? SPORT_ICON.other)
const name = computed(() => (props.item.mine ? 'You' : firstName(props.owner.name)))
const partners = computed(() =>
  (props.item.together?.partnerIds ?? []).map((id) => props.people[id]).filter((p): p is FriendPerson => !!p),
)

const TOD: Record<string, { label: string; d: string }> = {
  morning: { label: 'Morning', d: 'M12 3v3M5.6 7.6 7 9M18.4 7.6 17 9M2 16h20M7 16a5 5 0 0 1 10 0M6 20h12' },
  afternoon: { label: 'Afternoon', d: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4' },
  evening: { label: 'Evening', d: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z' },
}
// IF only means something for the endurance sports.
const showEffort = computed(() => ['swim', 'bike', 'run'].includes(props.item.sport))
const tod = computed(() => (props.item.timeOfDay ? TOD[props.item.timeOfDay] : null))


const reactionKinds = computed(() =>
  REACTION_KINDS.map((k) => ({ k, n: props.item.reactions.byKind[k] ?? 0 }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n)
    .slice(0, 3),
)
const givers = computed(() =>
  props.item.reactions.fromIds.map((id) => props.people[id]).filter((p): p is FriendPerson => !!p),
)
const giversLabel = computed(() => {
  const names = givers.value.map((p) => (p.id === props.item.ownerId ? p.name : firstName(p.name)))
  const rest = props.item.reactions.total - names.length
  const all = rest > 0 ? [...names, `${rest} other${rest === 1 ? '' : 's'}`] : names
  return all.length ? `${namesList(all, 3)} reacted` : ''
})
</script>

<template>
  <article
    class="fcard card relative overflow-hidden px-4 pt-4 pb-3 md:px-5 md:pt-5"
    :style="{ '--sc': color }"
    :aria-label="`${item.title} by ${item.mine ? 'you' : owner.name}`"
  >
    <!-- Sport glow + watermark (the route art takes their place on GPS sessions) -->
    <span v-if="!routeOn" class="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full" :style="{ background: `radial-gradient(closest-side, ${sportTint(item.sport, 0.16)}, transparent)` }" aria-hidden="true" />
    <svg v-if="!routeOn" viewBox="0 0 24 24" class="watermark pointer-events-none absolute -right-5 -top-4 h-32 w-32 md:h-36 md:w-36" fill="none" :stroke="color" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path :d="icon" />
    </svg>

    <header class="relative flex items-center gap-3">
      <span class="relative shrink-0">
        <UiUserAvatar :size="40" :name="owner.name" :image="owner.image" />
        <span class="absolute -bottom-1 -right-1 flex h-[22px] w-[22px] items-center justify-center rounded-full ring-[2.5px] ring-surface" :style="{ background: color }" aria-hidden="true">
          <svg viewBox="0 0 24 24" class="h-3 w-3" fill="none" stroke="white" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path :d="icon" /></svg>
        </span>
      </span>
      <div class="min-w-0 flex-1 leading-tight">
        <p class="text-[14.5px] font-semibold truncate">{{ name }}</p>
        <div class="mt-0.5 flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-mono text-mute-2">
          <span :style="{ color }">{{ sportLabel(item.sport) }}</span>
          <template v-if="tod">
            <span aria-hidden="true">·</span>
            <svg viewBox="0 0 24 24" class="h-3.5 w-3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="tod.d" /></svg>
            <span>{{ tod.label }}</span>
          </template>
        </div>
      </div>
      <NuxtLink
        v-if="item.mine && item.externalId"
        :to="`/activities/${item.externalId}`"
        class="relative shrink-0 rounded-full border border-line bg-surface/80 px-3 py-1 text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink hover:border-ink transition focus-coral"
      >
        Open ↗
      </NuxtLink>
    </header>

    <div :class="routeOn ? 'relative mt-3.5 grid gap-4 md:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]' : ''">
      <FriendsRouteArt v-if="routeOn" :workout-id="item.workoutId" :sport="item.sport" class="h-44 md:h-auto md:min-h-[230px]" @missing="routeMissing = true" />
      <div class="min-w-0">
    <h3 class="relative font-display font-bold text-[19px] md:text-[20px] leading-[1.15] tracking-tight" :class="routeOn ? 'mt-0.5' : 'mt-3.5 pr-10'">{{ item.title }}</h3>

    <div class="relative mt-3 flex flex-wrap items-end gap-x-7 gap-y-3">
      <div class="leading-none">
        <span class="font-display font-extrabold tracking-[-0.03em] text-[52px] md:text-[60px]">{{ stats.big.value }}</span>
        <span v-if="stats.big.unit" class="ml-1 font-display font-bold text-[20px] md:text-[22px] text-mute">{{ stats.big.unit }}</span>
      </div>
      <dl class="flex flex-wrap gap-x-5 gap-y-1.5 pb-1.5">
        <div v-for="s in stats.small" :key="s.label">
          <dt class="text-[10px] font-mono uppercase tracking-mono text-mute-2">{{ s.label }}</dt>
          <dd class="text-[14.5px] font-semibold tabular-nums whitespace-nowrap">{{ s.value }}</dd>
        </div>
      </dl>
    </div>

    <div class="relative mt-3.5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <FriendsBeads v-if="!routeOn" :item="item" class="min-w-0 flex-1 basis-[180px]" />
      <FriendsEffortMeter v-if="item.intensity != null && showEffort" :intensity="item.intensity" :sport="item.sport" class="basis-[170px]" />
    </div>

    <ul v-if="item.highlights.length || (item.together && partners.length)" class="relative mt-3.5 flex flex-wrap gap-2" aria-label="Highlights">
      <li
        v-for="(h, i) in item.highlights"
        :key="h.kind"
        class="stamp inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-mono uppercase tracking-mono text-ink"
        :style="{ background: sportTint(item.sport, 0.08), borderColor: sportTint(item.sport, 0.45), '--tilt': i % 2 ? '1deg' : '-1.2deg' }"
      >
        <svg viewBox="0 0 24 24" class="h-3.5 w-3.5 shrink-0" fill="none" :stroke="color" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="HIGHLIGHT_ICON[h.kind]" /></svg>
        {{ h.label }}
      </li>
      <li
        v-if="item.together && partners.length"
        class="inline-flex items-center gap-2 rounded-full bg-positive-soft text-positive pl-1 pr-3 py-0.5 text-[11px] font-mono uppercase tracking-mono"
        :title="`Trained together with ${partners.map((p) => p.name).join(', ')}`"
      >
        <span class="flex -space-x-1.5" aria-hidden="true">
          <UiUserAvatar :size="20" :name="owner.name" :image="owner.image" class="ring-2 !ring-positive-soft" />
          <UiUserAvatar v-for="p in partners.slice(0, 2)" :key="p.id" :size="20" :name="p.name" :image="p.image" class="ring-2 !ring-positive-soft" />
        </span>
        With {{ partners.map((p) => (p.id === me?.id ? 'you' : firstName(p.name))).join(' & ') }}<template v-if="item.together.togetherSec && item.together.togetherSec >= 60"> · {{ formatDuration(item.together.togetherSec) }}</template>
      </li>
    </ul>
      </div>
    </div>

    <footer class="relative mt-3.5 flex min-h-[40px] items-center gap-3 border-t border-dashed border-line pt-3">
      <FriendsReactButton v-if="!item.mine" :mine="item.reactions.mine" :owner-name="firstName(owner.name)" @react="(k) => emit('react', item, k)" />

      <div v-if="item.reactions.total" class="flex min-w-0 items-center gap-2" :title="giversLabel">
        <span v-if="givers.length" class="flex -space-x-1.5" aria-hidden="true">
          <UiUserAvatar v-for="p in givers.slice(0, 3)" :key="p.id" :size="22" :name="p.name" :image="p.image" class="ring-2 !ring-surface" />
        </span>
        <span class="flex items-center -space-x-0.5 text-ink-2" aria-hidden="true">
          <FriendsReactionGlyph v-for="x in reactionKinds" :key="x.k" :kind="x.k" :size="16" />
        </span>
        <span class="truncate text-[12.5px] text-mute">
          <span class="sr-only">{{ giversLabel }}. </span>
          <span aria-hidden="true">{{ item.reactions.total }} reaction{{ item.reactions.total === 1 ? '' : 's' }}</span>
        </span>
      </div>
      <span v-else-if="item.mine" class="text-[12px] text-mute-2">No reactions yet</span>
    </footer>
  </article>
</template>

<style scoped>
.fcard {
  transition: border-color 0.25s ease, box-shadow 0.3s cubic-bezier(0.16, 1, 0.3, 1);
}
.fcard:hover {
  border-color: rgb(var(--c-ink) / 0.25);
  box-shadow: 0 2px 6px rgba(38, 30, 18, 0.04), 0 14px 34px rgba(38, 30, 18, 0.08);
}
.watermark {
  opacity: 0.09;
  transform: rotate(-10deg);
  transition: transform 0.6s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.4s ease;
}
.fcard:hover .watermark {
  opacity: 0.14;
  transform: rotate(-4deg) scale(1.06);
}
.stamp {
  border-width: 1.5px;
  border-style: dashed;
  transform: rotate(var(--tilt));
}
@media (prefers-reduced-motion: reduce) {
  .watermark,
  .fcard:hover .watermark {
    transition: none;
    transform: rotate(-10deg);
  }
}
</style>

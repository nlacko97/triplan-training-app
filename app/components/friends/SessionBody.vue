<script setup lang="ts">
import { SPORT_ICON, sportColor, sportLabel } from '~/utils/sport'
import { dateLabel, firstName } from './format'
import { PIN_ICON } from './icons'
import type { ApiSharedSession } from '~~/shared/friends'

/** The shared summary of a "train with…" session: date block, title, place, people, warnings. */
defineProps<{ session: ApiSharedSession }>()
const STATUS = { invited: 'Invited', accepted: 'In', declined: 'Declined' } as const
</script>

<template>
  <div class="flex gap-3.5">
    <div
      class="shrink-0 self-start w-14 rounded-xl border border-line overflow-hidden text-center leading-none"
      :aria-label="dateLabel(session.date)"
    >
      <div class="py-1 text-[10px] font-mono uppercase tracking-mono text-white" :style="{ background: sportColor(session.sport) }">
        {{ dateLabel(session.date).split(' ')[0] }}
      </div>
      <div class="pt-1.5 font-display font-extrabold text-[22px]">{{ session.date.slice(8).replace(/^0/, '') }}</div>
      <div class="pb-1.5 text-[10px] font-mono uppercase tracking-mono text-mute-2">{{ dateLabel(session.date).split(' ')[2] }}</div>
    </div>

    <div class="min-w-0 flex-1">
      <div class="flex items-center gap-2 text-[11px] font-mono uppercase tracking-mono" :style="{ color: sportColor(session.sport) }">
        <svg viewBox="0 0 24 24" class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path :d="SPORT_ICON[session.sport]" />
        </svg>
        {{ sportLabel(session.sport) }}
        <span v-if="session.startTime" class="text-mute-2">· {{ session.startTime }}</span>
        <span v-if="session.durationMin" class="text-mute-2">· {{ session.durationMin }} min</span>
      </div>
      <h3 class="font-display font-bold text-[18px] leading-tight mt-0.5">{{ session.title }}</h3>
      <p v-if="session.location" class="text-[13px] text-mute mt-0.5 inline-flex items-center gap-1">
        <svg viewBox="0 0 24 24" class="h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="PIN_ICON" /></svg>
        {{ session.location }}
      </p>
      <p v-if="session.note" class="text-[13px] text-ink-2 mt-1 leading-snug">{{ session.note }}</p>

      <p v-if="session.hasWorkout" class="mt-1.5 text-[12px] text-mute">
        Structured workout · {{ session.warnings.length ? 'fixed numbers' : 'your own paces and power' }}
      </p>
      <p v-for="w in session.warnings" :key="w" class="mt-1 text-[12.5px] text-warn leading-snug">{{ w }}</p>

      <ul class="mt-2.5 flex flex-wrap gap-x-4 gap-y-1.5" aria-label="Who's in">
        <li v-for="p in session.participants" :key="p.id" class="flex items-center gap-1.5 text-[12.5px]">
          <UiUserAvatar :size="22" :name="p.name" :image="p.image" />
          <span>{{ firstName(p.name) }}</span>
          <span
            class="text-[10.5px] font-mono uppercase tracking-mono"
            :class="p.status === 'accepted' ? 'text-positive' : p.status === 'declined' ? 'text-mute-2 line-through' : 'text-mute-2'"
          >
            {{ p.isOwner ? 'Host' : STATUS[p.status] }}
          </span>
        </li>
      </ul>
    </div>
  </div>
</template>

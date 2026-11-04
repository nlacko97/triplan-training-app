<script setup lang="ts">
import type { InboxItem } from './format'

/**
 * "For you": one grouped list of the things waiting on the athlete (week
 * drafts, coach suggestions, threshold updates, unanswered debriefs, profile
 * gaps, a coach nudge). Each row deep-links to the page that handles it, so
 * Home never grows a full card per item. Renders nothing when empty.
 */

defineProps<{ items: InboxItem[] }>()

const ICON: Record<InboxItem['icon'], string> = {
  draft: 'M5 4h14v16H5zM5 9h14M9 13h6M9 16h4',
  coach: 'M4 5h16v10H7l-3 4z',
  threshold: 'M3 17l6-6 4 4 8-8M15 7h6v6',
  feel: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8.5 14.5s1.3 1.5 3.5 1.5 3.5-1.5 3.5-1.5M9 9.5h.01M15 9.5h.01',
  profile: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  friends: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M17 3.2a4 4 0 0 1 0 7.6M22 21a7 7 0 0 0-5-6.7',
}
const TONE: Record<InboxItem['tone'], string> = {
  accent: 'bg-accent-soft text-accent',
  positive: 'bg-positive-soft text-positive',
  warn: 'bg-warn-soft text-warn',
  ink: 'bg-bg text-ink-2',
}
</script>

<template>
  <section v-if="items.length" aria-labelledby="inbox-h">
    <h2 id="inbox-h" class="px-1 mb-2 text-[11px] font-mono uppercase tracking-mono text-mute-2">For you</h2>
    <ul class="card-tight overflow-hidden divide-y divide-line">
      <li v-for="it in items" :key="it.key">
        <NuxtLink :to="it.to" class="flex items-center gap-3 px-4 py-3 hover:bg-bg transition focus-coral">
          <span class="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" :class="TONE[it.tone]" aria-hidden="true">
            <svg viewBox="0 0 24 24" class="w-[18px] h-[18px]" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path :d="ICON[it.icon]" />
            </svg>
          </span>
          <span class="min-w-0 flex-1">
            <span class="block text-[14px] font-medium leading-snug truncate">{{ it.title }}</span>
            <span v-if="it.detail" class="text-[12.5px] text-mute leading-snug line-clamp-2">{{ it.detail }}</span>
          </span>
          <svg viewBox="0 0 24 24" class="w-4 h-4 text-mute-2 shrink-0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
        </NuxtLink>
      </li>
    </ul>
  </section>
</template>

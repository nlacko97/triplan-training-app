<script setup lang="ts">
/**
 * One article as a list row: title, a two-line TL;DR, read time, and a tick
 * once this browser has opened it. The calm default for every Learn list;
 * evidence grades live on the article itself, not in lists.
 */
import type { ApiLearnArticleCard } from '~~/shared/learn/schema'
import { LEARN_SECTIONS } from '~~/shared/learn/schema'

const props = withDefaults(defineProps<{ article: ApiLearnArticleCard; n?: number; showTopic?: boolean; compact?: boolean; clamp?: 1 | 2 }>(), { n: undefined, compact: false, clamp: 2 })
const { ready, isRead } = useLearnRead()
const done = computed(() => ready.value && isRead(props.article.slug))
const topic = computed(() => LEARN_SECTIONS.find((s) => s.id === props.article.section)?.title ?? '')
</script>

<template>
  <NuxtLink
    :to="`/learn/${article.slug}`"
    class="group flex items-start gap-3 px-4 transition hover:bg-line/40 focus-coral"
    :class="compact ? 'py-3' : 'py-3.5'"
  >
    <span
      v-if="n !== undefined"
      class="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border font-mono text-[11px] font-semibold tnum"
      :class="done ? 'border-positive bg-positive text-bg' : 'border-line text-mute'"
    >
      <svg v-if="done" viewBox="0 0 24 24" class="h-3.5 w-3.5" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true"><path d="m5 12 5 5 9-10" /></svg>
      <template v-else>{{ n }}</template>
    </span>
    <span class="min-w-0 flex-1">
      <span v-if="showTopic" class="block text-[10.5px] font-mono uppercase tracking-mono text-mute">{{ topic }}</span>
      <span class="block text-[15px] font-semibold leading-snug text-ink group-hover:underline group-hover:underline-offset-4">{{ article.title }}</span>
      <span v-if="!compact" class="mt-0.5 text-[13px] leading-snug text-mute" :class="clamp === 1 ? 'line-clamp-1' : 'line-clamp-2'">{{ article.tldr }}</span>
    </span>
    <span class="mt-0.5 flex shrink-0 items-center gap-1.5 font-mono text-[11px] text-mute tnum">
      <span
        v-if="article.pendingReview"
        class="inline-flex items-center gap-1 rounded-full bg-warn-soft px-1.5 py-px text-[10px] uppercase tracking-mono text-warn"
        title="Health or nutrition article awaiting review by a qualified expert"
      ><span aria-hidden="true" class="h-1.5 w-1.5 rounded-full bg-warn" />Review<span class="sr-only"> pending</span></span>
      <span v-if="done && n === undefined" class="text-positive" title="Read">✓<span class="sr-only">Read</span></span>
      {{ article.readMinutes }} min
    </span>
  </NuxtLink>
</template>

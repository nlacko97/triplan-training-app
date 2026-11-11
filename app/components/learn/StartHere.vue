<script setup lang="ts">
/**
 * "New to this? Start with these 5": the Start-here path as a compact list,
 * for onboarding and other surfaces outside the Learn hub. Unwritten steps
 * show as "coming soon".
 */
import { START_HERE_PATH } from '~~/shared/learn/schema'

const { data: index } = useAsyncData('learn-index-start', () => ensureLearnIndex(), { server: false })
const steps = computed(() =>
  START_HERE_PATH.map((s) => {
    const a = index.value?.articles.find((x) => x.startHere === s.n) ?? null
    return { n: s.n, title: a?.title ?? s.title, slug: a?.slug ?? null, minutes: a?.readMinutes ?? null }
  }),
)
</script>

<template>
  <section aria-labelledby="start-here-h" class="rounded-card-tight border border-line bg-card p-4">
    <p class="text-[11px] font-mono uppercase tracking-mono text-accent">New to this?</p>
    <h2 id="start-here-h" class="mt-1 text-[15px] font-semibold text-ink">Start with these 5 short reads</h2>
    <ol class="mt-3 space-y-1.5">
      <li v-for="s in steps" :key="s.n" class="flex items-baseline gap-2.5 text-[13.5px]">
        <span class="font-mono text-[11px] font-semibold text-accent tnum">0{{ s.n }}</span>
        <NuxtLink v-if="s.slug" :to="`/learn/${s.slug}`" class="text-ink underline-offset-2 hover:underline">{{ s.title }}</NuxtLink>
        <span v-else class="text-mute">{{ s.title }} <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2">· soon</span></span>
        <span v-if="s.minutes" class="ml-auto shrink-0 font-mono text-[11px] text-mute tnum">{{ s.minutes }} min</span>
      </li>
    </ol>
    <NuxtLink to="/learn" class="mt-3 inline-block text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink">All articles →</NuxtLink>
  </section>
</template>

<script setup lang="ts">
/**
 * Home entry to Season Wrapped. Shown from 1 December to 31 January, or any
 * time with `?wrapped=1` (testing). Self-contained: renders nothing otherwise.
 */
import { wrappedSeason, wrappedYear } from '~/components/wrapped/format'

const route = useRoute()
const today = localTodayIso()
const show = computed(() => route.query.wrapped === '1' || wrappedSeason(today))
const year = computed(() => wrappedYear(today))
</script>

<template>
  <NuxtLink
    v-if="show"
    :to="`/wrapped/${year}`"
    class="group relative block overflow-hidden rounded-card bg-ink text-bg p-5 md:p-6 mb-4 focus-coral shadow-lift"
    :aria-label="`Open your ${year} Season Wrapped`"
  >
    <span class="absolute inset-0 pointer-events-none" aria-hidden="true" style="background: radial-gradient(520px 320px at 92% 0%, rgb(var(--c-accent) / 0.42), transparent 70%)" />
    <WrappedContours class="absolute inset-0 w-full h-full opacity-90 transition-transform duration-700 ease-out group-hover:scale-105" :seed="3" :rings="9" :cx="900" :cy="260" />
    <span class="relative flex items-end justify-between gap-4">
      <span class="min-w-0">
        <span class="block text-[11px] font-mono uppercase tracking-mono text-bg/65">Season Wrapped</span>
        <span class="block mt-2 font-display font-extrabold text-[52px] md:text-[60px] leading-[0.86] tracking-[-0.04em]">
          {{ String(year).slice(0, 2) }}<span class="text-transparent" style="-webkit-text-stroke: 2px rgb(var(--c-accent))">{{ String(year).slice(2) }}</span>
        </span>
        <span class="block mt-3 text-[14px] text-bg/80">Your year in motion is ready. Swipe through it, share it.</span>
      </span>
      <span class="shrink-0 w-11 h-11 rounded-full bg-accent text-white flex items-center justify-center transition-transform group-hover:translate-x-0.5">
        <svg viewBox="0 0 24 24" class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
      </span>
    </span>
  </NuxtLink>
</template>

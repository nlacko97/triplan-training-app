<script setup lang="ts">
/** A slim link card to the Wrapped, for pages other than Home (Season). */
import { wrappedYear } from './format'

const year = wrappedYear(localTodayIso())
</script>

<template>
  <NuxtLink :to="`/wrapped/${year}`" class="group flex items-center justify-between gap-3 rounded-card-tight bg-ink text-bg px-4 py-3 mb-3 focus-coral">
    <span class="flex items-center gap-3 min-w-0">
      <span class="font-display font-extrabold text-[22px] leading-none tracking-tight">{{ String(year).slice(0, 2) }}<span class="text-accent">{{ String(year).slice(2) }}</span></span>
      <span class="text-[13px] truncate">Your {{ year }} Wrapped</span>
    </span>
    <svg viewBox="0 0 24 24" class="w-4 h-4 shrink-0 transition-transform group-hover:translate-x-0.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
  </NuxtLink>
</template>

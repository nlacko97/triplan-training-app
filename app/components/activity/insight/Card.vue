<script setup lang="ts">
/**
 * One insight: a mono eyebrow, a headline number/phrase, a small visual and a
 * plain-language interpretation. Every analysis block on the page uses it so
 * the section reads as one calm, scannable sheet.
 */
defineProps<{
  eyebrow: string
  tone?: 'positive' | 'warn' | 'danger' | 'neutral'
  /** Learn article slug for a small "Why?" link under the card. */
  why?: string
}>()
</script>

<template>
  <article class="flex min-w-0 flex-col rounded-card-tight border border-line bg-card p-5">
    <h3 class="flex items-center gap-2 text-[11px] font-mono uppercase tracking-mono text-mute">
      <span
        v-if="tone && tone !== 'neutral'"
        class="h-1.5 w-1.5 rounded-full"
        :class="{ 'bg-positive': tone === 'positive', 'bg-warn': tone === 'warn', 'bg-danger': tone === 'danger' }"
        aria-hidden="true"
      />
      {{ eyebrow }}
    </h3>
    <div v-if="$slots.headline" class="mt-2.5 font-display text-[26px] font-extrabold leading-[1.02] tracking-tight text-ink tnum">
      <slot name="headline" />
    </div>
    <div v-if="$slots.default" class="flex-1" :class="$slots.headline ? 'mt-4' : 'mt-3'">
      <slot />
    </div>
    <p v-if="$slots.note" class="mt-4 text-[12.5px] leading-relaxed text-ink-2">
      <slot name="note" />
    </p>
    <LearnWhy v-if="why" :slug="why" class="mt-3 self-start" />
  </article>
</template>

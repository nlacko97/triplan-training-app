<script setup lang="ts">
type Tone = 'accent' | 'ink' | 'positive' | 'warn' | 'mute'

const props = withDefaults(
  defineProps<{
    tone?: Tone
    dot?: boolean
  }>(),
  { tone: 'mute', dot: false },
)

const toneClass: Record<Tone, string> = {
  accent: 'bg-accent-soft text-accent',
  ink: 'bg-ink text-bg',
  positive: 'bg-positive-soft text-positive',
  warn: 'bg-warn-soft text-warn',
  mute: 'bg-line text-mute',
}

const dotColor: Record<Tone, string> = {
  accent: 'bg-accent',
  ink: 'bg-accent',
  positive: 'bg-positive',
  warn: 'bg-warn',
  mute: 'bg-mute',
}
</script>

<template>
  <span class="chip font-mono" :class="toneClass[props.tone]">
    <span
      v-if="dot"
      class="w-1.5 h-1.5 rounded-full"
      :class="dotColor[props.tone]"
    />
    <slot />
  </span>
</template>

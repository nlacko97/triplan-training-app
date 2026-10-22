<script setup lang="ts">
/**
 * Uppercase mono caption — the small label above hero numbers in the mockup.
 */
withDefaults(
  defineProps<{
    size?: 'xs' | 'sm'
    tone?: 'mute' | 'mute-2' | 'accent' | 'ink'
  }>(),
  { size: 'xs', tone: 'mute' },
)
</script>

<template>
  <div
    class="font-mono uppercase"
    :class="[
      size === 'xs' ? 'text-[11px] tracking-mono' : 'text-[11px] tracking-chip',
      {
        'text-mute': tone === 'mute',
        'text-mute-2': tone === 'mute-2',
        'text-accent': tone === 'accent',
        'text-ink': tone === 'ink',
      },
    ]"
  >
    <slot />
  </div>
</template>

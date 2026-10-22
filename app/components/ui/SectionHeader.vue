<script setup lang="ts">
/**
 * Shared section header — mono eyebrow over a condensed display title, with an
 * optional trailing slot (range toggles, legends, "view all" links). Keeps the
 * editorial rhythm identical across every page.
 */
withDefaults(
  defineProps<{
    eyebrow?: string
    title?: string
    /** Display title size. */
    size?: 'sm' | 'md' | 'lg'
  }>(),
  { eyebrow: undefined, title: undefined, size: 'md' },
)
</script>

<template>
  <div class="flex items-end justify-between gap-3 flex-wrap">
    <div class="min-w-0">
      <div
        v-if="eyebrow"
        class="font-mono uppercase text-[11px] tracking-mono text-mute mb-1.5"
      >
        {{ eyebrow }}
      </div>
      <h2
        v-if="title || $slots.default"
        class="font-display font-extrabold tracking-tight leading-[0.95]"
        :class="{
          'text-[18px]': size === 'sm',
          'text-[22px] md:text-[26px]': size === 'md',
          'text-[28px] md:text-[36px]': size === 'lg',
        }"
      >
        <slot>{{ title }}</slot>
      </h2>
    </div>
    <div v-if="$slots.trailing" class="shrink-0">
      <slot name="trailing" />
    </div>
  </div>
</template>

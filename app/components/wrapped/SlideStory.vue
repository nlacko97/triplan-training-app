<script setup lang="ts">
import type { SlideCtx } from './format'

const props = defineProps<{ ctx: SlideCtx }>()
const d = computed(() => props.ctx.data)
const paras = computed(() => (props.ctx.story ?? '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean))
const chars = computed(() => (props.ctx.story ?? '').length)
const size = computed(() => (chars.value > 1000 ? 34 : chars.value > 800 ? 38 : 44))
</script>

<template>
  <WrappedFrame tone="paper" tint="accent" label="From your coach" :year="d.year" :seed="37" :cx="900" :cy="1500">
    <span class="font-display font-extrabold text-[300px] leading-[0.6] text-accent select-none wr-in" style="--i: 1" aria-hidden="true">&ldquo;</span>
    <div class="mt-[8px] space-y-[0.9em]" :style="{ fontSize: size + 'px', lineHeight: 1.42 }">
      <p v-for="(p, i) in paras" :key="i" class="wr-in text-ink" :style="{ '--i': 2 + i * 2 }">{{ p }}</p>
    </div>
    <p class="mt-[48px] font-mono text-[26px] uppercase tracking-[0.2em] text-mute wr-in" style="--i: 9">Your coach · written from your data</p>
  </WrappedFrame>
</template>

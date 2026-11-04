<script setup lang="ts">
import type { SlideCtx } from './format'

const props = defineProps<{ ctx: SlideCtx }>()
const d = computed(() => props.ctx.data)
</script>

<template>
  <WrappedFrame tone="ink" tint="accent" :label="ctx.publicView ? 'Make yours' : 'Share it'" :year="d.year" :seed="41" :cx="200" :cy="1300">
    <h2 class="font-display font-extrabold text-[150px] leading-[0.9] tracking-[-0.045em] wr-in" style="--i: 1">
      <template v-if="d.early">More to<br /><span class="text-transparent" style="-webkit-text-stroke: 6px rgb(var(--c-accent))">come.</span></template>
      <template v-else>That was<br /><span class="text-transparent" style="-webkit-text-stroke: 6px rgb(var(--c-accent))">{{ d.year }}.</span></template>
    </h2>
    <div class="relative mt-[64px] mx-auto w-[780px] h-[780px] wr-in" style="--i: 3">
      <div class="absolute left-0 top-0 rounded-[40px] overflow-hidden shadow-hero border-[3px] border-bg/20" style="width: 1080px; height: 1080px; transform: scale(0.7222); transform-origin: top left">
        <WrappedSummaryCard :ctx="ctx" format="square" />
      </div>
    </div>
    <p class="mt-[28px] text-center font-mono text-[28px] uppercase tracking-[0.18em] text-bg/65 wr-in" style="--i: 5">
      {{ ctx.publicView ? 'Your season, coached by TriPlan' : 'Share the image or the link' }}
    </p>
  </WrappedFrame>
</template>

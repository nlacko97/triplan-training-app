<script setup lang="ts">
import type { SlideCtx } from './format'

const props = defineProps<{ ctx: SlideCtx }>()
const d = computed(() => props.ctx.data)
const items = computed(() => d.value.fun!.slice(0, 3))
const suffix = (u: string) => (u === 'x' ? '×' : u === '%' ? '%' : ' days')
</script>

<template>
  <WrappedFrame tone="paper" tint="brick" label="In perspective" :year="d.year" :seed="31" :cx="200" :cy="1500">
    <div class="space-y-[56px]">
      <article v-for="(f, i) in items" :key="f.id" class="wr-in" :style="{ '--i': 1 + i * 2 }">
        <p class="font-display font-extrabold text-[230px] leading-[0.82] tracking-[-0.045em] text-brick" style="color: rgb(var(--c-sport-brick))">
          <WrappedCount :value="f.value" :decimals="Number.isInteger(f.value) ? 0 : 1" /><span class="font-sans font-light text-[120px] ml-[8px]">{{ suffix(f.unit) }}</span>
        </p>
        <p class="mt-[18px] text-[42px] leading-[1.22] text-ink-2 max-w-[880px]">{{ f.text }}</p>
      </article>
    </div>
  </WrappedFrame>
</template>

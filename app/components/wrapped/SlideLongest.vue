<script setup lang="ts">
import { sportColor } from '~/utils/sport'
import { fmtDayLong, fmtHm, type SlideCtx } from './format'

const props = defineProps<{ ctx: SlideCtx }>()
const d = computed(() => props.ctx.data)
const rows = computed(() => {
  const l = d.value.longest!
  return [
    { key: 'ride', sport: 'bike', name: 'Longest ride', v: l.ride },
    { key: 'run', sport: 'run', name: 'Longest run', v: l.run },
    { key: 'swim', sport: 'swim', name: 'Longest swim', v: l.swim },
  ].filter((r): r is typeof r & { v: NonNullable<typeof r.v> } => !!r.v)
})
const lead = computed(() => rows.value[0]?.sport ?? 'accent')
</script>

<template>
  <WrappedFrame tone="paper" :tint="lead" label="The longest days" :year="d.year" :seed="14" :cx="200" :cy="1400">
    <div class="space-y-[44px]">
      <article
        v-for="(r, i) in rows"
        :key="r.key"
        class="relative pl-[48px] wr-in"
        :style="{ '--i': 1 + i * 2 }"
      >
        <span class="absolute left-0 top-[6px] bottom-[6px] w-[14px] rounded-full" :style="{ background: sportColor(r.sport) }" />
        <p class="font-mono text-[28px] uppercase tracking-[0.2em]" :style="{ color: sportColor(r.sport) }">{{ r.name }}</p>
        <div class="flex items-end justify-between gap-[24px] mt-[6px]">
          <p class="font-display font-extrabold text-[168px] leading-[0.85] tracking-[-0.04em] whitespace-nowrap">
            <WrappedCount :value="r.v.distanceKm" :decimals="1" /><span class="text-[56px] tracking-normal text-mute ml-[10px]">km</span>
          </p>
          <p class="text-right pb-[10px] font-mono tnum whitespace-nowrap">
            <span class="block text-[44px] font-semibold">{{ fmtHm(r.v.timeSec) }}</span>
            <span class="block text-[26px] text-mute mt-[6px]">{{ fmtDayLong(r.v.date) }}</span>
          </p>
        </div>
        <p v-if="r.v.title" class="mt-[12px] text-[30px] text-mute truncate">{{ r.v.title }}</p>
      </article>
    </div>
  </WrappedFrame>
</template>

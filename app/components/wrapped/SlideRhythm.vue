<script setup lang="ts">
import { BUCKET_HOURS, BUCKET_LABEL, WEEKDAY_LONG, WEEKDAY_SHORT, type SlideCtx } from './format'

const props = defineProps<{ ctx: SlideCtx }>()
const d = computed(() => props.ctx.data)
const c = computed(() => d.value.consistency)
const r = computed(() => d.value.rhythm)
const COLS = 13
const weeks = computed(() => c.value?.weeks ?? [])
const dayMax = computed(() => Math.max(1, ...(r.value?.byWeekday ?? [1])))
</script>

<template>
  <WrappedFrame tone="paper" tint="swim" :label="c ? 'Consistency' : 'Rhythm'" :year="d.year" :seed="29" :cx="900" :cy="260">
    <template v-if="c">
      <p class="font-mono text-[30px] uppercase tracking-[0.16em] text-mute wr-in" style="--i: 1">Weeks with 3+ sessions</p>
      <p class="font-display font-extrabold leading-[0.86] tracking-[-0.04em] wr-in" style="--i: 2">
        <span class="text-[300px]"><WrappedCount :value="c.strongWeeks" /></span><span class="text-[100px] text-mute"> / {{ c.totalWeeks }}</span>
      </p>
      <div v-if="weeks.length" class="mt-[48px] grid gap-[12px]" :style="{ gridTemplateColumns: `repeat(${COLS}, 1fr)` }">
        <span
          v-for="(on, i) in weeks"
          :key="i"
          class="aspect-square rounded-[12px] wr-in"
          :class="on ? 'bg-sport-swim' : 'border-[3px] border-ink/20'"
          :style="{ '--i': 3 + Math.min(i, 30) * 0.12 }"
        />
      </div>
      <p v-if="c.longestStreakWeeks > 1" class="mt-[32px] font-display font-bold text-[48px] leading-tight wr-in" style="--i: 6">
        Longest streak: <span class="text-sport-swim">{{ c.longestStreakWeeks }} weeks</span> in a row.
      </p>
    </template>
    <template v-if="r">
      <div :class="c ? 'mt-[72px] pt-[56px] border-t-[3px] border-ink' : ''" class="wr-in" style="--i: 7">
        <p class="font-display font-extrabold text-[92px] leading-[0.95] tracking-[-0.02em]">You're {{ BUCKET_LABEL[r.hourBucket] }}.</p>
        <p class="font-mono text-[26px] uppercase tracking-[0.16em] text-mute mt-[14px]">Most sessions start {{ BUCKET_HOURS[r.hourBucket] }} · {{ WEEKDAY_LONG[r.weekday] }}s are your day</p>
        <div class="mt-[44px] flex items-end gap-[16px] h-[240px]">
          <div v-for="(n, i) in r.byWeekday" :key="i" class="flex-1 flex flex-col items-center justify-end h-full gap-[12px]">
            <div class="w-full rounded-t-[14px] wr-bar" :class="i === r.weekday ? 'bg-accent' : 'bg-ink/20'" :style="{ height: Math.max(8, (n / dayMax) * 180) + 'px', transformOrigin: 'bottom', '--i': 7 }" />
            <span class="font-mono text-[24px]" :class="i === r.weekday ? 'text-accent font-bold' : 'text-mute'">{{ WEEKDAY_SHORT[i] }}</span>
          </div>
        </div>
      </div>
    </template>
  </WrappedFrame>
</template>

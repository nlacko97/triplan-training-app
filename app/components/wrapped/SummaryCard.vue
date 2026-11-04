<script setup lang="ts">
/**
 * The shareable summary: one image with the year's headline numbers, the sport
 * split and the fitness ridge. 1080×1080 (square) or 1080×1920 (story).
 */
import { sportColor } from '~/utils/sport'
import { SPORT_ORDER, SPORT_NAME, SQUARE, STORY_H, fmtInt, fmtClock, type SlideCtx } from './format'

const props = defineProps<{ ctx: SlideCtx; format: 'square' | 'story' }>()
const d = computed(() => props.ctx.data)
const t = computed(() => d.value.totals)
const story = computed(() => props.format === 'story')
const stat = computed(() => {
  if (!t.value) return []
  const out = [
    { v: fmtInt(t.value.hours), l: 'hours' },
    { v: fmtInt(t.value.km), l: 'km' },
    { v: fmtInt(t.value.sessions), l: 'sessions' },
  ]
  if (t.value.elevationM > 0) out.push({ v: fmtInt(t.value.elevationM), l: 'm climbed' })
  return out
})
const parts = computed(() => {
  const by = t.value?.bySport ?? {}
  const total = Object.values(by).reduce((s, v) => s + (v?.hours ?? 0), 0) || 1
  return SPORT_ORDER.filter((s) => (by[s]?.hours ?? 0) > 0).map((s) => ({ sport: s, name: SPORT_NAME[s], pct: ((by[s]?.hours ?? 0) / total) * 100 }))
})
const ridge = computed(() => {
  const f = d.value.fitness
  if (!f || f.weekly.length < 3) return null
  const W = 912
  const H = story.value ? 300 : 150
  const max = Math.max(...f.weekly.map((p) => p.ctl)) * 1.08
  const pts = f.weekly.map((p, i) => [(i / (f.weekly.length - 1)) * W, H - (p.ctl / max) * H] as const)
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('')
  return { W, H, line, area: `${line}L${W},${H}L0,${H}Z` }
})
const race = computed(() => [...(d.value.races ?? [])].reverse().find((r) => r.timeSec) ?? null)
const gid = `wr-sum-${useId()}`
</script>

<template>
  <div :style="{ width: SQUARE + 'px', height: (story ? STORY_H : SQUARE) + 'px' }" class="relative">
    <WrappedFrame tone="ink" tint="accent" label="Season Wrapped" :year="d.year" :seed="story ? 3 : 6" :cx="900" :cy="300" :compact="!story">
      <p class="font-mono uppercase tracking-[0.18em] text-bg/65" :class="story ? 'text-[38px]' : 'text-[30px]'">{{ ctx.firstName }}'s</p>
      <p class="font-display font-extrabold tracking-[-0.045em] leading-[0.85]" :class="story ? 'text-[300px]' : 'text-[200px]'">
        {{ String(d.year).slice(0, 2) }}<span class="text-transparent" style="-webkit-text-stroke: 5px rgb(var(--c-accent))">{{ String(d.year).slice(2) }}</span>
      </p>
      <dl v-if="stat.length" class="grid grid-cols-2 border-t-[3px] border-bg/25" :class="story ? 'mt-[70px] pt-[44px] gap-[44px]' : 'mt-[28px] pt-[24px] gap-x-[28px] grid-cols-4'">
        <div v-for="s in stat" :key="s.l">
          <dd class="font-display font-extrabold leading-none tnum" :class="story ? 'text-[130px]' : 'text-[52px]'">{{ s.v }}</dd>
          <dt class="font-mono uppercase tracking-[0.18em] text-bg/60" :class="story ? 'text-[26px] mt-[10px]' : 'text-[20px] mt-[6px]'">{{ s.l }}</dt>
        </div>
      </dl>
      <div v-if="parts.length > 1" :class="story ? 'mt-[64px]' : 'mt-[28px]'">
        <div class="flex gap-[6px] overflow-hidden rounded-full" :class="story ? 'h-[40px]' : 'h-[26px]'">
          <span v-for="p in parts" :key="p.sport" class="h-full" :style="{ width: p.pct + '%', background: sportColor(p.sport) }" />
        </div>
        <ul class="flex flex-wrap gap-x-[30px] gap-y-[8px] font-mono text-bg/75" :class="story ? 'mt-[22px] text-[26px]' : 'mt-[14px] text-[20px]'">
          <li v-for="p in parts" :key="p.sport" class="flex items-center gap-[10px]">
            <span class="w-[16px] h-[16px] rounded-[5px]" :style="{ background: sportColor(p.sport) }" />{{ p.name }} {{ Math.round(p.pct) }}%
          </li>
        </ul>
      </div>
      <svg v-if="ridge" :viewBox="`0 0 ${ridge.W} ${ridge.H}`" :width="ridge.W" :height="ridge.H" :class="story ? 'mt-[56px]' : 'mt-[26px]'" aria-hidden="true">
        <defs>
          <linearGradient :id="gid" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="rgb(var(--c-accent))" stop-opacity="0.95" />
            <stop offset="1" stop-color="rgb(var(--c-accent))" stop-opacity="0.1" />
          </linearGradient>
        </defs>
        <path :d="ridge.area" :fill="`url(#${gid})`" />
        <path :d="ridge.line" fill="none" stroke="rgb(var(--c-bg))" stroke-width="4" stroke-linejoin="round" />
      </svg>
      <p v-if="race && story" class="mt-[48px] font-mono text-[28px] uppercase tracking-[0.14em] text-bg/80">
        {{ race.name }} · <span class="text-bg font-semibold">{{ fmtClock(race.timeSec!) }}</span>
      </p>
    </WrappedFrame>
  </div>
</template>

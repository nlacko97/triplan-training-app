<script setup lang="ts">
import type { RecordCard, RecordBadge } from '~~/server/services/records/types'
import { sportColor } from '~/utils/sport'
import { fmtRecordSub, fmtRecordValue, fmtShortDate } from './format'

const props = defineProps<{ card: RecordCard; scope: 'season' | 'all-time'; seasonLabel: string }>()

const rec = computed(() => (props.scope === 'season' ? props.card.season : props.card.allTime))
const color = computed(() =>
  props.card.category === 'bike' || props.card.category === 'run' || props.card.category === 'swim'
    ? sportColor(props.card.category)
    : 'var(--accent)',
)

const BADGE: Record<RecordBadge, { label: string; tone: 'accent' | 'positive' | 'warn' }> = {
  'new-this-week': { label: 'New this week', tone: 'positive' },
  'all-time': { label: 'All-time', tone: 'accent' },
  'season-best': { label: 'Season best', tone: 'warn' },
}

// Sparkline geometry. Null quarters leave gaps; the best quarter is marked.
const W = 160
const H = 40
const spark = computed(() => {
  const pts = props.card.progression
  const vals = pts.map((p) => p.value).filter((v): v is number => v !== null)
  if (vals.length < 2) return null
  const min = Math.min(...vals)
  const max = Math.max(...vals)
  const range = max - min || 1
  const lower = props.card.better === 'lower'
  const xy = pts.map((p, i) => {
    if (p.value === null) return null
    const norm = (p.value - min) / range
    return { x: (i / Math.max(pts.length - 1, 1)) * W, y: 4 + (lower ? norm : 1 - norm) * (H - 8), label: p.label, value: p.value }
  })
  let d = ''
  let pen = false
  for (const p of xy) {
    if (!p) {
      pen = false
      continue
    }
    d += `${pen ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)} `
    pen = true
  }
  const best = vals.reduce((a, b) => (lower ? Math.min(a, b) : Math.max(a, b)))
  return { d, dots: xy.filter((p): p is NonNullable<typeof p> => p !== null), best }
})

const sparkDesc = computed(() =>
  props.card.progression
    .filter((p) => p.value !== null)
    .map((p) => `${p.label}: ${fmtRecordValue(props.card.unit, p.value!)}`)
    .join(', '),
)
</script>

<template>
  <UiCard tight padding="p-4" class="flex flex-col gap-2.5">
    <div class="flex items-start justify-between gap-2">
      <UiMonoLabel>{{ card.label }}</UiMonoLabel>
      <div class="flex flex-wrap justify-end gap-1">
        <UiChipLabel v-for="b in card.badges" :key="b" :tone="BADGE[b].tone">{{ BADGE[b].label }}</UiChipLabel>
      </div>
    </div>

    <template v-if="rec">
      <div>
        <div class="font-display font-extrabold text-[30px] leading-none tracking-tight tnum">
          {{ fmtRecordValue(card.unit, rec.value) }}
        </div>
        <div v-if="fmtRecordSub(card, rec.value)" class="mt-1 font-mono text-[11px] text-mute tnum">
          {{ fmtRecordSub(card, rec.value) }}
        </div>
      </div>
      <div class="text-[12px] text-mute leading-snug min-w-0">
        <NuxtLink
          v-if="rec.activityId"
          :to="`/activities/${rec.activityId}`"
          class="text-ink hover:underline truncate block"
        >
          {{ rec.activityName || 'Activity' }}
        </NuxtLink>
        <span v-if="rec.date">{{ fmtShortDate(rec.date) }}</span>
      </div>
    </template>
    <div v-else class="text-[13px] text-mute py-2">
      {{ scope === 'season' ? `No ${seasonLabel} result yet` : 'No data' }}
    </div>

    <svg
      v-if="spark"
      :viewBox="`0 0 ${W} ${H}`"
      class="w-full h-10 mt-auto overflow-visible"
      role="img"
      :aria-label="`Progression by quarter. ${sparkDesc}`"
      preserveAspectRatio="none"
    >
      <path :d="spark.d" fill="none" :stroke="color" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" />
      <circle
        v-for="p in spark.dots"
        :key="p.label"
        :cx="p.x"
        :cy="p.y"
        :r="p.value === spark.best ? 3 : 1.6"
        :fill="p.value === spark.best ? color : 'var(--surface)'"
        :stroke="color"
        stroke-width="1"
      />
    </svg>
    <p v-if="card.note" class="text-[11px] text-mute leading-snug">{{ card.note }}</p>
  </UiCard>
</template>

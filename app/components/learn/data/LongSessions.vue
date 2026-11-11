<script setup lang="ts">
/**
 * "In your data" for Carbs per hour: the owner's long sessions (≥ 90 min) of
 * the last 8 weeks, each with the position-stand target for its duration and,
 * when intervals.icu estimated it, what the session burned per hour.
 * A list, not a chart: the job is "what applies to my sessions".
 */
import type { ApiLearnLongSessions } from '~~/shared/learn/yourData'
import { carbGuideline } from '~~/shared/learn/yourData'
import { fmtDay } from './chart'

const emit = defineEmits<{ state: ['loading' | 'ready' | 'empty' | 'error'] }>()
const data = ref<ApiLearnLongSessions | null>(null)

onMounted(async () => {
  emit('state', 'loading')
  try {
    data.value = await $fetch<ApiLearnLongSessions>('/api/learn/data/long-sessions')
    emit('state', data.value.sessions.length ? 'ready' : 'empty')
  } catch {
    emit('state', 'error')
  }
})

const clock = (sec: number) => `${Math.floor(sec / 3600)}:${String(Math.round((sec % 3600) / 60)).padStart(2, '0')}`
const rows = computed(() =>
  (data.value?.sessions ?? []).map((s) => {
    const g = carbGuideline(s.movingSec)
    const burnedPerH = s.carbsUsedG ? Math.round(s.carbsUsedG / (s.movingSec / 3600)) : null
    return { ...s, g, burnedPerH }
  }),
)
const sentence = computed(() => {
  const list = rows.value
  if (!list.length) return ''
  const longest = list.reduce((a, b) => (b.movingSec > a.movingSec ? b : a))
  let s = `Your longest session in the last eight weeks was ${clock(longest.movingSec)} (${sportLabel(longest.sport).toLowerCase()}, ${fmtDay(longest.date)}). For that duration the position stand says ${longest.g.text}.`
  if (longest.burnedPerH && longest.burnedPerH > longest.g.high) {
    s += ` intervals.icu estimates it burned about ${longest.burnedPerH} g/h. You don't have to replace all of it: the targets are set by what your gut can absorb, and your stored glycogen covers the gap.`
  }
  return s
})
</script>

<template>
  <div v-if="rows.length">
    <p class="text-[15px] leading-relaxed text-ink">{{ sentence }}</p>
    <ul class="mt-4 divide-y divide-line border-y border-line">
      <li v-for="s in rows" :key="s.externalId" class="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5">
        <span class="h-2 w-2 shrink-0 rounded-full" :style="{ background: sportColor(s.sport) }" aria-hidden="true" />
        <NuxtLink :to="`/activities/${s.externalId}`" class="min-w-0 flex-1 truncate text-[13.5px] font-semibold text-ink hover:underline underline-offset-2 focus-coral rounded">
          {{ s.title }}
          <span class="ml-1.5 font-mono text-[11px] font-normal text-mute">{{ fmtDay(s.date, true) }} · {{ sportLabel(s.sport) }}</span>
        </NuxtLink>
        <span class="font-mono text-[12px] text-ink tnum">{{ clock(s.movingSec) }}</span>
        <span class="w-full font-mono text-[11.5px] text-ink-2 tnum sm:w-auto sm:min-w-[11rem] sm:text-right">
          Target {{ s.g.text.replace(', from a glucose + fructose mix', '') }}<template v-if="s.burnedPerH"> · burned ~{{ s.burnedPerH }} g/h</template>
        </span>
      </li>
    </ul>
    <p class="mt-2 text-[11px] font-mono text-mute-2">Targets: 2016 ACSM/AND/DC position stand, by moving time. Burned: intervals.icu's estimate.</p>
  </div>
</template>

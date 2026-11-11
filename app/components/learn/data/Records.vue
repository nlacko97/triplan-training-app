<script setup lang="ts">
/** "In your data" for the records / power-curve articles: the owner's all-time and season bests for one sport. */
import type { ApiLearnRecords, LearnRecordCategory } from '~~/shared/learn/yourData'
import { fmtDay } from './chart'

const props = withDefaults(defineProps<{ category?: LearnRecordCategory }>(), { category: 'bike' })
const emit = defineEmits<{ state: ['loading' | 'ready' | 'empty' | 'error'] }>()
const data = ref<ApiLearnRecords | null>(null)

onMounted(async () => {
  emit('state', 'loading')
  try {
    data.value = await $fetch<ApiLearnRecords>('/api/learn/data/records', { query: { category: props.category } })
    emit('state', data.value.records.length ? 'ready' : 'empty')
  } catch {
    emit('state', 'error')
  }
})

function fmt(v: number, unit: string): string {
  if (unit === 'watts') return `${Math.round(v)} W`
  if (unit === 'duration') {
    const h = Math.floor(v / 3600)
    const m = Math.floor((v % 3600) / 60)
    const sec = Math.round(v % 60)
    return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`
  }
  if (unit === 'distance') return v >= 1000 ? `${(v / 1000).toFixed(1)} km` : `${Math.round(v)} m`
  if (unit === 'hours') return `${(v / 3600).toFixed(1)} h`
  return String(Math.round(v))
}
const rows = computed(() => data.value?.records ?? [])
const sentence = computed(() => {
  const r = rows.value
  if (!r.length) return ''
  const fresh = r.filter((x) => x.season && x.allTime && x.season.value === x.allTime.value).length
  return `${fresh} of these ${r.length} bests were set this season. Each one is cleaned of sensor and GPS glitches before it counts.`
})
</script>

<template>
  <div v-if="rows.length">
    <p class="text-[15px] leading-relaxed text-ink">{{ sentence }}</p>
    <table class="mt-4 w-full border-collapse font-mono text-[12px] tnum">
      <thead>
        <tr class="text-[11px] uppercase tracking-mono text-mute">
          <th scope="col" class="py-1 text-left font-medium">Best</th>
          <th scope="col" class="py-1 text-right font-medium">All-time</th>
          <th scope="col" class="py-1 text-right font-medium">This season</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="r in rows" :key="r.id" class="border-t border-line text-ink-2">
          <th scope="row" class="py-1.5 text-left font-medium text-ink">{{ r.label }}</th>
          <td class="py-1.5 text-right">
            <NuxtLink v-if="r.allTime?.activityId" :to="`/activities/${r.allTime.activityId}`" class="underline-offset-2 hover:underline">{{ fmt(r.allTime.value, r.unit) }}</NuxtLink>
            <template v-else-if="r.allTime">{{ fmt(r.allTime.value, r.unit) }}</template>
            <span v-if="r.allTime?.date" class="block text-[10.5px] text-mute-2">{{ fmtDay(r.allTime.date) }}</span>
          </td>
          <td class="py-1.5 text-right">{{ r.season ? fmt(r.season.value, r.unit) : '—' }}</td>
        </tr>
      </tbody>
    </table>
    <p class="mt-2 text-[12px] text-mute">Full history on <NuxtLink to="/records" class="underline underline-offset-2 hover:text-ink">Records</NuxtLink>.</p>
  </div>
</template>

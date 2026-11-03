<script setup lang="ts">
import type { ApiActivity } from '~~/shared/types/activity'
import type { ApiDebrief } from '~~/shared/schemas/debrief'
import { sportColor, sportIcon, sportLabel, sportTint } from '~/utils/sport'
import { formatDistance, formatDuration, formatPace } from '~/composables/useFormat'

/**
 * The most recent synced activity: title, the three numbers that matter for
 * its sport, and the coach's debrief summary when there is one. "How did it
 * feel?" links to the activity page, where the debrief and RPE form live.
 */
const props = defineProps<{ activity: ApiActivity; debrief: ApiDebrief | null }>()

const a = computed(() => props.activity)
const href = computed(() => `/activities/${a.value.externalId}`)

const when = computed(() => {
  const days = Math.round(
    (new Date(`${localTodayIso()}T00:00:00Z`).getTime() - new Date(`${a.value.date}T00:00:00Z`).getTime()) / 86_400_000,
  )
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 7) return new Date(`${a.value.date}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })
  return new Date(`${a.value.date}T00:00:00Z`).toLocaleDateString('en-US', { day: 'numeric', month: 'short', timeZone: 'UTC' })
})

const stats = computed(() => {
  const x = a.value
  const out: { label: string; value: string; unit?: string }[] = []
  const sec = x.movingTimeSec ?? x.durationSec
  if (sec) out.push({ label: 'Time', value: formatDuration(sec) })
  if (x.distanceM && x.distanceM > 0) {
    out.push({ label: 'Distance', value: x.sport === 'swim' ? `${Math.round(x.distanceM)} m` : formatDistance(x.distanceM) })
  }
  if (x.sport === 'run' && x.paceSecondsPerKm) out.push({ label: 'Pace', value: formatPace(x.paceSecondsPerKm), unit: '/km' })
  else if (x.sport === 'swim' && x.distanceM && sec) out.push({ label: 'Pace', value: formatPace((sec / x.distanceM) * 100), unit: '/100m' })
  else if (x.weightedAvgPower ?? x.avgPower) out.push({ label: 'Power', value: String(Math.round((x.weightedAvgPower ?? x.avgPower)!)), unit: 'W' })
  else if (x.avgHr) out.push({ label: 'HR', value: `${Math.round(x.avgHr)}` })
  if (x.trainingLoad) out.push({ label: 'Load', value: String(Math.round(x.trainingLoad)) })
  return out.slice(0, 4)
})

const summary = computed(() => (props.debrief?.status === 'ready' ? props.debrief.summary : null))
const askFeel = computed(() => !!props.debrief && !props.debrief.feel && !props.debrief.dismissed)
</script>

<template>
  <article class="card-tight p-4 md:p-5" aria-labelledby="latest-h">
    <NuxtLink :to="href" class="block group focus-coral rounded-card-tight">
      <div class="flex items-center justify-between gap-3">
        <h2 class="text-[11px] font-mono uppercase tracking-mono text-mute-2">Latest · {{ when }}</h2>
        <svg viewBox="0 0 24 24" class="w-3.5 h-3.5 text-mute-2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
      </div>
      <div class="mt-2.5 flex items-center gap-3">
        <span
          class="w-10 h-10 rounded-2xl flex items-center justify-center shrink-0"
          :style="{ background: sportTint(a.sport, 0.14), color: sportColor(a.sport) }"
          aria-hidden="true"
        >
          <svg viewBox="0 0 24 24" class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path :d="sportIcon(a.sport)" /></svg>
        </span>
        <div class="min-w-0">
          <div id="latest-h" class="font-display font-bold text-[16px] leading-tight truncate group-hover:text-accent transition">{{ a.title || sportLabel(a.sport) }}</div>
          <div class="text-[12px] text-mute">{{ sportLabel(a.sport) }}</div>
        </div>
      </div>
      <dl class="mt-3.5 grid gap-2" :style="{ gridTemplateColumns: `repeat(${Math.max(stats.length, 1)}, minmax(0, 1fr))` }">
        <div v-for="s in stats" :key="s.label" class="min-w-0">
          <dt class="text-[11px] font-mono uppercase tracking-mono text-mute-2">{{ s.label }}</dt>
          <dd class="mt-0.5 font-display font-bold text-[15px] tnum truncate">
            {{ s.value }}<span v-if="s.unit" class="ml-0.5 font-sans font-normal text-[11px] text-mute">{{ s.unit }}</span>
          </dd>
        </div>
      </dl>
      <p v-if="summary" class="mt-3 text-[13px] leading-relaxed text-ink-2 line-clamp-3">{{ summary }}</p>
    </NuxtLink>
    <div v-if="askFeel || debrief?.feel" class="mt-3 pt-3 border-t border-line flex items-center justify-between gap-3">
      <template v-if="debrief?.feel">
        <span class="text-[12.5px] text-mute truncate">
          You said<span v-if="debrief.feel.rpe" class="font-mono text-ink-2"> RPE {{ debrief.feel.rpe }}</span><span v-if="debrief.feel.note"> · {{ debrief.feel.note }}</span>
        </span>
      </template>
      <template v-else>
        <span class="text-[13px] text-ink-2">How did it feel?</span>
        <NuxtLink
          :to="`${href}#debrief-h`"
          class="shrink-0 px-3.5 py-1.5 rounded-full text-[12px] font-medium bg-ink text-bg hover:bg-accent transition focus-coral"
        >
          Rate it
        </NuxtLink>
      </template>
    </div>
  </article>
</template>

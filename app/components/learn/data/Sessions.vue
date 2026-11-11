<script setup lang="ts">
/**
 * "In your data" as a short list of the owner's recent sessions, with the
 * numbers one article explains:
 *   load       – last 14 days: load and intensity per session, plus the total
 *   power      – recent rides: NP, average power, IF and VI
 *   durability – long steady sessions: decoupling and efficiency
 * A list, not a chart: the job is "what does this look like in my sessions".
 */
import type { ApiLearnSessions, LearnSessionsKind } from '~~/shared/learn/yourData'
import { fmtDay } from './chart'

const props = withDefaults(defineProps<{ kind?: LearnSessionsKind }>(), { kind: 'load' })
const emit = defineEmits<{ state: ['loading' | 'ready' | 'empty' | 'error'] }>()
const data = ref<ApiLearnSessions | null>(null)

onMounted(async () => {
  emit('state', 'loading')
  try {
    data.value = await $fetch<ApiLearnSessions>('/api/learn/data/sessions', { query: { kind: props.kind } })
    emit('state', data.value.sessions.length ? 'ready' : 'empty')
  } catch {
    emit('state', 'error')
  }
})

const clock = (sec: number) => `${Math.floor(sec / 3600)}:${String(Math.round((sec % 3600) / 60)).padStart(2, '0')}`
const list = computed(() => data.value?.sessions ?? [])
const shown = computed(() => list.value.slice(0, 10))

const pace = (secPerKm: number | null) => (secPerKm ? `${Math.floor(secPerKm / 60)}:${String(Math.round(secPerKm % 60)).padStart(2, '0')}/km` : null)
const swimPace = (s: ApiLearnSessions['sessions'][number]) =>
  s.distanceM && s.movingSec ? (() => { const t = (s.movingSec / s.distanceM) * 100; return `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, '0')}/100m` })() : null
const j = (xs: Array<string | number | null | false | undefined>) => xs.filter((x): x is string => typeof x === 'string' && x !== '').join(' · ')

function stat(s: ApiLearnSessions['sessions'][number]): string {
  switch (props.kind) {
    case 'load':
      return j([s.load !== null && `load ${s.load}`, s.intensity && `IF ${s.intensity.toFixed(2)}`])
    case 'power': {
      const vi = s.np && s.avgPower ? (s.np / s.avgPower).toFixed(2) : null
      return j([s.np && `NP ${s.np} W`, s.avgPower && `avg ${s.avgPower} W`, s.intensity && `IF ${s.intensity.toFixed(2)}`, vi && `VI ${vi}`])
    }
    case 'durability':
      return j([s.decoupling !== null && `decoupling ${s.decoupling.toFixed(1)}%`, s.ef && `EF ${s.ef.toFixed(2)}`])
    case 'run-form':
      return j([s.cadence && `${Math.round(s.cadence * (s.cadence < 120 ? 2 : 1))} spm`, s.gctMs && `${Math.round(s.gctMs)} ms contact`, s.voMm && `${(s.voMm / 10).toFixed(1)} cm bounce`, s.runPowerW && `${Math.round(s.runPowerW)} W`])
    case 'swim':
      return j([s.distanceM && `${Math.round(s.distanceM)} m`, swimPace(s), s.swolf && `SWOLF ${Math.round(s.swolf)}`, s.strokesPerLength && `${s.strokesPerLength} strokes/length`])
    case 'zones':
      return j([s.polarizationIndex !== null && `PI ${s.polarizationIndex.toFixed(2)}${s.polarizationIndex >= 2 ? ' (polarized)' : ''}`, s.intensity && `IF ${s.intensity.toFixed(2)}`])
    case 'elevation':
      return j([s.elevationM && `+${Math.round(s.elevationM)} m ${s.elevationSource === 'device' ? 'watch' : 'used'}`, s.elevationIntervalsM && s.elevationIntervalsM !== s.elevationM && `intervals.icu +${Math.round(s.elevationIntervalsM)} m`])
    case 'moving':
      return j([`moving ${clock(s.movingSec)}`, s.elapsedSec && `elapsed ${clock(s.elapsedSec)}`, s.distanceM && s.sport === 'run' && pace((s.movingSec / s.distanceM) * 1000)])
    case 'rpe':
      return j([s.rpe !== null && `RPE ${Math.round(s.rpe)}/10`, s.sessionRpe && `session RPE ${Math.round(s.sessionRpe)}`, s.load !== null && `load ${s.load}`])
    case 'training-effect':
      return j([s.teAerobic !== null && `aerobic ${s.teAerobic.toFixed(1)}`, s.teAnaerobic !== null && `anaerobic ${s.teAnaerobic.toFixed(1)}`, s.load !== null && `load ${s.load}`])
  }
  return ''
}

const sentence = computed(() => {
  const l = list.value
  if (!l.length) return ''
  if (props.kind === 'load') {
    const total = l.reduce((a, s) => a + (s.load ?? 0), 0)
    const big = l.reduce((a, b) => ((b.load ?? 0) > (a.load ?? 0) ? b : a))
    return `Your last two weeks add up to ${total} load over ${l.length} sessions. The biggest was ${big.title} on ${fmtDay(big.date)} at ${big.load}.`
  }
  if (props.kind === 'power') {
    const vis = l.filter((s) => s.np && s.avgPower).map((s) => s.np! / s.avgPower!)
    const steadiest = vis.length ? Math.min(...vis) : null
    const surgiest = vis.length ? Math.max(...vis) : null
    const latest = l[0]!
    const gap = latest.np && latest.avgPower ? `On your latest ride, NP was ${latest.np - latest.avgPower} W above average power. ` : ''
    return `${gap}Across your recent rides, VI ran from ${steadiest?.toFixed(2) ?? '—'} (steadiest) to ${surgiest?.toFixed(2) ?? '—'} (surgiest).`
  }
  if (props.kind === 'durability') {
    const d = l.filter((s) => s.decoupling !== null)
    const durable = d.filter((s) => Math.abs(s.decoupling!) < 5).length
    return `${durable} of your last ${d.length} long steady sessions stayed under 5% decoupling.`
  }
  if (props.kind === 'run-form') {
    const g = l.filter((s) => s.gctMs).map((s) => s.gctMs!)
    return g.length ? `Your recent runs: ground contact from ${Math.round(Math.min(...g))} to ${Math.round(Math.max(...g))} ms. Faster runs usually sit at the low end, which is why TriPlan judges form against your own pace.` : 'Your recent runs with running dynamics:'
  }
  if (props.kind === 'swim') {
    const sw = l.filter((s) => s.swolf)
    return sw.length ? `Your recent swims averaged SWOLF ${Math.round(sw.reduce((a, s) => a + s.swolf!, 0) / sw.length)}. Compare it only between swims in the same pool.` : 'Your recent swims:'
  }
  if (props.kind === 'zones') {
    const pol = l.filter((s) => (s.polarizationIndex ?? 0) >= 2).length
    return `${pol} of your last ${l.length} sessions with zone data count as polarized (index 2.0 or more).`
  }
  if (props.kind === 'elevation') {
    const both = l.filter((s) => s.elevationM && s.elevationIntervalsM && s.elevationSource === 'device')
    const worst = both.reduce<(typeof both)[number] | null>((a, b) => (!a || b.elevationIntervalsM! / b.elevationM! > a.elevationIntervalsM! / a.elevationM! ? b : a), null)
    return worst ? `Biggest disagreement: ${worst.title}, ${Math.round(worst.elevationM!)} m by your watch and ${Math.round(worst.elevationIntervalsM!)} m by intervals.icu. TriPlan uses the watch.` : 'Your recent climbing, as TriPlan counts it:'
  }
  if (props.kind === 'moving') {
    const stops = l.reduce((a, s) => a + ((s.elapsedSec ?? s.movingSec) - s.movingSec), 0)
    return `In your recent sessions with stops, about ${Math.round(stops / 60)} minutes were stopped time, left out of your paces.`
  }
  if (props.kind === 'rpe') {
    const r = l.filter((s) => s.rpe !== null)
    return `You rated ${r.length} recent sessions. Average RPE ${(r.reduce((a, s) => a + s.rpe!, 0) / Math.max(1, r.length)).toFixed(1)} out of 10.`
  }
  const te = l.filter((s) => s.teAerobic !== null)
  const building = te.filter((s) => s.teAerobic! >= 3).length
  return `${building} of your last ${te.length} sessions scored 3.0 or more aerobic training effect, which your watch calls "improving".`
})
</script>

<template>
  <div v-if="list.length">
    <p class="text-[15px] leading-relaxed text-ink">{{ sentence }}</p>
    <ul class="mt-4 divide-y divide-line border-y border-line">
      <li v-for="s in shown" :key="s.externalId" class="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5">
        <span class="h-2 w-2 shrink-0 rounded-full" :style="{ background: sportColor(s.sport) }" aria-hidden="true" />
        <NuxtLink :to="`/activities/${s.externalId}`" class="min-w-0 flex-1 truncate rounded text-[13.5px] font-semibold text-ink underline-offset-2 hover:underline focus-coral">
          {{ s.title }}
          <span class="ml-1.5 font-mono text-[11px] font-normal text-mute">{{ fmtDay(s.date, true) }} · {{ clock(s.movingSec) }}</span>
        </NuxtLink>
        <span class="w-full font-mono text-[11.5px] text-ink-2 tnum sm:w-auto sm:text-right">{{ stat(s) }}</span>
      </li>
    </ul>
  </div>
</template>

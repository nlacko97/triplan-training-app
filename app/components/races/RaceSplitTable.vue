<script setup lang="ts">
import type { Prediction } from '~~/server/services/predictor/types'
import { hms, pace } from './format'

const props = defineProps<{ pred: Prediction; swimM: number; bikeM: number; runM: number }>()

const rows = computed(() => {
  const p = props.pred
  const out: Array<{ leg: string; time: number; detail: string; cum: number }> = []
  let cum = 0
  const add = (leg: string, time: number, detail: string) => {
    if (time <= 0) return
    cum += time
    out.push({ leg, time, detail, cum })
  }
  add('Swim', p.swim.timeSec, props.swimM ? `${pace(p.swim.paceSecPer100m)}/100m` : '')
  add('T1', p.t1Sec, '')
  add(
    'Bike',
    p.bike.timeSec,
    `${Math.round(p.bike.avgPowerW)} W avg · NP ${Math.round(p.bike.normalizedPowerW)} W · IF ${p.bike.intensityFactor.toFixed(2)} · TSS ${Math.round(p.bike.tss)} · ${p.bike.avgSpeedKmh.toFixed(1)} km/h`,
  )
  add('T2', p.t2Sec, '')
  add('Run', p.run.timeSec, `${pace(p.run.avgPaceSecPerKm)}/km avg · fade ${(p.run.fadePct * 100).toFixed(1)} %`)
  return out
})
</script>

<template>
  <table class="w-full text-[13px]">
    <thead>
      <tr class="text-left text-[11px] font-mono uppercase tracking-mono text-mute">
        <th class="py-1.5 pr-3 font-normal">Leg</th>
        <th class="py-1.5 pr-3 font-normal">Time</th>
        <th class="py-1.5 pr-3 font-normal">Elapsed</th>
        <th class="py-1.5 font-normal hidden md:table-cell">Detail</th>
      </tr>
    </thead>
    <tbody>
      <tr v-for="r in rows" :key="r.leg" class="border-t border-line align-top">
        <td class="py-2 pr-3 font-medium">{{ r.leg }}</td>
        <td class="py-2 pr-3 font-mono tabular-nums">{{ hms(r.time) }}</td>
        <td class="py-2 pr-3 font-mono tabular-nums text-mute">{{ hms(r.cum) }}</td>
        <td class="py-2 text-[12px] text-mute hidden md:table-cell">{{ r.detail }}</td>
      </tr>
      <tr class="border-t border-ink">
        <td class="py-2 pr-3 font-bold">Total</td>
        <td class="py-2 pr-3 font-mono tabular-nums font-bold">{{ hms(pred.totalSec) }}</td>
        <td colspan="2" />
      </tr>
    </tbody>
  </table>
</template>

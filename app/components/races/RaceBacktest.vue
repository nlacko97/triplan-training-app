<script setup lang="ts">
import type { BacktestRow } from '~~/server/services/predictor/types'
import { hms, signed } from './format'

defineProps<{ rows: BacktestRow[]; currentId: number }>()

const legs = ['swim', 't1', 'bike', 't2', 'run', 'total'] as const
const names: Record<(typeof legs)[number], string> = { swim: 'Swim', t1: 'T1', bike: 'Bike', t2: 'T2', run: 'Run', total: 'Total' }
</script>

<template>
  <div class="space-y-5">
    <div v-for="r in rows" :key="r.raceId">
      <div class="flex items-baseline justify-between gap-2 mb-1.5">
        <div class="font-display font-bold text-[15px]">
          {{ r.raceName }}
          <span v-if="r.raceId === currentId" class="text-[11px] font-mono uppercase tracking-mono text-accent ml-1">this race</span>
        </div>
        <div class="text-[11px] font-mono text-mute">
          {{ r.raceDate }} · courses {{ r.courseSource.bike }}/{{ r.courseSource.run }}
        </div>
      </div>
      <div class="overflow-x-auto">
        <table class="w-full text-[12.5px] min-w-[480px]">
          <thead>
            <tr class="text-left text-[11px] font-mono uppercase tracking-mono text-mute">
              <th class="py-1 pr-3 font-normal">Leg</th>
              <th class="py-1 pr-3 font-normal">Actual</th>
              <th class="py-1 pr-3 font-normal">Model</th>
              <th class="py-1 pr-3 font-normal">Error</th>
              <th class="py-1 pr-3 font-normal">Calibrated</th>
              <th class="py-1 font-normal">Error</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="l in legs" :key="l" class="border-t border-line" :class="{ 'font-semibold': l === 'total' }">
              <template v-if="r[l].actualSec">
                <td class="py-1.5 pr-3">{{ names[l] }}</td>
                <td class="py-1.5 pr-3 font-mono tabular-nums">{{ hms(r[l].actualSec, { short: true }) }}</td>
                <td class="py-1.5 pr-3 font-mono tabular-nums">{{ hms(r[l].predictedSec, { short: true }) }}</td>
                <td class="py-1.5 pr-3 font-mono tabular-nums" :class="Math.abs(r[l].predictedSec / r[l].actualSec! - 1) > 0.05 ? 'text-warn' : 'text-mute'">
                  {{ signed(r[l].predictedSec - r[l].actualSec!) }}
                </td>
                <td class="py-1.5 pr-3 font-mono tabular-nums">{{ hms(r[l].calibratedSec, { short: true }) }}</td>
                <td class="py-1.5 font-mono tabular-nums text-mute">{{ signed((r[l].calibratedSec ?? 0) - r[l].actualSec!) }}</td>
              </template>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
    <p class="text-[11.5px] text-mute leading-relaxed">
      Model = uncalibrated physics + intensity model with today's thresholds. Calibrated applies the per-leg
      correction learned from past races (in-sample here, so it flatters the fit). Transitions use defaults, not the actual times.
    </p>
  </div>
</template>

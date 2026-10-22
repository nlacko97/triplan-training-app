<script setup lang="ts">
import type { FuelPlan } from '~~/server/services/predictor/types'

defineProps<{ fuel: FuelPlan }>()
const legName: Record<string, string> = { swim: 'Swim', bike: 'Bike', run: 'Run', mixed: 'Mixed' }
</script>

<template>
  <div>
    <table class="w-full text-[13px]">
      <thead>
        <tr class="text-left text-[11px] font-mono uppercase tracking-mono text-mute">
          <th class="py-1.5 pr-3 font-normal">Hour</th>
          <th class="py-1.5 pr-3 font-normal">Where</th>
          <th class="py-1.5 pr-3 font-normal">Carbs</th>
          <th class="py-1.5 pr-3 font-normal">Fluid</th>
          <th class="py-1.5 font-normal">Sodium</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="h in fuel.hours" :key="h.hour" class="border-t border-line">
          <td class="py-1.5 pr-3 font-mono">{{ h.hour }}</td>
          <td class="py-1.5 pr-3">{{ legName[h.leg] }}</td>
          <td class="py-1.5 pr-3 font-mono tabular-nums">{{ h.carbsG }} g</td>
          <td class="py-1.5 pr-3 font-mono tabular-nums">{{ h.fluidMl }} ml</td>
          <td class="py-1.5 font-mono tabular-nums">{{ h.sodiumMg }} mg</td>
        </tr>
        <tr class="border-t border-ink font-semibold">
          <td class="py-1.5 pr-3" colspan="2">Total</td>
          <td class="py-1.5 pr-3 font-mono tabular-nums">{{ fuel.totalCarbsG }} g</td>
          <td class="py-1.5 pr-3 font-mono tabular-nums">{{ (fuel.totalFluidMl / 1000).toFixed(1) }} L</td>
          <td class="py-1.5 font-mono tabular-nums">{{ fuel.totalSodiumMg }} mg</td>
        </tr>
      </tbody>
    </table>
    <ul class="mt-3 space-y-1 text-[12px] text-mute leading-relaxed">
      <li>Estimated sweat rate on the bike: {{ fuel.sweatRateLPerHour }} L/h.</li>
      <li v-for="n in fuel.notes" :key="n">{{ n }}</li>
    </ul>
  </div>
</template>

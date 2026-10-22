<script setup lang="ts">
/**
 * Sport balance — load share across disciplines over the last 8 weeks. A single
 * stacked share bar plus a per-sport breakdown (hours + share). Replaces the
 * legend-only weekly-load card with something that answers "is my tri balanced?"
 */
type SportKey = 'swim' | 'bike' | 'run' | 'strength' | 'other'
type SportBalance = { sport: SportKey; hoursLast8Weeks: number; loadLast8Weeks: number; sharePct: number }
const props = defineProps<{ balance: SportBalance[] }>()


const rows = computed(() => props.balance.filter((b) => b.sharePct > 0).sort((a, b) => b.sharePct - a.sharePct))
const totalHours = computed(() => Math.round(props.balance.reduce((s, b) => s + b.hoursLast8Weeks, 0)))
const hasData = computed(() => rows.value.length > 0)
</script>

<template>
  <UiCard padding="p-5 md:p-6">
    <div class="flex items-start justify-between gap-4 mb-5 flex-wrap">
      <UiMonoLabel>Sport balance · 8 wk</UiMonoLabel>
      <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2 tnum">{{ totalHours }}h total</span>
    </div>

    <template v-if="hasData">
      <!-- Stacked share bar -->
      <div class="flex w-full h-4 rounded-full overflow-hidden mb-5 bg-line">
        <div
          v-for="r in rows"
          :key="r.sport"
          class="h-full first:rounded-l-full last:rounded-r-full transition-all"
          :style="{ width: `${r.sharePct}%`, background: sportColor(r.sport) }"
          :title="`${sportLabel(r.sport)} ${r.sharePct}%`"
        />
      </div>

      <!-- Breakdown -->
      <div class="space-y-3">
        <div v-for="r in rows" :key="r.sport" class="flex items-center gap-3">
          <span class="w-2.5 h-2.5 rounded-sm shrink-0" :style="{ background: sportColor(r.sport) }" />
          <span class="text-[12px] font-mono uppercase tracking-mono text-mute w-20 shrink-0">{{ sportLabel(r.sport) }}</span>
          <div class="flex-1 h-1.5 rounded-full bg-line/70 overflow-hidden">
            <div class="h-full rounded-full" :style="{ width: `${r.sharePct}%`, background: sportColor(r.sport) }" />
          </div>
          <span class="font-display font-bold text-[15px] tnum w-10 text-right">{{ r.sharePct }}%</span>
          <span class="text-[11px] font-mono text-mute-2 tnum w-12 text-right">{{ r.hoursLast8Weeks }}h</span>
        </div>
      </div>
    </template>

    <div v-else class="py-6 text-center text-[12px] font-mono uppercase tracking-mono text-mute-2">
      No sessions in the last 8 weeks
    </div>
  </UiCard>
</template>

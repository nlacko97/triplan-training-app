<script setup lang="ts">
/**
 * Health · Trends: ranked computed insights (GET /api/wellness/insights),
 * per-metric trend panels, HRV vs baseline and recovery vs load.
 */
import { readinessHistory } from '~/composables/useReadiness'

definePageMeta({ middleware: 'auth' })

const { history, form, loading, error, syncStatus, insightsData, insightsRange, problems, load } = useHealthData({
  form: true,
  insights: true,
})
await load()
const gate = computed(() =>
  history.value.length > 0 ? null : error.value ? 'error' : syncStatus.value && !syncStatus.value.connected ? 'connect' : null,
)

const recoveryLoadRows = computed(() => {
  const atlByDate = new Map(form.value.map((f) => [f.date, f.atl]))
  return readinessHistory(history.value, 35).map(({ entry, score }) => ({
    date: entry.date,
    atl: atlByDate.get(entry.date) ?? null,
    readiness: score,
  }))
})
</script>

<template>
  <HealthShell
    eyebrow="Trends & insights"
    :title="[`What's moving`, 'over time.']"
    :loading="loading"
    :problems="problems"
    :gate="gate"
    @retry="load"
  >
    <div class="space-y-4">
      <HealthInsightList v-if="insightsData" v-model:range="insightsRange" :insights="insightsData.insights" />
      <HealthTrendPanel v-if="insightsData && insightsData.trends.length" :trends="insightsData.trends" />
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <HealthHrvBaseline :entries="history" />
        <HealthRecoveryLoad :rows="recoveryLoadRows" />
      </div>
    </div>
  </HealthShell>
</template>

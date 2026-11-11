<script setup lang="ts">
/** Health · Daily log: every day's record, expandable (GET /api/wellness/days). */
definePageMeta({ middleware: 'auth' })
</script>

<template>
  <HealthShell eyebrow="Daily log" :title="['Every day,', 'on record.']">
    <HealthDailyLog />
  </HealthShell>
</template>

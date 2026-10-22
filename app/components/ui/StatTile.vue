<script setup lang="ts">
defineProps<{
  label: string
  value: string | number
  unit?: string
  delta?: string
  deltaTone?: 'positive' | 'warn' | 'mute'
}>()
</script>

<template>
  <div class="card-tight p-4">
    <div class="text-[11px] uppercase tracking-mono font-mono mb-1 text-mute">
      {{ label }}
    </div>
    <div class="flex items-baseline gap-1.5">
      <div class="font-display font-bold text-[34px] leading-none">{{ value }}</div>
      <div v-if="unit" class="text-[11px] font-mono text-mute">{{ unit }}</div>
    </div>
    <div
      v-if="delta"
      class="text-[11px] mt-2 font-mono"
      :class="{
        'text-positive': deltaTone === 'positive',
        'text-warn': deltaTone === 'warn',
        'text-mute': deltaTone === 'mute' || !deltaTone,
      }"
    >
      {{ delta }}
    </div>
  </div>
</template>

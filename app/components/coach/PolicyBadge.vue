<script setup lang="ts">
import type { PolicyRiskLevel } from '~~/shared/schemas/coach'

/**
 * Single-row status chip rendered top-right of every ActionCard. The tone is
 * load-bearing — green = ready to apply, amber = double-check, accent (coral)
 * = blocked. Caps + mono type to match the rest of the chip language.
 */
const props = defineProps<{ risk: PolicyRiskLevel | null; status?: 'pending' | 'applied' | 'reverted' | 'rejected' | 'failed' }>()

const tone = computed(() => {
  if (props.status === 'applied') return 'positive'
  if (props.status === 'reverted') return 'mute'
  if (props.status === 'failed') return 'warn'
  if (props.status === 'rejected') return 'accent'
  if (!props.risk) return 'mute'
  if (props.risk === 'low') return 'positive'
  if (props.risk === 'medium') return 'warn'
  return 'accent'
})

const label = computed(() => {
  if (props.status === 'applied') return 'Applied'
  if (props.status === 'reverted') return 'Reverted'
  if (props.status === 'failed') return 'Failed'
  if (props.status === 'rejected') return 'Blocked'
  if (props.risk === 'low') return 'Safe'
  if (props.risk === 'medium') return 'Review'
  if (props.risk === 'high') return 'Blocked'
  return '—'
})
</script>

<template>
  <span
    class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-mono uppercase tracking-mono"
    :class="{
      'bg-positive/10 text-positive': tone === 'positive',
      'bg-warn/10 text-warn': tone === 'warn',
      'bg-accent-soft text-accent': tone === 'accent',
      'bg-line text-mute': tone === 'mute',
    }"
  >
    <span
      class="w-1.5 h-1.5 rounded-full"
      :class="{
        'bg-positive': tone === 'positive',
        'bg-warn': tone === 'warn',
        'bg-accent': tone === 'accent',
        'bg-mute-2': tone === 'mute',
      }"
    />
    {{ label }}
  </span>
</template>

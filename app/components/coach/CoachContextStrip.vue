<script setup lang="ts">
/**
 * Always-visible status strip at the top of the chat — gives the coach
 * conversation explicit grounding: which week you're in, what phase, next
 * race countdown. Same pulsing-dot treatment as the other "live" surfaces.
 */
defineProps<{
  weekNumber: number | null
  phase: string | null
  sessionsThisWeek: number | null
  sessionsCompleted: number | null
  nextRaceName: string | null
  nextRaceDaysOut: number | null
}>()
</script>

<template>
  <div class="bg-ink text-bg rounded-card-tight px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-1.5">
    <span class="inline-flex items-center gap-1.5">
      <span class="w-1.5 h-1.5 rounded-full bg-accent pulse" />
      <span class="text-[11px] font-mono uppercase tracking-mono">Live coach</span>
    </span>
    <span v-if="weekNumber !== null" class="text-[11px] font-mono uppercase tracking-mono opacity-70">
      Week {{ weekNumber }}
    </span>
    <span v-if="phase" class="text-[11px] font-mono uppercase tracking-mono opacity-70">
      {{ phase }}
    </span>
    <span v-if="sessionsThisWeek !== null" class="text-[11px] font-mono uppercase tracking-mono opacity-70">
      {{ sessionsCompleted ?? 0 }} / {{ sessionsThisWeek }} done
    </span>
    <span
      v-if="nextRaceName"
      class="text-[11px] font-mono uppercase tracking-mono opacity-70 ml-auto truncate max-w-[60%]"
    >
      Next: {{ nextRaceName }}
      <span v-if="nextRaceDaysOut !== null && nextRaceDaysOut >= 0" class="text-accent">
        · {{ nextRaceDaysOut }}d
      </span>
    </span>
  </div>
</template>

<style scoped>
.pulse {
  animation: coachPulse 1.6s ease-in-out infinite;
}
@keyframes coachPulse {
  0%, 100% {
    opacity: 1;
    transform: scale(1);
    box-shadow: 0 0 0 0 rgb(var(--c-accent) / 0.7);
  }
  50% {
    opacity: 0.75;
    transform: scale(1.15);
    box-shadow: 0 0 0 5px rgb(var(--c-accent) / 0);
  }
}
</style>

<script setup lang="ts">
/**
 * Perceived effort vs measured intensity. RPE (1–10) as a ten-step meter and
 * intervals.icu "feel"; the note reads the gap between how it felt and what
 * the numbers say — the most useful early-warning signal for fatigue.
 */
import type { ActivityDetail } from '~~/server/services/replay/types'
import type { SessionKind } from '~~/server/services/replay/analysis'

const props = defineProps<{ activity: ActivityDetail; kind: SessionKind }>()

// intervals.icu feel: 1 = Strong … 5 = Weak.
const FEEL: Record<number, { label: string; tone: string }> = {
  1: { label: 'Strong', tone: 'text-positive' },
  2: { label: 'Good', tone: 'text-positive' },
  3: { label: 'Normal', tone: 'text-ink' },
  4: { label: 'Poor', tone: 'text-warn' },
  5: { label: 'Weak', tone: 'text-danger' },
}
const rpe = computed(() => props.activity.perceivedExertion)
const feel = computed(() => {
  const f = props.activity.feel
  return f !== null && f >= 1 && f <= 5 ? FEEL[Math.round(f)] ?? null : null
})

const HARD: SessionKind[] = ['threshold', 'vo2', 'anaerobic', 'hard', 'race', 'sweetspot']
const EASY: SessionKind[] = ['recovery', 'endurance', 'long']
const note = computed(() => {
  const r = rpe.value
  if (r === null) return feel.value ? `Felt ${feel.value.label.toLowerCase()}.` : ''
  if (HARD.includes(props.kind) && r <= 4) return 'Rated easier than the numbers say — a good sign the work is becoming routine.'
  if (EASY.includes(props.kind) && r >= 7) return 'Rated much harder than the intensity warrants — check sleep, heat, fuelling or accumulated fatigue.'
  if (EASY.includes(props.kind) && r <= 4) return 'Easy and it felt easy — exactly what an aerobic day should be.'
  return 'Perceived effort matches the measured intensity.'
})
function block(n: number): string {
  if (rpe.value === null || n > Math.round(rpe.value)) return 'var(--line)'
  return n <= 3 ? 'var(--positive)' : n <= 6 ? 'var(--sport-swim)' : n <= 8 ? 'var(--warn)' : 'var(--danger)'
}
</script>

<template>
  <ActivityInsightCard v-if="rpe !== null || feel" eyebrow="How it felt" why="session-rpe">
    <template #headline>
      <template v-if="rpe !== null">{{ Math.round(rpe) }}<span class="font-mono text-[12px] font-medium tracking-normal text-mute">/10 RPE</span></template>
      <span v-if="feel" class="ml-2 font-sans text-[15px] font-semibold tracking-normal" :class="feel.tone">{{ feel.label }}</span>
    </template>
    <div v-if="rpe !== null" aria-hidden="true">
      <div class="flex gap-1">
        <div v-for="n in 10" :key="n" class="h-3 flex-1 rounded-[3px]" :style="{ background: block(n) }" />
      </div>
      <div class="mt-1.5 flex justify-between text-[11px] font-mono uppercase tracking-mono text-mute-2">
        <span>Easy</span><span>Moderate</span><span>Hard</span><span>Max</span>
      </div>
    </div>
    <template #note>{{ note }}</template>
  </ActivityInsightCard>
</template>

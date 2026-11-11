<script setup lang="ts">
import { formatDuration } from '~/composables/useFormat'
import { sportColor, sportLabel } from '~/utils/sport'
import { firstName } from './format'
import type { ApiPulse, PulseBeat } from '~~/shared/friends'

/**
 * The Squad pulse as an actual heartbeat: the week (Mon → Sun) as an ECG
 * trace, one spike per session in its sport colour, taller for longer
 * sessions. The trace runs up to "now", marked by the one moving thing on
 * the card (a softly beating dot); the rest of the week is a dashed line.
 */
const props = defineProps<{ pulse: ApiPulse }>()

const W = 700
const H = 80
const BASE = 56
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const TOD_FRAC = { morning: 0.3, afternoon: 0.55, evening: 0.78 } as const

const todayIdx = computed(() => {
  const [a, b] = [props.pulse.weekStart, props.pulse.today].map((d) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)))
  return Math.min(6, Math.max(0, Math.round((b! - a!) / 86_400_000)))
})

// Where "now" is inside today. Client clock only (this widget renders client-side).
const dayFrac = ref(0.6)
onMounted(() => {
  const d = new Date()
  dayFrac.value = Math.min(0.97, Math.max(0.08, (d.getHours() + d.getMinutes() / 60) / 24))
})
const nowX = computed(() => ((todayIdx.value + dayFrac.value) / 7) * W)

type Spike = PulseBeat & { x: number; h: number; d: string; delay: number; title: string }

const spikes = computed<Spike[]>(() => {
  const used = new Map<string, number>()
  return props.pulse.beats.map((b) => {
    const slot = `${b.day}|${b.timeOfDay ?? '-'}`
    const n = used.get(slot) ?? 0
    used.set(slot, n + 1)
    const frac = b.timeOfDay ? TOD_FRAC[b.timeOfDay] : 0.5
    const x = Math.min(W - 10, ((b.day + frac) / 7) * W + n * 13)
    const h = 10 + 36 * Math.min(1, b.movingSec / (3 * 3600))
    const d = `M${x - 13} ${BASE} L${x - 8} ${BASE - 3} L${x - 5} ${BASE + 5} L${x} ${BASE - h} L${x + 5} ${BASE + 9} L${x + 9} ${BASE} L${x + 13} ${BASE}`
    const who = b.ownerId === props.pulse.people.find((p) => p.mine)?.id ? 'You' : firstName(props.pulse.info[b.ownerId]?.name ?? '')
    return {
      ...b,
      x,
      h,
      d,
      delay: Math.round((x / Math.max(nowX.value, 1)) * 1200),
      title: `${who} · ${sportLabel(b.sport)} · ${formatDuration(b.movingSec)} · ${DAYS[b.day]}`,
    }
  })
})
</script>

<template>
  <div class="heartbeat">
    <div class="relative h-[80px]">
      <svg :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none" class="absolute inset-x-0 top-0 h-[80px] w-full overflow-visible" role="img" :aria-label="`${pulse.beats.length} sessions this week`">
        <path class="trace" :d="`M0 ${BASE} H${nowX}`" stroke="var(--line)" stroke-width="2" fill="none" pathLength="1" vector-effect="non-scaling-stroke" />
        <path :d="`M${nowX} ${BASE} H${W}`" stroke="var(--line)" stroke-width="1.5" stroke-dasharray="3 5" fill="none" vector-effect="non-scaling-stroke" />
        <path
          v-for="(s, i) in spikes"
          :key="i"
          class="trace spike"
          :d="s.d"
          :stroke="sportColor(s.sport)"
          stroke-width="2.5"
          stroke-linejoin="round"
          stroke-linecap="round"
          fill="none"
          pathLength="1"
          vector-effect="non-scaling-stroke"
          :style="{ animationDelay: `${s.delay}ms` }"
        >
          <title>{{ s.title }}</title>
        </path>
      </svg>

      <!-- Now: the only thing that moves -->
      <span class="now absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent" :style="{ left: `${(nowX / W) * 100}%`, top: `${(BASE / H) * 80}px` }" aria-hidden="true" />
    </div>
    <div class="grid grid-cols-7 text-center text-[11px] text-mute-2" aria-hidden="true">
      <span v-for="(d, i) in DAYS" :key="d" :class="{ 'text-ink font-semibold': i === todayIdx }">{{ d.slice(0, 1) }}</span>
    </div>
  </div>
</template>

<style scoped>
.trace {
  stroke-dasharray: 1;
  stroke-dashoffset: 1;
  animation: draw 1.2s cubic-bezier(0.3, 0.6, 0.3, 1) forwards;
}
.spike {
  animation-duration: 0.5s;
}
.spike:hover {
  stroke-width: 4;
}
@keyframes draw {
  to { stroke-dashoffset: 0; }
}
.now::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: 999px;
  border: 1.5px solid rgb(var(--c-accent));
  animation: beat 2s cubic-bezier(0.2, 0.6, 0.3, 1) infinite;
}
@keyframes beat {
  from { transform: scale(1); opacity: 0.7; }
  to { transform: scale(2.8); opacity: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .trace {
    animation: none;
    stroke-dashoffset: 0;
  }
  .now::after { animation: none; }
}
</style>

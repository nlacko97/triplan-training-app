<script setup lang="ts">
/**
 * Plan adherence — planned vs actual training hours per week, the unused
 * `weeklyAdherence` series finally rendered. Actual bars are coloured by
 * adherence status; a planned-target tick sits on each bar so the gap is
 * legible at a glance.
 */
type Adherence = {
  weekNumber: number
  weekStart: string
  phase: string
  plannedHours: number
  actualHours: number
  adherencePct: number | null
  status: 'on_target' | 'over' | 'under' | 'missed' | 'unscored'
}
const props = defineProps<{ weeks: Adherence[] }>()

const STATUS: Record<Adherence['status'], { color: string; label: string }> = {
  on_target: { color: 'var(--positive)', label: 'On target' },
  over: { color: 'var(--sport-swim)', label: 'Over' },
  under: { color: 'var(--warn)', label: 'Under' },
  missed: { color: 'var(--danger)', label: 'Missed' },
  unscored: { color: 'var(--mute-2)', label: 'In progress' },
}

const W = 600
const H = 150
const PAD_T = 14
const PAD_B = 26
const PLOT_H = H - PAD_T - PAD_B

const chart = computed(() => {
  const ws = props.weeks
  if (ws.length === 0) return null
  const maxV = Math.max(1, ...ws.flatMap((w) => [w.plannedHours, w.actualHours])) * 1.15
  const n = ws.length
  const slot = W / n
  const bw = Math.min(46, slot * 0.52)
  const yOf = (v: number) => PAD_T + PLOT_H - (v / maxV) * PLOT_H
  const bars = ws.map((w, i) => {
    const cx = slot * i + slot / 2
    return {
      ...w,
      cx,
      x: cx - bw / 2,
      bw,
      yActual: yOf(w.actualHours),
      hActual: PAD_T + PLOT_H - yOf(w.actualHours),
      yPlanned: yOf(w.plannedHours),
      color: STATUS[w.status].color,
      label: new Date(`${w.weekStart}T00:00:00Z`).toLocaleDateString('en-US', { day: 'numeric', month: 'short' }),
    }
  })
  return { bars, baseY: PAD_T + PLOT_H, maxV }
})

const hoverIdx = ref<number | null>(null)
const hover = computed(() => (hoverIdx.value !== null && chart.value ? chart.value.bars[hoverIdx.value] ?? null : null))

const lastScored = computed(() => [...props.weeks].reverse().find((w) => w.status !== 'unscored') ?? null)
const usedStatuses = computed(() => {
  const seen = new Set(props.weeks.map((w) => w.status))
  return (Object.keys(STATUS) as Adherence['status'][]).filter((s) => seen.has(s))
})
</script>

<template>
  <UiCard v-if="chart" padding="p-5 md:p-6">
    <div class="flex items-start justify-between gap-4 mb-5 flex-wrap">
      <div>
        <UiMonoLabel class="mb-1.5">Plan adherence</UiMonoLabel>
        <div class="flex items-baseline gap-2">
          <span
            class="font-display font-extrabold text-[34px] leading-none tnum"
            :class="lastScored ? '' : 'text-mute-2'"
            :style="lastScored ? { color: STATUS[lastScored.status].color } : {}"
          >
            {{ lastScored?.adherencePct != null ? lastScored.adherencePct + '%' : '—' }}
          </span>
          <span class="text-[11px] font-mono text-mute-2">last week</span>
        </div>
      </div>
      <div class="flex items-center gap-3 flex-wrap text-[11px] font-mono uppercase tracking-mono">
        <span v-for="s in usedStatuses" :key="s" class="flex items-center gap-1.5">
          <span class="w-2 h-2 rounded-sm" :style="{ background: STATUS[s].color }" />
          <span class="text-mute">{{ STATUS[s].label }}</span>
        </span>
      </div>
    </div>

    <div class="relative">
      <svg :viewBox="`0 0 ${W} ${H}`" class="w-full h-auto" @mouseleave="hoverIdx = null">
        <line :x1="0" :x2="W" :y1="chart.baseY" :y2="chart.baseY" stroke="var(--line)" stroke-width="1" />
        <g v-for="(b, i) in chart.bars" :key="b.weekNumber" @mouseenter="hoverIdx = i">
          <!-- hover hit area -->
          <rect :x="b.cx - W / chart.bars.length / 2" :y="0" :width="W / chart.bars.length" :height="H" fill="transparent" />
          <!-- planned ghost -->
          <rect
            :x="b.x"
            :y="b.yPlanned"
            :width="b.bw"
            :height="chart.baseY - b.yPlanned"
            rx="3"
            fill="var(--ink)"
            fill-opacity="0.05"
          />
          <!-- actual -->
          <rect
            :x="b.x"
            :y="b.yActual"
            :width="b.bw"
            :height="b.hActual"
            rx="3"
            :fill="b.color"
            :opacity="hoverIdx === null || hoverIdx === i ? 1 : 0.4"
          />
          <!-- planned target tick -->
          <line :x1="b.x - 2" :x2="b.x + b.bw + 2" :y1="b.yPlanned" :y2="b.yPlanned" stroke="var(--ink)" stroke-width="1.5" stroke-dasharray="3,2" opacity="0.55" />
          <text :x="b.cx" :y="H - 8" text-anchor="middle" fill="var(--mute-2)" style="font-family: 'JetBrains Mono', monospace; font-size: 8px">{{ b.label }}</text>
        </g>
      </svg>

      <div
        v-if="hover"
        class="absolute top-0 card-tight shadow-lift px-3 py-2 text-[11px] font-mono leading-tight pointer-events-none min-w-[140px] -translate-x-1/2"
        :style="{ left: `${Math.min(85, Math.max(15, (hover.cx / W) * 100))}%` }"
      >
        <div class="text-mute uppercase tracking-mono mb-1.5">Wk {{ hover.weekNumber }} · {{ hover.label }}</div>
        <div class="flex justify-between gap-4"><span class="text-mute">Planned</span><span class="text-ink-2 font-bold tnum">{{ hover.plannedHours }}h</span></div>
        <div class="flex justify-between gap-4 mt-0.5"><span class="text-mute">Done</span><span class="font-bold tnum" :style="{ color: hover.color }">{{ hover.actualHours }}h</span></div>
        <div v-if="hover.adherencePct != null" class="flex justify-between gap-4 mt-0.5 pt-1 border-t border-line/70"><span class="text-mute">Adherence</span><span class="font-bold tnum" :style="{ color: hover.color }">{{ hover.adherencePct }}%</span></div>
      </div>
    </div>
  </UiCard>
</template>

<script setup lang="ts">
/**
 * Shared annotation layer for time-series charts. Renders an SVG <g> inside
 * the host chart's <svg>, in the host's coordinates:
 *   - plan phases as a thin band along the top (Season river colours)
 *   - races, tests, threshold changes, illness/injury and travel as glyphs on
 *     a lane under the band, with a faint guide line down the plot
 *   - hover/focus a glyph: emits `hover` with the annotation (null on leave).
 *     The HOST shows the label in its own HTML tooltip, which sits above the
 *     SVG: a label drawn inside the SVG was covered by the host's data tooltip.
 *
 * OWNER-ONLY: the data comes from /api/progress(/annotations), which carries
 * notebook items. Never mount this in a friend view.
 */
import type { Annotation, PhaseBand } from '~~/shared/progress'
import { PHASE_FILL } from '~/components/season/scale'
import { PHASE_LABELS, type PlanPhase } from '~~/shared/schemas/plan'

const props = withDefaults(
  defineProps<{
    markers: Annotation[]
    phases?: PhaseBand[]
    /** Date → x in the host's viewBox units. */
    xOf: (date: string) => number
    from: string
    to: string
    /** Plot top and bottom (host units). The band + lane sit at `top`. */
    top: number
    bottom: number
    left: number
    right: number
    /** Hide the phase band (charts that are too short). */
    showPhases?: boolean
    /** Viewbox units per CSS px, so glyphs stay the same size on screen. */
    unit?: number
  }>(),
  { phases: () => [], showPhases: true, unit: 1 },
)

const KIND_FILL: Record<Annotation['kind'], string> = {
  race: 'var(--accent)',
  test: 'var(--ink)',
  threshold: 'var(--ink-2)',
  illness: 'var(--warn)',
  injury: 'var(--warn)',
  travel: 'var(--mute)',
}

const BAND_H = computed(() => 4 * props.unit)
const LANE_Y = computed(() => props.top + (props.showPhases ? 10 : 5) * props.unit)

const bands = computed(() =>
  !props.showPhases
    ? []
    : props.phases
        .filter((p) => p.end >= props.from && p.start <= props.to)
        .map((p) => {
          const x0 = Math.max(props.left, props.xOf(p.start < props.from ? props.from : p.start))
          const x1 = Math.min(props.right, props.xOf(p.end > props.to ? props.to : p.end))
          return { key: `${p.start}-${p.phase}`, x: x0, w: Math.max(0.5, x1 - x0 - 0.6 * props.unit), fill: PHASE_FILL[p.phase] ?? 'var(--line)', label: PHASE_LABELS[p.phase as PlanPhase] ?? p.phase }
        }),
)

const glyphs = computed(() => {
  const out: Array<Annotation & { x: number; x2: number | null; key: string }> = []
  for (const m of props.markers) {
    const end = m.end ?? m.date
    if (end < props.from || m.date > props.to) continue
    const x = Math.max(props.left, Math.min(props.right, props.xOf(m.date < props.from ? props.from : m.date)))
    const x2 = m.end ? Math.min(props.right, props.xOf(m.end > props.to ? props.to : m.end)) : null
    out.push({ ...m, x, x2, key: `${m.date}-${m.kind}-${m.label.slice(0, 12)}` })
  }
  return out
})

const emit = defineEmits<{ hover: [value: { marker: Annotation; x: number } | null] }>()
const hover = ref<string | null>(null)
function setHover(g: (typeof glyphs.value)[number] | null) {
  hover.value = g ? g.key : null
  emit('hover', g ? { marker: { date: g.date, end: g.end, kind: g.kind, label: g.label, activityId: g.activityId }, x: g.x } : null)
}
const fmt = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: '2-digit' })
</script>

<template>
  <g class="tl-markers" role="list" aria-label="Annotations">
    <g v-for="b in bands" :key="b.key">
      <rect :x="b.x" :y="top" :width="b.w" :height="BAND_H" :fill="b.fill" rx="1"><title>{{ b.label }}</title></rect>
    </g>

    <g
      v-for="g in glyphs"
      :key="g.key"
      role="listitem"
      tabindex="0"
      :aria-label="`${g.kind}: ${g.label}, ${fmt(g.date)}`"
      class="tl-glyph"
      @mouseenter="setHover(g)"
      @mouseleave="setHover(null)"
      @focus="setHover(g)"
      @blur="setHover(null)"
    >
      <!-- guide line down the plot (races, tests, illness only: the rest would crowd it) -->
      <line
        v-if="g.kind === 'race' || g.kind === 'test' || g.kind === 'illness' || g.kind === 'injury' || hover === g.key"
        :x1="g.x"
        :x2="g.x"
        :y1="LANE_Y + 3 * unit"
        :y2="bottom"
        :stroke="KIND_FILL[g.kind]"
        :stroke-width="unit"
        :opacity="hover === g.key ? 0.6 : 0.18"
      />
      <!-- multi-day span -->
      <line v-if="g.x2 !== null && g.x2 > g.x" :x1="g.x" :x2="g.x2" :y1="LANE_Y" :y2="LANE_Y" :stroke="KIND_FILL[g.kind]" :stroke-width="2 * unit" stroke-linecap="round" opacity="0.55" />
      <!-- glyph: race = flag, test = diamond, threshold = up tick, illness/injury = ring, travel = dot -->
      <path v-if="g.kind === 'race'" :d="`M${g.x},${LANE_Y + 3 * unit} V${LANE_Y - 4 * unit} l${5 * unit},${2 * unit} l${-5 * unit},${2 * unit}`" :fill="KIND_FILL.race" :stroke="KIND_FILL.race" :stroke-width="unit" stroke-linejoin="round" />
      <rect v-else-if="g.kind === 'test'" :x="g.x - 2.6 * unit" :y="LANE_Y - 2.6 * unit" :width="5.2 * unit" :height="5.2 * unit" :transform="`rotate(45 ${g.x} ${LANE_Y})`" :fill="KIND_FILL.test" stroke="var(--surface)" :stroke-width="unit" />
      <path v-else-if="g.kind === 'threshold'" :d="`M${g.x - 3 * unit},${LANE_Y + 2 * unit} L${g.x},${LANE_Y - 2.5 * unit} L${g.x + 3 * unit},${LANE_Y + 2 * unit}`" fill="none" :stroke="KIND_FILL.threshold" :stroke-width="1.6 * unit" stroke-linecap="round" stroke-linejoin="round" />
      <circle v-else-if="g.kind === 'illness' || g.kind === 'injury'" :cx="g.x" :cy="LANE_Y" :r="2.8 * unit" fill="var(--surface)" :stroke="KIND_FILL[g.kind]" :stroke-width="1.6 * unit" />
      <circle v-else :cx="g.x" :cy="LANE_Y" :r="2.4 * unit" :fill="KIND_FILL[g.kind]" />
      <!-- generous hit target -->
      <rect :x="g.x - 6 * unit" :y="LANE_Y - 7 * unit" :width="12 * unit" :height="14 * unit" fill="transparent" />
    </g>

  </g>
</template>

<style scoped>
.tl-glyph {
  cursor: default;
  outline: none;
}
.tl-glyph:focus-visible circle,
.tl-glyph:focus-visible rect,
.tl-glyph:focus-visible path {
  stroke: var(--accent);
}
</style>

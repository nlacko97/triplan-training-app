<script setup lang="ts">
import type { ResolvedWorkout } from '~~/shared/workout/resolve'
import { fmtDistance, fmtDuration } from '~~/shared/workout/format'

/**
 * The workout as a list: the readable (and screen-reader) twin of the chart.
 * Repeats show once with their count. Targets are resolved to the athlete's
 * own watts / paces / bpm.
 */
const props = defineProps<{
  resolved: ResolvedWorkout
  selected?: string | null
}>()
const emit = defineEmits<{ select: [path: number[]] }>()

type Row = {
  key: string
  path: number[]
  depth: 0 | 1
  title: string
  meta: string
  labels: string[]
  zone: number | null
  flags: string[]
  header?: boolean
}

const rows = computed<Row[]>(() => {
  const first = new Map<string, (typeof props.resolved.timeline)[number]>()
  for (const s of props.resolved.timeline) {
    const k = s.path.join('.')
    if (!first.has(k)) first.set(k, s)
  }
  const out: Row[] = []
  props.resolved.doc.steps.forEach((step, i) => {
    if (step.steps) {
      out.push({
        key: `${i}`,
        path: [i],
        depth: 0,
        header: true,
        title: `${step.reps}×  ${step.text?.split('\n').pop()?.replace(/\b\d+x\b/, '').trim() || 'Repeat'}`,
        meta: fmtDuration(step.duration ?? 0),
        labels: [],
        zone: null,
        flags: [],
      })
      step.steps.forEach((_, j) => {
        const r = first.get(`${i}.${j}`)
        if (r) out.push(toRow(r, 1))
      })
    } else {
      const r = first.get(`${i}`)
      if (r) out.push(toRow(r, 0))
    }
  })
  return out
})

function toRow(s: (typeof props.resolved.timeline)[number], depth: 0 | 1): Row {
  const st = s.step
  const length = st.distance !== undefined ? fmtDistance(st.distance) : fmtDuration(s.duration)
  const extra = st.distance !== undefined ? `≈${fmtDuration(s.duration)}` : s.distance ? `≈${fmtDistance(s.distance)}` : ''
  return {
    key: s.path.join('.'),
    path: s.path,
    depth,
    title: s.text || (st.warmup ? 'Warmup' : st.cooldown ? 'Cooldown' : st.freeride ? 'Free ride' : st.maxeffort ? 'Max effort' : ''),
    meta: [length, extra].filter(Boolean).join(' · '),
    labels: s.labels,
    zone: s.zone,
    flags: [
      st.warmup && 'warmup',
      st.cooldown && 'cooldown',
      st.ramp && 'ramp (watch: one range)',
      st.freeride && 'free ride',
      st.maxeffort && 'max effort',
      st.until_lap_press && 'lap button',
      st.intensity && !['warmup', 'cooldown'].includes(st.intensity) && st.intensity,
    ].filter(Boolean) as string[],
  }
}
</script>

<template>
  <ol v-if="rows.length" class="divide-y divide-line">
    <li v-for="r in rows" :key="r.key">
      <button
        type="button"
        class="w-full text-left flex items-start gap-3 py-2 px-2 rounded transition hover:bg-bg"
        :class="[r.depth ? 'pl-7' : '', selected === r.key ? 'bg-bg' : '']"
        @click="emit('select', r.path)"
      >
        <span
          class="mt-1 w-2.5 h-2.5 rounded-sm shrink-0"
          :style="{ background: r.header ? 'transparent' : zoneColor(r.zone) }"
          aria-hidden="true"
        />
        <span class="min-w-0 flex-1">
          <span class="flex items-baseline justify-between gap-3">
            <span class="text-[13px] truncate" :class="r.header ? 'font-semibold text-ink' : 'text-ink-2'">
              {{ r.title || (r.zone ? `Z${r.zone}` : 'Step') }}
            </span>
            <span class="text-[11.5px] font-mono text-mute shrink-0">{{ r.meta }}</span>
          </span>
          <span v-if="r.labels.length || r.flags.length" class="block text-[11.5px] text-mute leading-snug mt-0.5">
            {{ r.labels.join(' · ') }}
            <span v-if="r.flags.length" class="font-mono uppercase tracking-mono text-[10px] text-mute-2 ml-1">
              {{ r.flags.join(' · ') }}
            </span>
          </span>
        </span>
      </button>
    </li>
  </ol>
</template>

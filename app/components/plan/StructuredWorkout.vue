<script setup lang="ts">
import type { SessionBlock, SessionStep, SessionTarget, PlanSessionType } from '~~/shared/schemas/plan'

/**
 * Visual workout card: the structured execution plan rendered as a horizontal
 * SVG timeline. Block widths are proportional to duration; shapes encode kind
 * (warmup ramps up, cooldown ramps down, main is a flat slab, sets render the
 * work/rest alternation explicitly with clear rest gaps).
 *
 * If the session has `target.structure.blocks` we render it directly. Otherwise
 * we *cautiously* parse the legacy `intervals` field — and give up rather than
 * lie when the parse is suspect (e.g. swim distance reps like "8×100").
 */
const props = defineProps<{
  sessionType: PlanSessionType
  durationMin: number | null
  target: SessionTarget | null | undefined
  /** Compact = inline-on-card view; full = the hero "Today" view. */
  variant?: 'compact' | 'full'
}>()

const variant = computed(() => props.variant ?? 'compact')

/* ─────────────────────────── parsing fallback ─────────────────────────── */

/**
 * Strict interval matcher: REQUIRES a time unit on the work segment so a swim
 * line like "8×100" (100 m, not 100 min) doesn't get mis-parsed. Bare numbers
 * are deliberately rejected — better to render a single main block than to
 * confidently lie about a session's structure.
 */
const INTERVAL_RX =
  /(\d+)\s*[x×]\s*([0-9.]+\s*(?:min|sec|s\b|'|")|[0-9]+:[0-9]+)\s*(?:@\s*([^,/r]+))?(?:\s*[/r]\s*([0-9.]+\s*(?:min|sec|s\b|'|")|[0-9]+:[0-9]+)\s*(?:@\s*([^,]+))?)?/i

function parseDurationToMin(raw: string): number {
  const s = raw.trim().toLowerCase()
  const colon = s.match(/^(\d+):(\d+)$/)
  if (colon) return parseInt(colon[1]!, 10) + parseInt(colon[2]!, 10) / 60
  const num = parseFloat(s)
  if (isNaN(num)) return 0
  if (/sec|s$|"/.test(s)) return num / 60
  return num
}

function parseIntervalsText(text: string, totalMin: number): SessionBlock[] | null {
  const blocks: SessionBlock[] = []

  const wuMatch = text.match(/(?:wu|warm[\s-]?up)\s*[:-]?\s*([0-9]+)\s*(?:min|')/i)
  if (wuMatch) blocks.push({ kind: 'warmup', label: 'Warm-up', durationMin: parseInt(wuMatch[1]!, 10) })

  const rep = text.match(INTERVAL_RX)
  if (rep) {
    const count = parseInt(rep[1]!, 10)
    const workMin = parseDurationToMin(rep[2]!)
    const restMin = rep[4] ? parseDurationToMin(rep[4]) : 0
    if (workMin > 0) {
      const steps: SessionStep[] = [
        { label: `${rep[2]!} work`, durationMin: workMin, target: rep[3] ? { zone: rep[3].trim() } : undefined },
      ]
      if (restMin > 0) {
        steps.push({ label: `${rep[4]!} rest`, durationMin: restMin, target: { zone: 'Z1' } })
      }
      blocks.push({
        kind: 'set',
        label: `${count} × ${rep[2]!}${rep[3] ? ` @ ${rep[3].trim()}` : ''}`,
        durationMin: count * (workMin + restMin),
        reps: { count, steps },
      })
    }
  }

  const cdMatch = text.match(/(?:cd|cool[\s-]?down)\s*[:-]?\s*([0-9]+)\s*(?:min|')/i)
  if (cdMatch) blocks.push({ kind: 'cooldown', label: 'Cool-down', durationMin: parseInt(cdMatch[1]!, 10) })

  if (blocks.length === 0) return null

  // Sanity check — the legacy parser is best-effort. If the inferred total is
  // wildly out of step with the session duration, the parse is almost certainly
  // wrong (typical case: distance-based swim reps). Bail out so we fall through
  // to a clean single-main-block synthesis rather than render a lie.
  const sum = blocks.reduce((acc, b) => acc + (b.durationMin || 0), 0)
  if (totalMin > 0 && (sum > totalMin * 1.4 || sum < totalMin * 0.4)) return null

  return blocks
}

const blocks = computed<SessionBlock[]>(() => {
  const structured = props.target?.structure?.blocks
  if (structured && structured.length > 0) return structured as SessionBlock[]

  const dur = props.durationMin ?? 0
  const fromIntervals = props.target?.intervals
    ? parseIntervalsText(props.target.intervals, dur)
    : null
  if (fromIntervals) return fromIntervals

  if (dur > 0) {
    return [
      {
        kind: 'main',
        label: 'Steady',
        durationMin: dur,
        target: {
          zone: props.target?.zone,
          rpe: props.target?.rpe,
          pace: props.target?.pacePerKm,
          power: props.target?.power,
          heartRate: props.target?.heartRate,
        },
      },
    ]
  }
  return []
})

/* ─────────────────── layout: SVG drawing ─────────────────── */

const SVG_H = 44 // compact bar height
const SVG_VBW = 1000

const totalBlockMin = computed(() => blocks.value.reduce((s, b) => s + (b.durationMin || 0), 0))

// Block x-bounds in viewBox coords.
type BlockGeom = {
  block: SessionBlock
  x0: number
  x1: number
  width: number
}

const blockGeoms = computed<BlockGeom[]>(() => {
  const total = totalBlockMin.value
  if (total === 0) return []
  const gapPct = blocks.value.length > 1 ? 0.6 : 0
  const availW = SVG_VBW - gapPct * (blocks.value.length - 1) * (SVG_VBW / 100)
  let x = 0
  return blocks.value.map((b) => {
    const w = ((b.durationMin || 0) / total) * availW
    const geom: BlockGeom = { block: b, x0: x, x1: x + w, width: w }
    x = geom.x1 + gapPct * (SVG_VBW / 100)
    return geom
  })
})

function intensity(t: { rpe?: number; zone?: string } | undefined, kind: SessionBlock['kind']): number {
  if (t?.rpe) return t.rpe
  const zone = String(t?.zone ?? '').toLowerCase()
  if (/z5|vo2|max|sprint/.test(zone)) return 9
  if (/z4|threshold|t-pace|css/.test(zone)) return 8
  if (/z3|tempo|sweet/.test(zone)) return 6
  if (/z2|endurance|aerobic/.test(zone)) return 4
  if (/z1|recovery|easy/.test(zone)) return 2
  if (kind === 'warmup' || kind === 'cooldown') return 3
  if (kind === 'set') return 8
  if (kind === 'rest') return 1
  return 5
}

function intensityHeight(i: number): number {
  // 1 → 30%, 10 → 100%
  return Math.max(0.3, Math.min(1, 0.22 + i * 0.085)) * SVG_H
}

function intensityColor(i: number, kind?: SessionBlock['kind']): string {
  if (kind === 'rest') return 'var(--line)'
  if (i >= 8) return 'var(--accent)'
  if (i >= 6) return 'var(--warn)'
  if (i >= 4) return 'var(--positive)'
  if (i >= 3) return '#6A8F76'
  return 'var(--mute-2)'
}

// SVG path generators per kind ----------------------------------------------

type BlockShape = { fill: string; d: string; pattern?: 'ramp-up' | 'ramp-down' | 'flat' | 'set' }

function shapeFor(g: BlockGeom): BlockShape {
  const b = g.block
  const i = intensity(b.target, b.kind)
  const h = intensityHeight(i)
  const top = SVG_H - h
  const color = intensityColor(i, b.kind)

  if (b.kind === 'warmup') {
    // Triangle ramp from low (left) to high (right)
    const lowH = Math.max(0.28 * SVG_H, h * 0.4)
    const lowTop = SVG_H - lowH
    return {
      fill: 'var(--mute-2)',
      pattern: 'ramp-up',
      d: `M${g.x0},${SVG_H} L${g.x0},${lowTop} L${g.x1},${top} L${g.x1},${SVG_H} Z`,
    }
  }
  if (b.kind === 'cooldown') {
    const lowH = Math.max(0.28 * SVG_H, h * 0.4)
    const lowTop = SVG_H - lowH
    return {
      fill: 'var(--mute-2)',
      pattern: 'ramp-down',
      d: `M${g.x0},${SVG_H} L${g.x0},${top} L${g.x1},${lowTop} L${g.x1},${SVG_H} Z`,
    }
  }
  if (b.kind === 'rest') {
    return {
      fill: 'var(--line)',
      pattern: 'flat',
      d: `M${g.x0},${SVG_H - 6} L${g.x0},${SVG_H} L${g.x1},${SVG_H} L${g.x1},${SVG_H - 6} Z`,
    }
  }
  // main — flat slab
  return {
    fill: color,
    pattern: 'flat',
    d: `M${g.x0},${SVG_H} L${g.x0},${top} L${g.x1},${top} L${g.x1},${SVG_H} Z`,
  }
}

// For set blocks, render each rep as alternating work + rest segments with a
// small visual gap between reps so the structure is unmistakable.
type SetSegment = { x: number; w: number; h: number; color: string; isRest: boolean }

function setSegments(g: BlockGeom): SetSegment[] {
  const b = g.block
  if (!b.reps) return []
  const stepTotal = b.reps.steps.reduce((s, x) => s + x.durationMin, 0)
  if (stepTotal === 0) return []
  const blockDur = b.reps.count * stepTotal
  const REP_GAP_VB = 1.2 // tiny visual gap between reps (in viewBox units)
  const totalGap = REP_GAP_VB * (b.reps.count - 1)
  const usable = Math.max(1, g.width - totalGap)
  let x = g.x0
  const out: SetSegment[] = []
  for (let r = 0; r < b.reps.count; r++) {
    for (let sIdx = 0; sIdx < b.reps.steps.length; sIdx++) {
      const step = b.reps.steps[sIdx]!
      const w = (step.durationMin / blockDur) * usable
      const i = intensity(step.target, 'set')
      const isRest =
        /rest|recovery|easy|z1/i.test(step.label ?? '') ||
        /z1|easy|recovery/i.test(step.target?.zone ?? '')
      const h = isRest ? Math.max(0.22 * SVG_H, intensityHeight(2) * 0.55) : intensityHeight(i)
      out.push({
        x,
        w,
        h,
        color: isRest ? '#C8C5B8' : intensityColor(i, 'set'),
        isRest,
      })
      x += w
    }
    if (r < b.reps.count - 1) x += REP_GAP_VB
  }
  return out
}

/* ─────────────── labels + targets ─────────────── */

const KIND_LABEL: Record<SessionBlock['kind'], string> = {
  warmup: 'WU',
  main: 'Main',
  set: 'Set',
  cooldown: 'CD',
  rest: 'Rest',
}

function fmtDur(min: number): string {
  if (!isFinite(min) || min <= 0) return '0'
  if (min < 1) return `${Math.round(min * 60)}s`
  if (min >= 60) {
    const h = Math.floor(Math.round(min) / 60)
    const m = Math.round(min) % 60
    return m === 0 ? `${h}h` : `${h}h ${m}m`
  }
  return `${Math.round(min)}'`
}

function blockTargets(b: SessionBlock): { label: string; value: string }[] {
  const out: { label: string; value: string }[] = []
  const t = b.target ?? {}
  if (t.zone) out.push({ label: 'Z', value: t.zone })
  if (t.pace) out.push({ label: 'pace', value: t.pace })
  if (t.power) out.push({ label: 'power', value: t.power })
  if (t.heartRate) out.push({ label: 'hr', value: t.heartRate })
  if (typeof t.rpe === 'number') out.push({ label: 'rpe', value: String(t.rpe) })
  return out
}

const totalDuration = computed(() => {
  if (totalBlockMin.value > 0) return totalBlockMin.value
  return props.durationMin ?? 0
})

function blockWidthPct(g: BlockGeom): number {
  return (g.width / SVG_VBW) * 100
}
</script>

<template>
  <div v-if="blocks.length > 0" class="workout-structure">
    <!-- Full variant heading -->
    <div v-if="variant === 'full'" class="flex items-baseline justify-between mb-2">
      <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2">
        Workout structure
      </span>
      <span class="text-[11px] font-mono tabular-nums text-mute">
        {{ blocks.length }} block{{ blocks.length === 1 ? '' : 's' }} · {{ fmtDur(totalDuration) }}
      </span>
    </div>

    <!-- SVG timeline -->
    <div class="relative">
      <svg
        :viewBox="`0 0 ${SVG_VBW} ${SVG_H}`"
        preserveAspectRatio="none"
        class="block w-full"
        :style="{ height: variant === 'full' ? '56px' : '40px' }"
      >
        <!-- Baseline -->
        <line
          x1="0" :y1="SVG_H - 0.3" :x2="SVG_VBW" :y2="SVG_H - 0.3"
          stroke="var(--line)" stroke-width="0.5"
          vector-effect="non-scaling-stroke"
        />
        <!-- Blocks -->
        <template v-for="(g, i) in blockGeoms" :key="i">
          <!-- Set: render segments individually -->
          <template v-if="g.block.kind === 'set' && g.block.reps">
            <rect
              v-for="(seg, sIdx) in setSegments(g)"
              :key="sIdx"
              :x="seg.x"
              :y="SVG_H - seg.h"
              :width="Math.max(0.4, seg.w)"
              :height="seg.h"
              :fill="seg.color"
              rx="0.6"
            />
          </template>
          <!-- Other kinds: a single shape (slab, ramp, etc.) -->
          <path
            v-else
            :d="shapeFor(g).d"
            :fill="shapeFor(g).fill"
            rx="1"
          />
          <!-- Subtle vertical separator between top-level blocks -->
          <line
            v-if="i < blockGeoms.length - 1"
            :x1="g.x1 + 0.3" y1="2" :x2="g.x1 + 0.3" :y2="SVG_H"
            stroke="var(--surface)" stroke-width="1"
            vector-effect="non-scaling-stroke"
          />
        </template>
      </svg>

      <!-- Inline labels under each block -->
      <div class="relative mt-1.5 h-[14px]">
        <div
          v-for="(g, i) in blockGeoms"
          :key="i"
          class="absolute top-0 text-center text-[11px] font-mono leading-none truncate"
          :style="{
            left: `${(g.x0 / SVG_VBW) * 100}%`,
            width: `${blockWidthPct(g)}%`,
          }"
        >
          <span class="text-mute-2 mr-0.5">{{ KIND_LABEL[g.block.kind] }}</span>
          <span class="text-ink-2 font-semibold tabular-nums">
            {{ fmtDur(g.block.durationMin || 0) }}
          </span>
        </div>
      </div>
    </div>

    <!-- Full variant: detail list ------------------------------------------- -->
    <ul v-if="variant === 'full'" class="mt-3 space-y-1.5">
      <li
        v-for="(g, i) in blockGeoms"
        :key="i"
        class="flex items-start gap-3 py-1.5 border-b border-line/40 last:border-0"
      >
        <span
          class="w-[3px] self-stretch rounded-full shrink-0 mt-1"
          :style="{ background: shapeFor(g).fill }"
        />
        <div class="min-w-0 flex-1">
          <div class="flex items-baseline gap-2 flex-wrap">
            <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2">
              {{ KIND_LABEL[g.block.kind] }}
            </span>
            <span class="font-display font-semibold text-[13px] leading-tight">
              {{ g.block.label ?? KIND_LABEL[g.block.kind] }}
            </span>
            <span class="text-[11px] font-mono font-semibold text-ink-2 tabular-nums ml-auto">
              {{ fmtDur(g.block.durationMin || 0) }}
            </span>
          </div>
          <div v-if="blockTargets(g.block).length" class="flex flex-wrap gap-1 mt-1">
            <span
              v-for="(t, j) in blockTargets(g.block)"
              :key="j"
              class="text-[11px] font-mono bg-card border border-line/70 rounded-full px-1.5 py-0.5 leading-none"
            >
              <span class="text-mute-2 mr-1 uppercase">{{ t.label }}</span>
              <span class="text-ink font-semibold">{{ t.value }}</span>
            </span>
          </div>
          <!-- Set steps -->
          <div v-if="g.block.reps" class="mt-1.5 pl-2 border-l border-line">
            <div class="text-[11px] font-mono text-mute mb-0.5">
              {{ g.block.reps.count }} × repeat
            </div>
            <div class="flex flex-wrap gap-x-3 gap-y-0.5">
              <div
                v-for="(step, sIdx) in g.block.reps.steps"
                :key="sIdx"
                class="text-[11px] flex items-baseline gap-1.5"
              >
                <span class="text-mute-2 font-mono tabular-nums shrink-0">{{ fmtDur(step.durationMin) }}</span>
                <span class="text-ink-2">{{ step.label ?? 'step' }}</span>
                <span v-if="step.target?.zone" class="text-mute font-mono text-[11px]">
                  · {{ step.target.zone }}
                </span>
              </div>
            </div>
          </div>
          <p v-if="g.block.target?.notes" class="text-[11px] text-mute mt-1 leading-snug italic">
            {{ g.block.target.notes }}
          </p>
        </div>
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
/**
 * One answer's chart (see `answerChart` in utils/landing-answers.ts). Pure SVG
 * in theme tokens: --ap-* for the app palette, --hi for the accent.
 * `narrow` draws the small-box version (phone card or phone screen).
 */
import { answerChart, answerOf, type AnswerKey } from '~/utils/landing-answers'

const props = withDefaults(defineProps<{ kind: AnswerKey; narrow?: boolean }>(), { narrow: false })
const G = computed(() => answerChart(props.narrow))
const label = computed(() => `${answerOf(props.kind).q} ${answerOf(props.kind).a}`)
</script>

<template>
  <svg :viewBox="`0 0 ${G.W} ${G.H}`" class="ac" :class="{ narrow }" role="img" :aria-label="label">
    <g v-if="kind === 'fitter'">
      <g v-for="tk in G.fit.yTicks" :key="tk.label">
        <line :x1="G.L" :x2="G.R" :y1="tk.y" :y2="tk.y" class="grid" />
        <text :x="G.L - 8" :y="tk.y + 4" class="tick" text-anchor="end">{{ tk.label }}</text>
      </g>
      <text v-for="tk in G.fit.xTicks" :key="tk.label" :x="tk.x" :y="G.B + 26" class="tick" text-anchor="middle">{{ tk.label }}</text>
      <circle v-for="(d, i) in G.fit.runs" :key="i" :cx="d.x" :cy="d.y" :r="narrow ? 3 : 4" class="dot" />
      <line :x1="G.fit.from.x" :y1="G.fit.from.y" :x2="G.fit.to.x" :y2="G.fit.to.y" class="trend" />
      <circle :cx="G.fit.from.x" :cy="G.fit.from.y" r="6" class="end end--mute" />
      <circle :cx="G.fit.to.x" :cy="G.fit.to.y" r="7" class="end" />
      <text :x="G.fit.from.x + 10" :y="G.fit.from.y + 26" class="call call--mute">5:52</text>
      <text :x="G.fit.to.x" :y="G.fit.to.y - 16" class="call" text-anchor="end">5:28 /km</text>
    </g>

    <g v-else-if="kind === 'recovered'">
      <rect :x="G.L" :y="G.hrv.band.y1" :width="G.R - G.L" :height="G.hrv.band.y2 - G.hrv.band.y1" class="band" />
      <text :x="G.L + 8" :y="G.hrv.band.y1 - 8" class="tick">your normal</text>
      <text v-for="tk in G.hrv.yTicks" :key="tk.label" :x="G.L - 8" :y="tk.y + 4" class="tick" text-anchor="end">{{ tk.label }}</text>
      <text v-for="tk in G.hrv.xTicks" :key="tk.label" :x="tk.x" :y="G.B + 26" class="tick" :text-anchor="tk.anchor">{{ tk.label }}</text>
      <circle v-for="(d, i) in G.hrv.dots" :key="i" :cx="d.x" :cy="d.y" :r="d.low ? 6 : narrow ? 3 : 4" :class="d.low ? 'dot dot--warn' : 'dot'" />
      <polyline :points="G.hrv.line" class="trend trend--thin" />
    </g>

    <g v-else-if="kind === 'easy'">
      <rect :x="G.L" :y="G.easy.zone.y1" :width="G.R - G.L" :height="G.easy.zone.y2 - G.easy.zone.y1" class="band" />
      <text :x="G.easy.zoneLabel.x" :y="G.easy.zoneLabel.y" class="tick">zone 2</text>
      <rect :x="G.easy.drift.x1" :y="G.T" :width="G.easy.drift.x2 - G.easy.drift.x1" :height="G.B - G.T" class="shade" />
      <text v-for="tk in G.easy.yTicks" :key="tk.label" :x="G.L - 8" :y="tk.y + 4" class="tick" text-anchor="end">{{ tk.label }}</text>
      <text v-for="tk in G.easy.xTicks" :key="tk.label" :x="tk.x" :y="G.B + 26" class="tick" text-anchor="middle">{{ tk.label }}</text>
      <polyline :points="G.easy.line" class="trend trend--hr" />
      <text :x="(G.easy.drift.x1 + G.easy.drift.x2) / 2" :y="G.T + 20" class="call call--warn" text-anchor="middle">drift</text>
    </g>

    <g v-else>
      <rect :x="G.L" :y="G.reps.band.y1" :width="G.R - G.L" :height="G.reps.band.y2 - G.reps.band.y1" class="band" />
      <text :x="G.reps.label.x" :y="G.reps.label.y" class="tick" text-anchor="middle">target</text>
      <g v-for="tk in G.reps.yTicks" :key="tk.label">
        <line :x1="G.L" :x2="G.R" :y1="tk.y" :y2="tk.y" class="grid" />
        <text :x="G.L - 8" :y="tk.y + 4" class="tick" text-anchor="end">{{ tk.label }}</text>
      </g>
      <g v-for="r in G.reps.reps" :key="r.name">
        <circle :cx="r.cx" :cy="r.y" r="9" class="end" />
        <text :x="r.cx" :y="r.y - 18" class="call" text-anchor="middle">{{ r.label }}</text>
        <text :x="r.cx" :y="G.B + 26" class="tick" text-anchor="middle">{{ r.name }}</text>
      </g>
    </g>
  </svg>
</template>

<style scoped>
.ac {
  display: block;
  width: 100%;
  height: auto;
  overflow: visible;
}
.grid {
  stroke: color-mix(in srgb, var(--ap-ink) 9%, transparent);
  stroke-width: 1;
}
.tick {
  fill: var(--ap-mute);
  font-family: 'JetBrains Mono', monospace;
  font-size: 13px;
}
.narrow .tick {
  font-size: 12px;
}
.band {
  fill: color-mix(in srgb, var(--hi, var(--ap-pos)) 16%, transparent);
}
.shade {
  fill: color-mix(in srgb, var(--ap-warn) 14%, transparent);
}
.dot {
  fill: color-mix(in srgb, var(--ap-ink) 40%, transparent);
}
.dot--warn {
  fill: var(--ap-warn);
}
.trend {
  fill: none;
  stroke: var(--hi, var(--ap-pos));
  stroke-width: 4;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.trend--thin {
  stroke-width: 3;
}
.trend--hr {
  stroke: var(--ap-z5);
  stroke-width: 3;
}
.end {
  fill: var(--hi, var(--ap-pos));
}
.end--mute {
  fill: var(--ap-mute);
}
.call {
  fill: var(--ap-ink);
  font-family: 'JetBrains Mono', monospace;
  font-weight: 600;
  font-size: 16px;
}
.narrow .call {
  font-size: 14px;
}
.call--mute {
  fill: var(--ap-mute);
}
.call--warn {
  fill: var(--ap-warn);
}
</style>

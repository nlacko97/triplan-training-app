<script setup lang="ts">
/**
 * The race page's plan: the bike course profile with the power target over
 * it (a little more on climbs, less on descents), predicted splits, and the
 * hourly fuel table. `v-model:watts` is the what-if; with `slider` the
 * athlete drags it here.
 */
import { COURSE, racePrediction } from '~/utils/landing-more'
const props = withDefaults(defineProps<{ slider?: boolean; fuel?: boolean }>(), { slider: true, fuel: true })
const watts = defineModel<number>('watts', { default: 185 })
const W = 600
const H = 110
const lo = 150
const hi = 420
const pts = COURSE.map((e, i) => [(i / (COURSE.length - 1)) * W, H - ((e - lo) / (hi - lo)) * H] as const)
const area = `M0,${H} ` + pts.map(([x, y]) => `L${x.toFixed(1)},${y.toFixed(1)}`).join(' ') + ` L${W},${H} Z`
const target = computed(() => {
  // power target per km: +grade bias, scaled to the chosen average
  return COURSE.map((e, i) => {
    const g = i ? e - COURSE[i - 1]! : 0
    return watts.value * (1 + Math.max(-0.12, Math.min(0.1, g * 0.012)))
  })
})
const tline = computed(() => target.value.map((w, i) => `${((i / (COURSE.length - 1)) * W).toFixed(1)},${(H - ((w - 120) / 200) * H).toFixed(1)}`).join(' '))
const pred = computed(() => racePrediction(watts.value))
void props
</script>

<template>
  <div class="ap-rp">
    <div class="h">
      <div><small>Race plan · bike</small><b>Danube 70.3</b></div>
      <div class="tot"><small>Predicted</small><b>{{ pred.total }}</b></div>
    </div>
    <svg class="prof" :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none">
      <path :d="area" class="ar" />
      <polyline :points="tline" class="tg" />
    </svg>
    <div class="axis"><span>0 km</span><span>Climb 1</span><span>Climb 2</span><span>90 km</span></div>
    <label v-if="slider" class="what">
      <span>What if I ride at <b>{{ watts }} W</b>?</span>
      <input v-model.number="watts" type="range" min="165" max="215" step="1" />
      <em :class="{ warn: pred.runFade !== 'no run fade' }">{{ pred.runFade }}</em>
    </label>
    <div class="splits">
      <span v-for="s in pred.splits" :key="s.leg" :class="{ t: !s.sport }" :style="s.sport ? { '--sc': `var(--ap-${s.sport})` } : {}"><small>{{ s.leg }}</small>{{ s.t }}</span>
    </div>
    <table v-if="fuel">
      <thead><tr><th>Hour</th><th>Where</th><th>Carbs</th><th>Fluid</th><th>Sodium</th></tr></thead>
      <tbody>
        <tr v-for="f in pred.fuel" :key="f.h"><td>{{ f.h }}</td><td>{{ f.where }}</td><td>{{ f.carbs }} g</td><td>{{ f.fluid }} ml</td><td>{{ f.sodium }} mg</td></tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.ap-rp {
  padding: 20px;
  border-radius: 22px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  text-align: left;
}
small,
th,
.axis {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ap-mute);
  font-weight: 400;
}
.h {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
}
.h b {
  display: block;
  font-family: 'Anybody', sans-serif;
  font-variation-settings: 'wdth' 90;
  font-weight: 800;
  font-size: 22px;
  letter-spacing: -0.02em;
}
.tot {
  text-align: right;
}
.tot b {
  color: var(--ap-accent);
  font-variant-numeric: tabular-nums;
}
.prof {
  display: block;
  width: 100%;
  height: 110px;
  margin-top: 14px;
}
.ar {
  fill: color-mix(in srgb, var(--ap-mute) 22%, transparent);
}
.tg {
  fill: none;
  stroke: var(--ap-bike);
  stroke-width: 2.2;
  vector-effect: non-scaling-stroke;
  transition: all 0.3s;
}
.axis {
  display: flex;
  justify-content: space-between;
  margin-top: 4px;
}
.what {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
  margin: 14px 0 4px;
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--ap-bg);
  border: 1px solid var(--ap-line);
  font-size: 13px;
}
.what b {
  color: var(--ap-bike);
  font-variant-numeric: tabular-nums;
}
.what input {
  width: 100%;
  accent-color: var(--ap-bike);
}
.what em {
  font-style: normal;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  color: var(--ap-pos);
}
.what em.warn {
  color: var(--ap-warn);
}
.splits {
  display: grid;
  grid-template-columns: 1fr 0.6fr 1fr 0.6fr 1fr;
  gap: 6px;
  margin-top: 12px;
}
.splits span {
  padding: 6px 8px;
  border-left: 3px solid var(--sc, var(--ap-line));
  font-family: 'Anybody', sans-serif;
  font-weight: 800;
  font-size: 14px;
  font-variant-numeric: tabular-nums;
}
.splits span.t {
  font-weight: 600;
  color: var(--ap-mute);
}
.splits small {
  display: block;
}
table {
  width: 100%;
  margin-top: 14px;
  border-collapse: collapse;
  font-size: 12px;
}
th {
  padding: 4px 0;
  text-align: left;
}
td {
  padding: 5px 0;
  border-top: 1px solid var(--ap-line);
  font-variant-numeric: tabular-nums;
  color: var(--ap-ink2);
}
@media (max-width: 480px) {
  .what {
    grid-template-columns: minmax(0, 1fr);
    gap: 6px;
  }
  .splits {
    grid-template-columns: repeat(3, 1fr);
  }
}
</style>

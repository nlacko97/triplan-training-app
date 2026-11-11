<script setup lang="ts">
/**
 * The activity page's plan vs actual: one column per planned step, width by
 * planned time, the tinted band is the target pace range and the marker is
 * the lap actually run (green inside the band, amber outside). Markers drop
 * in when shown; hover or tap a column to read it.
 */
import { PLAN_ACTUAL } from '~/utils/landing-more'
withDefaults(defineProps<{ show?: boolean }>(), { show: true })
const total = PLAN_ACTUAL.reduce((a, s) => a + s.min, 0)
const lo = 255
const hi = 410
const y = (v: number) => ((v - lo) / (hi - lo)) * 100
const pace = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
const sel = ref(5)
const cur = computed(() => PLAN_ACTUAL[sel.value]!)
const inBand = (s: (typeof PLAN_ACTUAL)[number]) => s.act >= s.lo && s.act <= s.hi
</script>

<template>
  <div class="ap-pa" :class="{ show }">
    <div class="h">
      <div><small>Plan vs actual</small><b>Threshold 3×1k</b></div>
      <div class="read">
        <small>{{ cur.name }}</small>
        <b :class="{ off: !inBand(cur) }">{{ pace(cur.act) }}</b>
        <span>target {{ pace(cur.lo) }}–{{ pace(cur.hi) }}</span>
      </div>
    </div>
    <div class="cols">
      <button
        v-for="(s, i) in PLAN_ACTUAL"
        :key="i"
        class="col"
        :class="{ rep: s.rep, on: sel === i }"
        :style="{ flexGrow: s.min, flexBasis: `${(s.min / total) * 100}%` }"
        :aria-label="`${s.name}: ${pace(s.act)}`"
        @mouseenter="sel = i"
        @click="sel = i"
      >
        <span class="band" :style="{ top: `${y(s.lo)}%`, height: `${y(s.hi) - y(s.lo)}%` }" />
        <i class="mk" :class="{ ok: inBand(s) }" :style="{ top: `${y(s.act)}%`, transitionDelay: `${i * 0.08}s` }" />
      </button>
    </div>
    <p class="foot">Faster is higher. 3 of 3 reps in the band; rep 3 a touch quick.</p>
  </div>
</template>

<style scoped>
.ap-pa {
  padding: 18px;
  border-radius: 22px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  text-align: left;
}
small {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.h {
  display: flex;
  justify-content: space-between;
  gap: 10px;
}
.h b {
  display: block;
  font-family: 'Anybody', sans-serif;
  font-weight: 800;
  font-size: 18px;
}
.read {
  text-align: right;
}
.read b {
  color: var(--ap-pos);
  font-variant-numeric: tabular-nums;
}
.read b.off {
  color: var(--ap-warn);
}
.read span {
  font-size: 11px;
  color: var(--ap-mute);
}
.cols {
  display: flex;
  gap: 3px;
  height: 150px;
  margin-top: 14px;
}
.col {
  position: relative;
  min-width: 10px;
  border-radius: 6px;
  background: color-mix(in srgb, var(--ap-line) 45%, transparent);
  transition: background 0.2s;
}
.col.on {
  background: color-mix(in srgb, var(--ap-line) 90%, transparent);
}
.band {
  position: absolute;
  left: 0;
  right: 0;
  background: color-mix(in srgb, var(--ap-z2) 35%, transparent);
}
.col.rep .band {
  background: color-mix(in srgb, var(--ap-z4) 40%, transparent);
}
.mk {
  position: absolute;
  left: 15%;
  right: 15%;
  height: 4px;
  margin-top: -2px;
  border-radius: 2px;
  background: var(--ap-warn);
  opacity: 0;
  transform: translateY(-30px);
  transition:
    opacity 0.4s,
    transform 0.6s cubic-bezier(0.3, 1.5, 0.5, 1);
}
.mk.ok {
  background: var(--ap-pos);
}
.show .mk {
  opacity: 1;
  transform: none;
}
.foot {
  margin: 10px 0 0;
  font-size: 12px;
  color: var(--ap-mute);
}
</style>

<script setup lang="ts">
/**
 * The Technique page's run-form scorecard: each dynamic judged at your usual
 * pace (pace removed), a status, a 7-week trend and one thing to try.
 * Tapping a row opens its note.
 */
import { RUN_FORM } from '~/utils/landing-more'
import { polyline } from '~/utils/landing-demo'
withDefaults(defineProps<{ show?: boolean }>(), { show: true })
const open = ref(1)
const LABEL = { good: 'Good', ok: 'Normal', watch: 'Watch' } as const
const rows = RUN_FORM.map((m) => ({ ...m, pts: polyline(m.trend, 80, 22) }))
</script>

<template>
  <div class="ap-fm" :class="{ show }">
    <div class="head"><b>Run form</b><span>At your usual pace · last 7 weeks</span></div>
    <button v-for="(m, i) in rows" :key="m.label" class="row" :class="{ open: open === i }" :style="{ transitionDelay: `${i * 0.08}s` }" @click="open = i">
      <span class="lab">{{ m.label }}</span>
      <svg viewBox="0 0 80 22" preserveAspectRatio="none"><polyline :points="m.pts" pathLength="1" /></svg>
      <b>{{ m.value }}<small>{{ m.unit }}</small></b>
      <em :class="m.status">{{ LABEL[m.status] }}</em>
      <p>{{ m.note }}</p>
    </button>
  </div>
</template>

<style scoped>
.ap-fm {
  padding: 18px;
  border-radius: 22px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  text-align: left;
}
.head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px;
  margin-bottom: 8px;
}
.head b {
  font-family: 'Anybody', sans-serif;
  font-variation-settings: 'wdth' 90;
  font-weight: 800;
  font-size: 20px;
}
.head span {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 70px 78px 58px;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 11px 0;
  border-top: 1px solid var(--ap-line);
  text-align: left;
  color: inherit;
  opacity: 0;
  transform: translateY(8px);
  transition:
    opacity 0.5s,
    transform 0.5s;
}
.show .row {
  opacity: 1;
  transform: none;
}
.lab {
  font-size: 13px;
}
svg {
  width: 70px;
  height: 22px;
  overflow: visible;
}
polyline {
  fill: none;
  stroke: var(--ap-run);
  stroke-width: 1.6;
  stroke-dasharray: 1;
  stroke-dashoffset: 1;
  vector-effect: non-scaling-stroke;
  transition: stroke-dashoffset 1.4s 0.3s;
}
.show polyline {
  stroke-dashoffset: 0;
}
.row b {
  font-family: 'Anybody', sans-serif;
  font-weight: 800;
  font-size: 17px;
  text-align: right;
}
.row b small {
  margin-left: 3px;
  font-family: 'JetBrains Mono', monospace;
  font-weight: 400;
  font-size: 9px;
  color: var(--ap-mute);
}
em {
  justify-self: end;
  padding: 3px 8px;
  border-radius: 99px;
  font-style: normal;
  font-family: 'JetBrains Mono', monospace;
  font-size: 9px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
em.good {
  background: color-mix(in srgb, var(--ap-pos) 18%, transparent);
  color: var(--ap-pos);
}
em.ok {
  background: color-mix(in srgb, var(--ap-mute) 16%, transparent);
  color: var(--ap-mute);
}
em.watch {
  background: color-mix(in srgb, var(--ap-warn) 18%, transparent);
  color: var(--ap-warn);
}
.row p {
  grid-column: 1 / -1;
  max-height: 0;
  margin: 0;
  overflow: hidden;
  font-size: 12px;
  line-height: 1.5;
  color: var(--ap-ink2);
  transition:
    max-height 0.4s,
    margin 0.4s;
}
.row.open p {
  max-height: 60px;
  margin-top: 4px;
}
@media (max-width: 420px) {
  .row {
    grid-template-columns: minmax(0, 1fr) 70px 58px;
  }
  .row svg {
    display: none;
  }
}
</style>

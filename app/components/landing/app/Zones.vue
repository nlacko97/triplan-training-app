<script setup lang="ts">
/** The app's "Time in zone" card for the demo ride, bars grow in when shown. */
import { SESSION_ZONES, SESSION_DECOUPLING } from '~/utils/landing-app'

withDefaults(defineProps<{ show?: boolean; decoupling?: boolean }>(), { show: true, decoupling: true })
const easy = SESSION_ZONES.slice(0, 2).reduce((a, z) => a + z.pct, 0)
const max = Math.max(...SESSION_ZONES.map((z) => z.pct))
</script>

<template>
  <div class="ap-z" :class="{ show }">
    <small class="k">Time in zone</small>
    <p class="big">{{ easy }}%<span> easy · Z1–Z2</span></p>
    <div v-for="z in SESSION_ZONES" :key="z.z" class="row">
      <span class="zn">Z{{ z.z }}</span><span class="nm">{{ z.name }}</span>
      <i><em :style="{ width: show ? `${(z.pct / max) * 100}%` : '0%', background: `var(--ap-z${z.z})`, transitionDelay: `${z.z * 0.06}s` }" /></i>
      <span class="mn">{{ z.min }}′</span>
    </div>
    <div v-if="decoupling" class="dec">
      <small class="k">Aerobic durability</small>
      <p class="big">{{ SESSION_DECOUPLING.pct }}%<span> decoupling · {{ SESSION_DECOUPLING.verdict.toLowerCase() }}</span></p>
    </div>
  </div>
</template>

<style scoped>
.ap-z {
  padding: 20px 22px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
  border-radius: 22px;
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  text-align: left;
}
.k {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.big {
  margin: 4px 0 12px;
  font-family: 'Anybody', sans-serif;
  font-weight: 800;
  font-size: 26px;
}
.big span {
  font-family: 'Sora', sans-serif;
  font-weight: 400;
  font-size: 13px;
  color: var(--ap-ink2);
}
.row {
  display: grid;
  grid-template-columns: 26px 92px minmax(0, 1fr) 34px;
  align-items: center;
  gap: 8px;
  font-size: 11px;
  margin: 5px 0;
}
.zn,
.mn {
  font-family: 'JetBrains Mono', monospace;
  color: var(--ap-mute);
}
.mn {
  text-align: right;
}
.nm {
  color: var(--ap-ink2);
}
.row i {
  height: 7px;
  border-radius: 2px;
  overflow: hidden;
}
.row em {
  display: block;
  height: 100%;
  border-radius: 2px;
  transition: width 0.9s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.dec {
  margin-top: 16px;
  padding-top: 14px;
  border-top: 1px solid var(--ap-line);
}
.dec .big {
  margin-bottom: 0;
}
</style>

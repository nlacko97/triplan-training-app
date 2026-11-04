<script setup lang="ts">
/** The Health page's last-night card: sleep stages as a strip, with the totals from the watch. */
import { demoSleep } from '~/utils/landing-demo'

withDefaults(defineProps<{ show?: boolean }>(), { show: true })
const stages = demoSleep()
const COL = ['var(--ap-warn)', '#a87ad8', '#9ec4e6', '#3d7fb8']
const NAME = ['Awake', 'REM', 'Light', 'Deep']
const totals = [0, 1, 2, 3].map((s) => stages.filter((x) => x === s).length * 5)
const runs = (() => {
  const out: { s: number; from: number; len: number }[] = []
  stages.forEach((s, i) => {
    const last = out.at(-1)
    if (last && last.s === s) last.len++
    else out.push({ s, from: i, len: 1 })
  })
  return out
})()
const hm = (m: number) => `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`
</script>

<template>
  <div class="ap-sl" :class="{ show }">
    <div class="h">
      <div><small>Sleep · last night</small><b>{{ hm(stages.length * 5 - totals[0]!) }}</b></div>
      <div><small>Score</small><b>84</b></div>
      <div><small>Body Battery</small><b>+62</b></div>
    </div>
    <div class="strip">
      <span
        v-for="(r, i) in runs"
        :key="i"
        :style="{ left: `${(r.from / stages.length) * 100}%`, width: `${(r.len / stages.length) * 100}%`, top: `${(3 - r.s) * 25}%`, background: COL[r.s], transitionDelay: `${i * 0.02}s` }"
      />
    </div>
    <div class="leg">
      <span v-for="s in [3, 2, 1, 0]" :key="s"><i :style="{ background: COL[s] }" />{{ NAME[s] }} {{ hm(totals[s]!) }}</span>
    </div>
  </div>
</template>

<style scoped>
.ap-sl {
  padding: 18px 20px;
  border-radius: 22px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  text-align: left;
}
.h {
  display: flex;
  gap: 26px;
}
small {
  display: block;
  font-family: 'JetBrains Mono', monospace;
  font-size: 9.5px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
b {
  font-family: 'Anybody', sans-serif;
  font-weight: 800;
  font-size: 22px;
}
.strip {
  position: relative;
  height: 90px;
  margin: 14px 0 10px;
}
.strip span {
  position: absolute;
  height: 25%;
  border-radius: 2px;
  transform: scaleY(0);
  transition: transform 0.5s;
}
.show .strip span {
  transform: none;
}
.leg {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  color: var(--ap-mute);
}
.leg span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.leg i {
  width: 8px;
  height: 8px;
  border-radius: 2px;
}
</style>

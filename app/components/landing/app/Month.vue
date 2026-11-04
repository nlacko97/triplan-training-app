<script setup lang="ts">
/** The app's training calendar: a month of days with sport marks, and a week column with hours. */
import { SPORT_ICON } from '~/utils/sport'
import { MONTH } from '~/utils/landing-app'

withDefaults(defineProps<{ show?: boolean; title?: string }>(), { show: true, title: 'October' })
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
</script>

<template>
  <div class="ap-mo" :class="{ show }">
    <div class="top"><small>Training calendar</small><b>{{ title }}</b></div>
    <div class="grid">
      <span v-for="d in DOW" :key="d" class="dow">{{ d }}</span><span class="dow">Week</span>
      <template v-for="w in MONTH.weeks" :key="w.w">
        <div v-for="d in MONTH.days.slice(w.w * 7, w.w * 7 + 7)" :key="d.i" class="day" :class="{ rest: !d.sports.length }" :style="{ transitionDelay: `${d.i * 0.03}s` }">
          <span class="n">{{ d.date <= 31 ? d.date : d.date - 31 }}</span>
          <span class="ics">
            <svg v-for="s in d.sports" :key="s" viewBox="0 0 24 24" :style="{ color: `var(--ap-${s})` }"><path :d="SPORT_ICON[s]" /></svg>
          </span>
          <i class="load" :style="{ width: `${Math.min(100, d.min / 1.8)}%` }" />
        </div>
        <div class="wk" :style="{ transitionDelay: `${w.w * 0.21 + 0.2}s` }">
          <span class="dots"><i v-for="s in w.sports" :key="s" :style="{ background: `var(--ap-${s})` }" /></span>
          <b>{{ w.hours }}h</b>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.ap-mo {
  padding: 18px 20px;
  border-radius: 22px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  text-align: left;
}
.top small {
  display: block;
  font-family: 'JetBrains Mono', monospace;
  font-size: 9.5px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.top b {
  font-family: 'Anybody', sans-serif;
  font-variation-settings: 'wdth' 90;
  font-weight: 800;
  font-size: 22px;
}
.grid {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr)) minmax(0, 0.9fr);
  gap: 5px;
  margin-top: 12px;
}
.dow {
  font-family: 'JetBrains Mono', monospace;
  font-size: 9px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--ap-mute);
  text-align: center;
}
.day,
.wk {
  position: relative;
  aspect-ratio: 1 / 0.95;
  padding: 5px;
  border-radius: 9px;
  border: 1px solid var(--ap-line);
  opacity: 0;
  transform: scale(0.9);
  transition:
    opacity 0.4s,
    transform 0.4s;
}
.show .day,
.show .wk {
  opacity: 1;
  transform: none;
}
.day.rest {
  background: color-mix(in srgb, var(--ap-line) 30%, transparent);
}
.n {
  font-family: 'JetBrains Mono', monospace;
  font-size: 9px;
  color: var(--ap-mute);
}
.ics {
  position: absolute;
  inset: 40% 4px auto;
  display: flex;
  justify-content: center;
  gap: 2px;
}
.ics svg {
  width: 13px;
  height: 13px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.load {
  position: absolute;
  left: 20%;
  bottom: 5px;
  height: 2px;
  border-radius: 1px;
  background: var(--ap-mute);
  max-width: 60%;
}
.wk {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  background: color-mix(in srgb, var(--ap-line) 25%, transparent);
}
.dots {
  display: flex;
  gap: 2px;
}
.dots i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
}
.wk b {
  font-family: 'Anybody', sans-serif;
  font-size: 12px;
}
@media (max-width: 480px) {
  .ap-mo {
    padding: 14px 12px;
  }
  .grid {
    gap: 3px;
  }
  .ics svg {
    width: 10px;
    height: 10px;
  }
}
</style>

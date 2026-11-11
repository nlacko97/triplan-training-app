<script setup lang="ts">
/**
 * The race card: A-race countdown, the season as weekly-hour bars coloured by
 * phase with today's week marked, fitness now vs the target, and the legs
 * with goal times. Bars grow in when shown.
 */
import { RACE } from '~/utils/landing-more'
import { SEASON } from '~/utils/landing-app'
withDefaults(defineProps<{ show?: boolean }>(), { show: true })
const maxH = Math.max(...SEASON.map((s) => s.h))
const PH = { base: 'var(--ap-swim)', build: 'var(--ap-bike)', peak: 'var(--ap-run)', taper: 'var(--ap-warn)' } as const
</script>

<template>
  <div class="ap-race" :class="{ show }">
    <div class="h">
      <div>
        <small>A-race · {{ RACE.date }}</small>
        <b>{{ RACE.name }}</b>
      </div>
      <div class="cd"><b>{{ RACE.days }}</b><small>days</small></div>
    </div>
    <div class="bars">
      <i
        v-for="s in SEASON"
        :key="s.w"
        :class="{ now: s.w === RACE.week - 1, past: s.w < RACE.week - 1 }"
        :style="{ height: `${(s.h / maxH) * 100}%`, background: PH[s.phase], transitionDelay: `${s.w * 0.02}s` }"
      />
    </div>
    <div class="ph"><span>Base</span><span>Build</span><span>Peak</span><span>Taper</span></div>
    <div class="row">
      <div class="fit">
        <small>Fitness</small>
        <p><b>{{ RACE.ctl.now }}</b> → {{ RACE.ctl.target }} on race day</p>
        <div class="m"><i :style="{ width: `${(RACE.ctl.now / RACE.ctl.target) * 100}%` }" /></div>
      </div>
      <div class="legs">
        <span v-for="l in RACE.legs" :key="l.sport" :style="{ '--sc': `var(--ap-${l.sport})` }"><em>{{ l.dist }}</em>{{ l.goal }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ap-race {
  padding: 20px;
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
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.h {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
}
.h b {
  display: block;
  font-family: 'Anybody', sans-serif;
  font-variation-settings: 'wdth' 90;
  font-weight: 800;
  font-size: 24px;
  letter-spacing: -0.02em;
}
.cd {
  text-align: right;
}
.cd b {
  font-size: 40px;
  line-height: 0.9;
  color: var(--ap-accent);
}
.bars {
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 90px;
  margin: 18px 0 6px;
}
.bars i {
  flex: 1;
  border-radius: 2px 2px 0 0;
  opacity: 0.35;
  transform: scaleY(0);
  transform-origin: bottom;
  transition:
    transform 0.6s cubic-bezier(0.2, 0.8, 0.2, 1),
    opacity 0.4s;
}
.show .bars i {
  transform: none;
}
.bars i.past {
  opacity: 0.9;
}
.bars i.now {
  opacity: 1;
  outline: 2px solid var(--ap-ink);
  outline-offset: 1px;
}
.ph {
  display: grid;
  grid-template-columns: 14fr 14fr 6fr 3fr;
  font-family: 'JetBrains Mono', monospace;
  font-size: 9px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 16px;
  align-items: end;
  margin-top: 16px;
  padding-top: 14px;
  border-top: 1px solid var(--ap-line);
}
.fit p {
  margin: 4px 0 6px;
  font-size: 13px;
  color: var(--ap-mute);
}
.fit b {
  font-family: 'Anybody', sans-serif;
  font-weight: 800;
  font-size: 20px;
  color: var(--ap-ink);
}
.m {
  height: 5px;
  border-radius: 3px;
  background: var(--ap-line);
  overflow: hidden;
}
.m i {
  display: block;
  height: 100%;
  background: var(--ap-accent);
}
.legs {
  display: flex;
  gap: 12px;
}
.legs span {
  padding-left: 8px;
  border-left: 3px solid var(--sc);
  font-family: 'Anybody', sans-serif;
  font-weight: 800;
  font-size: 15px;
}
.legs em {
  display: block;
  font-family: 'JetBrains Mono', monospace;
  font-style: normal;
  font-weight: 400;
  font-size: 9px;
  color: var(--ap-mute);
}
@media (max-width: 480px) {
  .row {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>

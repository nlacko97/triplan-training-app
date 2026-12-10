<script setup lang="ts">
/**
 * Option 9 · Grid. A bento board: the phone in the middle running today's
 * plan, the four answers as tiles around it, each with its own chart.
 * Slate and sky blue, Geist.
 */
import { APP_DARK } from '~/utils/landing-app'
import { ANSWERS } from '~/utils/landing-answers'

definePageMeta({ layout: false })
const display = useLandingOption('Everything your watch knows, explained', 'geist')
const left = ANSWERS.slice(0, 2)
const right = ANSWERS.slice(2)
</script>

<template>
  <div class="o" :style="[APP_DARK, { '--display': display, '--hi': '#7cb8ff' }]">
    <LandingUnderstandBar />
    <section class="hero">
      <div class="head">
        <h1>Everything your watch knows. <em>Finally explained.</em></h1>
        <div class="side">
          <p class="lede">TriPlan answers the questions behind your numbers, in plain words and with your own data. Then it plans your week around the answers.</p>
          <div class="cta">
            <NuxtLink to="/register" class="btn">Request access</NuxtLink>
            <span>Free during the beta</span>
          </div>
        </div>
      </div>
      <div class="board">
        <div class="col">
          <article v-for="a in left" :key="a.key" class="tile">
            <p class="q">{{ a.q }}</p>
            <p class="v" :class="a.tone">{{ a.verdict }}</p>
            <p class="s">{{ a.short }}</p>
            <LandingAnswerChart :kind="a.key" narrow />
          </article>
        </div>
        <div class="mid">
          <LandingHeroPhone :width="330" :tilt="false" tab="plan">
            <div class="today"><LandingAppToday stack /></div>
          </LandingHeroPhone>
        </div>
        <div class="col">
          <article v-for="a in right" :key="a.key" class="tile">
            <p class="q">{{ a.q }}</p>
            <p class="v" :class="a.tone">{{ a.verdict }}</p>
            <p class="s">{{ a.short }}</p>
            <LandingAnswerChart :kind="a.key" narrow />
          </article>
        </div>
      </div>
    </section>
    <LandingUnderstandRest />
  </div>
</template>

<style scoped>
.o {
  min-height: 100vh;
  background: #0f1217;
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  overflow-x: clip;
}
.hero {
  max-width: 1320px;
  margin: 0 auto;
  padding: 130px clamp(16px, 4vw, 48px) 0;
}
.head {
  display: grid;
  grid-template-columns: minmax(0, 1.3fr) minmax(0, 0.7fr);
  gap: 20px 60px;
  align-items: end;
}
h1 {
  margin: 0;
  font-family: var(--display);
  font-weight: 600;
  font-size: clamp(42px, 5.4vw, 84px);
  line-height: 0.98;
  letter-spacing: -0.045em;
}
h1 em {
  display: block;
  font-style: normal;
  font-weight: 400;
  color: var(--hi);
}
.lede {
  margin: 0 0 24px;
  font-size: 17px;
  line-height: 1.6;
  color: var(--ap-ink2);
}
.cta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 18px;
}
.cta span {
  font-size: 15px;
  color: var(--ap-ink2);
}
.btn {
  padding: 14px 26px;
  border-radius: 99px;
  background: var(--ap-ink);
  color: #0f1217;
  font-weight: 600;
  font-size: 16px;
}
.btn:focus-visible {
  outline: 2px solid var(--hi);
  outline-offset: 3px;
}
.board {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  gap: 20px;
  margin-top: 56px;
  align-items: stretch;
}
.col {
  display: grid;
  gap: 20px;
}
.tile {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 22px 22px 16px;
  border-radius: 26px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
}
.q {
  margin: 0;
  font-size: 15px;
  color: var(--ap-mute);
}
.v {
  margin: 0;
  font-family: var(--display);
  font-size: 34px;
  font-weight: 600;
  letter-spacing: -0.03em;
}
.v.pos {
  color: var(--ap-pos);
}
.v.warn {
  color: var(--ap-warn);
}
.s {
  margin: 0 0 8px;
  font-size: 14px;
  line-height: 1.5;
  color: var(--ap-ink2);
}
.mid {
  display: grid;
  place-items: center;
  padding: 24px;
  border-radius: 26px;
  background: radial-gradient(closest-side, color-mix(in srgb, var(--hi) 16%, transparent), transparent), var(--ap-card);
  border: 1px solid var(--ap-line);
}
.today {
  padding: 12px 8px;
}
.today :deep(.ap-today) {
  border-radius: 22px;
}
/* Garmin-only athletes can't send workouts to the watch at launch: don't show it. */
.today :deep(.ap-watch) {
  display: none;
}
@media (max-width: 1100px) {
  .board {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  }
  .mid {
    grid-column: 1 / -1;
    grid-row: 1;
  }
}
@media (max-width: 960px) {
  .head {
    grid-template-columns: minmax(0, 1fr);
  }
  .hero {
    padding-top: 100px;
  }
}
@media (max-width: 640px) {
  .board {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>

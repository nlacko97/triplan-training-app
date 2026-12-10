<script setup lang="ts">
/**
 * Option 8 · Cloud. The chart is the hero: six months of steady runs drawn
 * wide, with the headline reading it out, and the app's Home screen on a phone
 * leaning in from the right. Forest black and mint, Hanken Grotesk.
 */
import { APP_DARK } from '~/utils/landing-app'

definePageMeta({ layout: false })
const display = useLandingOption('Every dot is a run', 'hanken')
</script>

<template>
  <div class="o" :style="[APP_DARK, { '--display': display, '--hi': '#6ee7b7' }]">
    <LandingUnderstandBar />
    <section class="hero">
      <div class="copy">
        <h1>Every dot is a run. <em>The line is you getting fitter.</em></h1>
        <p class="lede">Same heart rate, 24 seconds per kilometre faster than in May. TriPlan finds answers like this in what your Garmin already records, says them in plain words, and plans your week around them.</p>
        <div class="cta">
          <NuxtLink to="/register" class="btn">Request access</NuxtLink>
          <span>Free during the beta</span>
        </div>
      </div>
      <div class="stage">
        <div class="chart">
          <p class="cap">Steady runs at 140–150 bpm, pace per km</p>
          <LandingAnswerChart kind="fitter" />
        </div>
        <div class="phone">
          <LandingHeroPhone :width="300" :lean="-10" tab="home">
            <LandingAppHome />
          </LandingHeroPhone>
        </div>
      </div>
    </section>
    <LandingUnderstandRest />
  </div>
</template>

<style scoped>
.o {
  min-height: 100vh;
  background:
    radial-gradient(70% 50% at 50% 100%, rgba(110, 231, 183, 0.1), transparent 70%),
    #08110d;
  background-repeat: no-repeat;
  background-size: 100% 120vh;
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  overflow-x: clip;
}
.hero {
  display: grid;
  gap: 40px;
  max-width: 1320px;
  margin: 0 auto;
  padding: 130px clamp(16px, 5vw, 64px) 40px;
}
.copy {
  display: grid;
  grid-template-columns: minmax(0, 1.2fr) minmax(0, 0.8fr);
  gap: 20px 60px;
  align-items: end;
}
h1 {
  margin: 0;
  font-family: var(--display);
  font-weight: 700;
  font-size: clamp(42px, 5.4vw, 84px);
  line-height: 1;
  letter-spacing: -0.04em;
}
h1 em {
  display: block;
  font-style: normal;
  font-weight: 400;
  color: var(--hi);
}
.lede {
  margin: 0;
  font-size: 17px;
  line-height: 1.6;
  color: var(--ap-ink2);
}
.cta {
  grid-column: 2;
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
  background: var(--hi);
  color: #08110d;
  font-weight: 600;
  font-size: 16px;
}
.btn:focus-visible {
  outline: 2px solid var(--hi);
  outline-offset: 3px;
}
.stage {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 300px;
  gap: 32px;
  align-items: center;
}
.chart {
  padding: 26px 26px 14px 10px;
  border-radius: 28px;
  background: color-mix(in srgb, var(--ap-card) 70%, transparent);
  border: 1px solid var(--ap-line);
}
.cap {
  margin: 0 0 10px 52px;
  font-size: 15px;
  color: var(--ap-mute);
}
.phone :deep(.ap-home) {
  padding: 14px;
}
/* Garmin-only athletes can't send workouts to the watch at launch: drop "On your watch". */
.phone :deep(.st small) {
  display: none;
}
@media (max-width: 960px) {
  .copy,
  .stage {
    grid-template-columns: minmax(0, 1fr);
  }
  .cta {
    grid-column: 1;
  }
  .hero {
    padding-top: 100px;
  }
  .cap {
    margin-left: 12px;
  }
}
</style>

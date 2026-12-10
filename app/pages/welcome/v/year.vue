<script setup lang="ts">
/**
 * Round 8 · Year. A huge outlined year number behind the phone; below, the
 * season as a story (Wrapped), the training calendar and the records that
 * fell. Deep teal and warm gold, Bricolage Grotesque.
 * Components: Wrapped, Month, Record.
 */
import '~/assets/css/landing-options.css'
import { APP_DARK, RECORDS } from '~/utils/landing-app'

definePageMeta({ layout: false })
const display = useLandingOption('Your year, finally making sense', 'bricolage')
const strained = ref(false)
</script>

<template>
  <div class="lo" :style="[APP_DARK, { '--display': display, '--hi': '#f0c46a', '--lo-bg': '#071614' }]">
    <LandingUnderstandBar />
    <section class="lo-hero hero">
      <p class="yr" aria-hidden="true">2026</p>
      <div>
        <h1 class="lo-h1">Your year, <em>finally making sense.</em></h1>
        <p class="lo-lede">Hundreds of sessions, thousands of numbers. TriPlan turns them into a story you can follow: what you built, what worked, what the next week should be. Every day it adapts to your recovery and your life.</p>
        <LandingToggle v-model="strained" />
        <div class="lo-cta">
          <NuxtLink to="/register" class="lo-btn">Request access</NuxtLink>
          <span>Free during the beta · Garmin or intervals.icu</span>
        </div>
      </div>
      <LandingExhalePhone :strained="strained" />
    </section>

    <section class="lo-sec">
      <div class="wr">
        <div>
          <h2 class="lo-h2">Your season, <em>as a story.</em></h2>
          <p class="lo-body">At the end of the year TriPlan writes your season up: the biggest week, the longest ride, the records, the streaks. Facts only, never your health data, ready to share.</p>
        </div>
        <LandingAppWrapped :width="280" />
      </div>
    </section>

    <section class="lo-sec">
      <h2 class="lo-h2">Every month, <em>every best.</em></h2>
      <LandingReveal v-slot="{ shown }" class="lo-grid2">
        <LandingAppMonth :show="shown" />
        <div class="recs">
          <LandingAppRecord v-for="r in RECORDS.slice(0, 2)" :key="r.label" :rec="r" :show="shown" />
        </div>
      </LandingReveal>
    </section>

    <LandingEnd title="Make this year" em="make sense." />
  </div>
</template>

<style scoped>
.lo {
  background:
    radial-gradient(60% 50% at 70% 30%, rgba(240, 196, 106, 0.1), transparent 70%),
    #071614;
  background-size: 100% 110vh;
  background-repeat: no-repeat;
  background-color: #071614;
}
.hero {
  overflow: hidden;
}
.yr {
  position: absolute;
  top: 110px;
  right: -1vw;
  z-index: 0 !important;
  margin: 0;
  font-family: var(--display);
  font-weight: 800;
  font-size: clamp(120px, 19vw, 300px);
  line-height: 0.8;
  letter-spacing: -0.06em;
  color: transparent;
  -webkit-text-stroke: 1.5px color-mix(in srgb, var(--hi) 35%, transparent);
  user-select: none;
}
.wr {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 60px;
  align-items: center;
}
.recs {
  display: grid;
  gap: 16px;
  align-content: start;
}
@media (max-width: 960px) {
  .yr {
    display: none;
  }
  .wr {
    grid-template-columns: minmax(0, 1fr);
    justify-items: center;
  }
}
</style>

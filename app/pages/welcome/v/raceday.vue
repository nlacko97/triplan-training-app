<script setup lang="ts">
/**
 * Round 8 · Race day. The bike course's profile runs under the hero like a
 * horizon; below, the race plan you can drag (power target, predicted splits,
 * fuel) and the season built backward from the start line. Navy and amber,
 * Hanken Grotesk.
 * Components: RacePlan, Race, Fitness.
 */
import '~/assets/css/landing-options.css'
import { APP_DARK } from '~/utils/landing-app'
import { COURSE } from '~/utils/landing-more'

definePageMeta({ layout: false })
const display = useLandingOption('Know your race before you race it', 'hanken')
const strained = ref(false)
const watts = ref(185)

const PROFILE = (() => {
  const lo = Math.min(...COURSE) - 40
  const hi = Math.max(...COURSE) + 20
  const pts = COURSE.map((e, i) => `${((i / (COURSE.length - 1)) * 1000).toFixed(1)},${(200 - ((e - lo) / (hi - lo)) * 200).toFixed(1)}`)
  return { line: pts.join(' '), area: `0,200 ${pts.join(' ')} 1000,200` }
})()
</script>

<template>
  <div class="lo" :style="[APP_DARK, { '--display': display, '--hi': '#ffb547', '--lo-bg': '#0a0f1c', '--lo-btn-bg': '#ffb547', '--lo-btn-fg': '#0a0f1c' }]">
    <LandingUnderstandBar />
    <section class="lo-hero hero">
      <svg class="profile" viewBox="0 0 1000 200" preserveAspectRatio="none" aria-hidden="true">
        <polygon :points="PROFILE.area" />
        <polyline :points="PROFILE.line" />
      </svg>
      <div>
        <h1 class="lo-h1">Know your race <em>before you race it.</em></h1>
        <p class="lo-lede">TriPlan plans the season backward from your start line, reads every session on the way, and tells you what you’re on track for. Power for every climb, splits and a fuel plan before race week.</p>
        <LandingToggle v-model="strained" />
        <div class="lo-cta">
          <NuxtLink to="/register" class="lo-btn">Request access</NuxtLink>
          <span>Free during the beta · Garmin or intervals.icu</span>
        </div>
      </div>
      <LandingExhalePhone :strained="strained" />
    </section>

    <section class="lo-sec">
      <h2 class="lo-h2">Drag the watts. <em>Watch the day change.</em></h2>
      <p class="lo-body">A little more on the climbs, a little less on the descents. Move your target and see your bike split, your run legs and how much to eat each hour.</p>
      <div class="plan"><LandingAppRacePlan v-model:watts="watts" /></div>
    </section>

    <section class="lo-sec">
      <div class="lo-grid2">
        <div>
          <h2 class="lo-h2">The season, <em>built from the finish.</em></h2>
          <p class="lo-body">Base, build, peak and taper, each week drafted from the one you just had. Fitness climbs toward the number your race needs, and you can see whether it’s getting there.</p>
        </div>
        <LandingReveal v-slot="{ shown }"><LandingAppRace :show="shown" /></LandingReveal>
      </div>
      <LandingReveal v-slot="{ shown }" class="fit"><LandingAppFitness :show="shown" :height="180" /></LandingReveal>
    </section>

    <LandingEnd title="Know your race" em="before you race it." />
  </div>
</template>

<style scoped>
.hero {
  overflow: hidden;
  padding-bottom: 150px;
}
.profile {
  position: absolute;
  inset: auto 0 0;
  z-index: 0 !important;
  width: 100%;
  height: 120px;
}
.profile polygon {
  fill: color-mix(in srgb, var(--hi) 10%, transparent);
}
.profile polyline {
  fill: none;
  stroke: var(--hi);
  stroke-width: 2;
  vector-effect: non-scaling-stroke;
  opacity: 0.7;
}
.plan {
  margin-top: 40px;
}
.fit {
  margin-top: 24px;
}
</style>

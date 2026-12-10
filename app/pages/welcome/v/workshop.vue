<script setup lang="ts">
/**
 * Round 8 · Workshop. Light paper. Workouts as things you can read: typed the
 * way coaches write them, drawn as blocks, then held against what you did.
 * Geist.
 * Components: Builder, PlanActual, Zones.
 */
import '~/assets/css/landing-options.css'
import { APP_LIGHT } from '~/utils/landing-app'

definePageMeta({ layout: false })
const display = useLandingOption('See a workout before you run it', 'geist')
const strained = ref(false)
</script>

<template>
  <div class="lo" :style="[APP_LIGHT, { '--display': display, '--hi': '#c2410c', '--ap-bg': '#f3efe6', '--ap-card': '#fffdf8', '--lo-bg': '#f3efe6' }]">
    <LandingUnderstandBar />
    <section class="lo-hero">
      <div>
        <h1 class="lo-h1">See a workout <em>before you run it.</em></h1>
        <p class="lo-lede">Every session in your plan has a shape: warm-up, the work, the rest, at your own paces. TriPlan draws it, explains why it’s there, checks it against what you did afterwards, and moves it when your recovery says so.</p>
        <LandingToggle v-model="strained" />
        <div class="lo-cta">
          <NuxtLink to="/register" class="lo-btn">Request access</NuxtLink>
          <span>Free during the beta · Garmin or intervals.icu</span>
        </div>
      </div>
      <LandingExhalePhone :strained="strained" :halo="false" />
    </section>

    <section class="lo-sec">
      <h2 class="lo-h2">Write it like a coach. <em>See it straight away.</em></h2>
      <p class="lo-body">Type a session the way coaches write them. TriPlan checks the targets against your thresholds and draws every step before you save it.</p>
      <LandingReveal v-slot="{ shown }" class="build"><LandingAppBuilder :play="shown" /></LandingReveal>
    </section>

    <section class="lo-sec">
      <h2 class="lo-h2">Then see <em>whether it worked.</em></h2>
      <p class="lo-body">Each step against its target, and how much of the session was really easy.</p>
      <LandingReveal v-slot="{ shown }" class="lo-grid2">
        <LandingAppPlanActual :show="shown" />
        <LandingAppZones :show="shown" />
      </LandingReveal>
    </section>

    <LandingEnd title="See it." em="Then run it." />
  </div>
</template>

<style scoped>
.build {
  margin-top: 40px;
}
/* Garmin-only athletes can't send workouts to the watch at launch: don't show it. */
.build :deep(.send) {
  display: none;
}
.lo :deep(.xp) {
  box-shadow:
    0 0 0 1px rgba(255, 255, 255, 0.08) inset,
    0 40px 90px -30px rgba(60, 40, 10, 0.45);
}
</style>

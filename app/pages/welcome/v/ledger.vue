<script setup lang="ts">
/**
 * Round 8 · Ledger. Sessions first: every rep read back against its target,
 * the effort the athlete felt beside it, and what it changes tomorrow.
 * Original Exhale phone and aurora (teal, warming to orange on a rough night).
 * Components: PlanActual, Telemetry, Zones, Debrief, Sunday.
 */
import '~/assets/css/landing-options.css'
import { APP_DARK } from '~/utils/landing-app'

definePageMeta({ layout: false })
const display = useLandingOption('Every session, read back to you', 'funnel')
const strained = ref(false)
</script>

<template>
  <div class="lo" :style="[APP_DARK, { '--display': display, '--hi': strained ? '#ff9a5c' : '#5fd3b0', '--lo-bg': '#0b0a09' }]">
    <LandingUnderstandBar />
    <section class="lo-hero">
      <LandingAurora :warm="strained" />
      <div>
        <h1 class="lo-h1">Every session, <em>read back to you.</em></h1>
        <p class="lo-lede">TriPlan finds the reps in every run, ride and swim, holds them against the plan and tells you in plain words whether they worked. After a rough night it changes today before you lace up.</p>
        <LandingToggle v-model="strained" />
        <div class="lo-cta">
          <NuxtLink to="/register" class="lo-btn">Request access</NuxtLink>
          <span>Free during the beta · Garmin or intervals.icu</span>
        </div>
      </div>
      <LandingExhalePhone :strained="strained" />
    </section>

    <section class="lo-sec">
      <h2 class="lo-h2">Every rep, <em>against its target.</em></h2>
      <p class="lo-body">Not lap averages and not kilometre splits. TriPlan finds the work intervals on its own and checks each one: pace or power inside the target, heart rate drifting or holding, how much of the session was really easy.</p>
      <LandingReveal v-slot="{ shown }" class="lo-grid2">
        <LandingAppPlanActual :show="shown" />
        <LandingAppTelemetry compact />
      </LandingReveal>
      <LandingReveal v-slot="{ shown }" class="lo-grid2">
        <LandingAppZones :show="shown" />
        <LandingAppDebrief :autoplay="shown" />
      </LandingReveal>
    </section>

    <section class="lo-sec">
      <div class="split">
        <div>
          <h2 class="lo-h2">Then next week <em>learns from it.</em></h2>
          <p class="lo-body">Every Sunday TriPlan reviews the week you actually had and drafts the next one, with a line on why each change was made. Nothing changes until you accept it.</p>
        </div>
        <LandingReveal v-slot="{ shown }"><LandingAppSunday :play="shown" /></LandingReveal>
      </div>
    </section>

    <LandingEnd title="Train." em="Then read it back." />
  </div>
</template>

<style scoped>
.split {
  display: grid;
  grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr);
  gap: 48px;
  align-items: center;
}
@media (max-width: 960px) {
  .split {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>

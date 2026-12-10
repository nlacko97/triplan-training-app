<script setup lang="ts">
/**
 * Round 8 · Season. The long view: fitness building through the block,
 * records falling, the race getting closer. Phone on the left, copy on the
 * right; a night-to-horizon gradient instead of the aurora.
 * Components: Fitness, Record ×4, Race, Month.
 */
import '~/assets/css/landing-options.css'
import { APP_DARK, RECORDS } from '~/utils/landing-app'

definePageMeta({ layout: false })
const display = useLandingOption('Watch your fitness take shape', 'hanken')
const strained = ref(false)
const READ = [
  { k: 'Fitness', d: 'What six weeks of training have built. It climbs slowly and falls slowly.' },
  { k: 'Fatigue', d: 'What the last week has cost you. It jumps after a big block and drops after rest.' },
  { k: 'Form', d: 'Fitness minus fatigue. Below zero you’re building; above it you’re fresh to race.' },
]
</script>

<template>
  <div class="lo" :style="[APP_DARK, { '--display': display, '--hi': '#9cc2ff', '--lo-bg': '#0a0d18' }]">
    <LandingUnderstandBar />
    <section class="lo-hero hero">
      <LandingExhalePhone :strained="strained" :lean="8" class="phone" />
      <div>
        <h1 class="lo-h1">Watch your fitness <em>take shape.</em></h1>
        <p class="lo-lede">Every session adds to the picture: fitness building through the block, records falling, race day getting closer. TriPlan draws it, says what it means, and plans each week from it, around your recovery and your life.</p>
        <LandingToggle v-model="strained" />
        <div class="lo-cta">
          <NuxtLink to="/register" class="lo-btn">Request access</NuxtLink>
          <span>Free during the beta · Garmin or intervals.icu</span>
        </div>
      </div>
    </section>

    <section class="lo-sec">
      <h2 class="lo-h2">Fitness, fatigue and form. <em>One picture, three words.</em></h2>
      <LandingReveal v-slot="{ shown }" class="fit">
        <LandingAppFitness :show="shown" :height="220" />
      </LandingReveal>
      <ul class="read">
        <li v-for="r in READ" :key="r.k"><b>{{ r.k }}</b><p class="lo-note">{{ r.d }}</p></li>
      </ul>
    </section>

    <section class="lo-sec">
      <h2 class="lo-h2">Records that <em>keep themselves.</em></h2>
      <p class="lo-body">Every session is checked for new bests, cleaned of GPS glitches and pool-length errors. Progress shows up even in the weeks the race clock can’t.</p>
      <LandingReveal v-slot="{ shown }" class="recs">
        <LandingAppRecord v-for="r in RECORDS" :key="r.label" :rec="r" :show="shown" />
      </LandingReveal>
    </section>

    <section class="lo-sec">
      <h2 class="lo-h2">Every week <em>on the way to the start line.</em></h2>
      <LandingReveal v-slot="{ shown }" class="lo-grid2">
        <LandingAppRace :show="shown" />
        <LandingAppMonth :show="shown" />
      </LandingReveal>
    </section>

    <LandingEnd title="Watch it" em="take shape." />
  </div>
</template>

<style scoped>
.lo {
  background:
    radial-gradient(80% 60% at 30% 100%, rgba(156, 194, 255, 0.16), transparent 70%),
    linear-gradient(180deg, #070912, #0a0d18 70%);
  background-size: 100% 110vh;
  background-repeat: no-repeat;
  background-color: #0a0d18;
}
@media (min-width: 961px) {
  .hero {
    grid-template-columns: minmax(0, 0.85fr) minmax(0, 1.15fr);
  }
}
.fit {
  margin-top: 40px;
}
.read {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 28px;
  margin: 28px 0 0;
  padding: 0;
  list-style: none;
}
.read b {
  display: block;
  margin-bottom: 6px;
  font-family: var(--display);
  font-size: 22px;
  font-weight: 600;
}
.recs {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;
  margin-top: 40px;
}
@media (max-width: 960px) {
  .hero .phone {
    order: 2;
  }
  .read {
    grid-template-columns: minmax(0, 1fr);
    gap: 18px;
  }
  .recs {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>

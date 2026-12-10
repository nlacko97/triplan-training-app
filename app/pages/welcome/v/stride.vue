<script setup lang="ts">
/**
 * Round 8 · Stride. For runners: a split hero (a solid clay panel with the
 * headline, the dark side with the phone), then run form judged at your usual
 * pace and the same loop replayed against six weeks ago. Bricolage Grotesque.
 * Components: Form, Ghost, Record (run).
 */
import '~/assets/css/landing-options.css'
import { APP_DARK, RECORDS } from '~/utils/landing-app'

definePageMeta({ layout: false })
const display = useLandingOption('Understand how you run', 'bricolage')
const strained = ref(false)
const runRecords = RECORDS.filter((r) => r.sport === 'run')
</script>

<template>
  <div class="lo" :style="[APP_DARK, { '--display': display, '--hi': '#ff8f6b', '--lo-bg': '#0e0c0b' }]">
    <LandingUnderstandBar />
    <section class="hero">
      <div class="panel">
        <h1 class="lo-h1">Understand <em>how you run.</em></h1>
        <p class="lo-lede">Pace, heart rate, cadence and bounce, read at your usual pace so a fast day doesn’t fool you. TriPlan tells you what’s improving, what to try next, and builds the week around how you’re recovering.</p>
        <LandingToggle v-model="strained" />
        <div class="lo-cta">
          <NuxtLink to="/register" class="lo-btn">Request access</NuxtLink>
          <span>Free during the beta</span>
        </div>
      </div>
      <div class="dark">
        <LandingExhalePhone :strained="strained" :lean="-6" />
      </div>
    </section>

    <section class="lo-sec">
      <div class="split">
        <div>
          <h2 class="lo-h2">Your form, <em>at your usual pace.</em></h2>
          <p class="lo-body">Run dynamics change with speed, so raw trends lie. TriPlan takes the pace out and compares like with like: is your stride getting longer, your bounce smaller, your contact time shorter? Each one comes with one thing to try.</p>
        </div>
        <LandingReveal v-slot="{ shown }"><LandingAppForm :show="shown" /></LandingReveal>
      </div>
    </section>

    <section class="lo-sec">
      <div class="split flip">
        <LandingReveal v-slot="{ shown }"><LandingAppGhost :running="shown" /></LandingReveal>
        <div>
          <h2 class="lo-h2">Same loop, <em>six weeks apart.</em></h2>
          <p class="lo-body">Replay today’s run against the same route from six weeks ago and watch the gap open. Your records update on their own.</p>
          <LandingReveal v-slot="{ shown }" class="recs">
            <LandingAppRecord v-for="r in runRecords" :key="r.label" :rec="r" :show="shown" />
          </LandingReveal>
        </div>
      </div>
    </section>

    <LandingEnd title="Understand" em="how you run." />
  </div>
</template>

<style scoped>
.hero {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  min-height: 100vh;
}
.panel {
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 120px clamp(16px, 5vw, 72px) 70px;
  background: #6b2f22;
  --ap-ink2: #f1ddd5;
  --ap-mute: #e2c2b6;
  --hi: #ffc9a8;
}
.panel :deep(.tg) {
  justify-self: start;
  align-self: flex-start;
}
.panel .lo-btn {
  --lo-btn-bg: #fff4ee;
  --lo-btn-fg: #4a1d13;
}
.dark {
  display: grid;
  place-items: center;
  padding: 120px clamp(16px, 4vw, 48px) 70px;
  background: radial-gradient(closest-side, rgba(255, 143, 107, 0.16), transparent), #0e0c0b;
}
.split {
  display: grid;
  grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr);
  gap: 48px;
  align-items: center;
}
.split.flip {
  grid-template-columns: minmax(0, 1.1fr) minmax(0, 0.9fr);
}
.recs {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
  margin-top: 28px;
}
@media (max-width: 960px) {
  .hero,
  .split,
  .split.flip {
    grid-template-columns: minmax(0, 1fr);
  }
  .hero {
    min-height: 0;
  }
  .dark {
    padding-top: 40px;
  }
}
@media (max-width: 560px) {
  .recs {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>

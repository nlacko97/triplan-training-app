<script setup lang="ts">
/**
 * Round 8 · Explained. Light. Learn as the proof of understanding: the phone
 * on the left, and beside it the article behind each number on its screen.
 * Then the library itself, and one idea worked through (the HRV trend).
 * Funnel Display.
 * Components: Hrv, plus links to real Learn articles.
 */
import '~/assets/css/landing-options.css'
import { APP_LIGHT } from '~/utils/landing-app'

definePageMeta({ layout: false })
const display = useLandingOption('Every number, explained', 'funnel')
const strained = ref(false)

const BEHIND = [
  { n: 'HRV', slug: 'hrv', title: 'HRV: why the trend beats one morning' },
  { n: 'Sleep', slug: 'sleep', title: 'Sleep: what your watch can and can’t tell you' },
  { n: 'Ready for it?', slug: 'readiness', title: 'Readiness in TriPlan: how it’s built' },
  { n: 'Form', slug: 'ctl-atl-tsb', title: 'Fitness, fatigue and form' },
]
const LIBRARY = [
  { slug: 'easy-should-feel-easy', title: 'Why easy should feel easy', d: 'The case for slow, and how slow is slow enough.' },
  { slug: 'intensity-zones', title: 'The intensity zones, explained once', d: 'Five zones, what each one trains, and how you find yours.' },
  { slug: 'training-load', title: 'Training load: three models, one number', d: 'Power, pace and heart rate turned into one daily number.' },
  { slug: 'efficiency-factor', title: 'Efficiency factor: speed or watts per heartbeat', d: 'The cleanest sign that you’re getting fitter.' },
  { slug: 'decoupling-durability', title: 'Decoupling and durability', d: 'What it means when your heart rate drifts late in a long session.' },
  { slug: 'threshold-pace', title: 'Threshold pace and critical speed', d: 'The pace your plan is built around, and how to test it.' },
]
</script>

<template>
  <div class="lo" :style="[APP_LIGHT, { '--display': display, '--hi': '#1d5fd0', '--ap-bg': '#f4f5f7', '--ap-card': '#ffffff', '--lo-bg': '#f4f5f7' }]">
    <LandingUnderstandBar />
    <section class="hero">
      <div class="top">
        <h1 class="lo-h1">Every number, <em>explained.</em></h1>
        <div>
          <p class="lo-lede">TriPlan reads your Garmin, tells you what each number means for today, and plans your week around it. Tap any number for the short article behind it.</p>
          <div class="lo-cta">
            <NuxtLink to="/register" class="lo-btn">Request access</NuxtLink>
            <span>Free during the beta</span>
          </div>
        </div>
      </div>
      <div class="stage">
        <div class="ph">
          <LandingToggle v-model="strained" />
          <LandingExhalePhone :strained="strained" :lean="6" :halo="false" />
        </div>
        <ol class="behind">
          <li v-for="b in BEHIND" :key="b.slug">
            <span>{{ b.n }}</span>
            <NuxtLink :to="`/learn/${b.slug}`">{{ b.title }} →</NuxtLink>
          </li>
        </ol>
      </div>
    </section>

    <section class="lo-sec">
      <h2 class="lo-h2">Over a hundred short articles. <em>Graded by the evidence.</em></h2>
      <p class="lo-body">Written for athletes, sourced from the research, and honest about how strong it is. Every number in the app links to one.</p>
      <div class="lib">
        <NuxtLink v-for="a in LIBRARY" :key="a.slug" :to="`/learn/${a.slug}`" class="lo-card art">
          <b>{{ a.title }}</b>
          <p class="lo-note">{{ a.d }}</p>
        </NuxtLink>
      </div>
      <p class="more"><NuxtLink to="/learn">Browse the library →</NuxtLink></p>
    </section>

    <section class="lo-sec">
      <div class="lo-grid2 idea">
        <div>
          <h2 class="lo-h2">One morning is noise. <em>A trend is a signal.</em></h2>
          <p class="lo-body">HRV swings day to day. TriPlan compares your last week with your own 60-day normal and only acts when you’ve left it for a few mornings, not after one bad night.</p>
        </div>
        <LandingReveal v-slot="{ shown }"><LandingAppHrv :show="shown" :height="160" /></LandingReveal>
      </div>
    </section>

    <LandingEnd title="Every number," em="explained." />
  </div>
</template>

<style scoped>
.hero {
  max-width: 1240px;
  margin: 0 auto;
  padding: 130px clamp(16px, 5vw, 48px) 0;
}
.top {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 20px 60px;
  align-items: end;
}
.top .lo-lede {
  margin-top: 0;
}
.stage {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 60px;
  align-items: center;
  margin-top: 64px;
}
.ph {
  display: grid;
  justify-items: center;
  gap: 24px;
}
.behind {
  display: grid;
  gap: 0;
  margin: 0;
  padding: 0;
  list-style: none;
  counter-reset: b;
  border-top: 1px solid var(--ap-line);
}
.behind li {
  display: grid;
  gap: 4px;
  padding: 22px 0;
  border-bottom: 1px solid var(--ap-line);
}
.behind span {
  font-size: 15px;
  color: var(--ap-mute);
}
.behind a {
  font-family: var(--display);
  font-size: clamp(20px, 2vw, 26px);
  font-weight: 500;
  letter-spacing: -0.02em;
}
.behind a:hover,
.art:hover b,
.more a:hover {
  color: var(--hi);
}
.lib {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 16px;
  margin-top: 40px;
}
.art {
  display: grid;
  gap: 8px;
  align-content: start;
}
.art b {
  font-family: var(--display);
  font-weight: 600;
  font-size: 20px;
  line-height: 1.2;
  letter-spacing: -0.02em;
}
.more {
  margin: 22px 0 0;
  font-size: 16px;
  font-weight: 600;
}
.idea {
  align-items: center;
  margin-top: 0;
}
@media (max-width: 960px) {
  .top,
  .stage {
    grid-template-columns: minmax(0, 1fr);
  }
  .hero {
    padding-top: 100px;
  }
  .lib {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>

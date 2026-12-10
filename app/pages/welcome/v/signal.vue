<script setup lang="ts">
/**
 * Round 8 · Signal. Minimal and centred: a short headline, the toggle, the
 * phone straight below; then the four questions answered from your data, and
 * the raw watch readings next to what they mean. Near-black and ice blue,
 * Funnel Display.
 * Components: Answers, plus the numbers-vs-meaning rows.
 */
import '~/assets/css/landing-options.css'
import { APP_DARK } from '~/utils/landing-app'
import { MEANING, type AnswerKey } from '~/utils/landing-answers'

definePageMeta({ layout: false })
const display = useLandingOption('Less noise. More signal.', 'funnel')
const strained = ref(false)
const q = ref<AnswerKey>('fitter')
</script>

<template>
  <div class="lo" :style="[APP_DARK, { '--display': display, '--hi': strained ? '#ffa27a' : '#9fd8ff', '--lo-bg': '#060708' }]">
    <LandingUnderstandBar />
    <section class="hero">
      <LandingAurora :warm="strained" :calm="[[60, 120, 190], [40, 90, 160], [80, 150, 200], [30, 60, 110]]" ground="#060708" :strength="0.8" />
      <h1 class="lo-h1">Less noise. <em>More signal.</em></h1>
      <p class="lo-lede">Your watch gives you fifty numbers a day. TriPlan tells you the three that matter this morning, what they mean, and what today should be.</p>
      <div class="lo-cta c">
        <NuxtLink to="/register" class="lo-btn">Request access</NuxtLink>
        <span>Free during the beta</span>
      </div>
      <LandingToggle v-model="strained" class="tg" />
      <LandingExhalePhone :strained="strained" :tilt="false" :width="370" />
    </section>

    <section class="lo-sec">
      <h2 class="lo-h2">Four questions. <em>Answered from your data.</em></h2>
      <LandingAnswers v-model="q" class="ans" />
    </section>

    <section class="lo-sec">
      <h2 class="lo-h2">The number <em>and what it means.</em></h2>
      <ul class="mean">
        <li v-for="m in MEANING" :key="m.watch">
          <div><b>{{ m.watch }}</b><span>{{ m.tag }}</span></div>
          <p>{{ m.says }}</p>
        </li>
      </ul>
    </section>

    <LandingEnd title="Less noise." em="More signal." />
  </div>
</template>

<style scoped>
.hero {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 150px clamp(16px, 5vw, 48px) 40px;
  text-align: center;
}
.hero > :not(.au) {
  position: relative;
  z-index: 2;
}
.hero .lo-lede {
  margin-left: auto;
  margin-right: auto;
}
.c {
  justify-content: center;
  margin-top: 0;
}
.tg {
  margin: 56px 0 28px;
}
.ans {
  margin-top: 40px;
  max-width: 820px;
}
.mean {
  margin: 40px 0 0;
  padding: 0;
  list-style: none;
  border-top: 1px solid var(--ap-line);
}
.mean li {
  display: grid;
  grid-template-columns: 260px minmax(0, 1fr);
  gap: 24px;
  align-items: center;
  padding: 28px 0;
  border-bottom: 1px solid var(--ap-line);
}
.mean b {
  display: block;
  font-family: 'JetBrains Mono', monospace;
  font-weight: 500;
  font-size: 22px;
  color: var(--ap-mute);
}
.mean span {
  font-size: 15px;
  color: var(--ap-mute);
}
.mean p {
  margin: 0;
  font-family: var(--display);
  font-size: clamp(20px, 2.1vw, 28px);
  line-height: 1.3;
  letter-spacing: -0.015em;
}
@media (max-width: 960px) {
  .mean li {
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
  }
}
@media (max-width: 560px) {
  .hero {
    padding-top: 110px;
  }
}
</style>

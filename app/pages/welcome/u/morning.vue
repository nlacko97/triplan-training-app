<script setup lang="ts">
/**
 * Option 7 · Morning. The phone's lock screen at 6:40 with TriPlan's morning
 * brief and nudges stacking up: each one an answer in a line. Dawn gradient
 * (night blue into peach), Funnel Display. Uses the real morning brief and
 * phone nudges (opt-in) as the device.
 */
import { APP_DARK } from '~/utils/landing-app'
import { ANSWERS } from '~/utils/landing-answers'

definePageMeta({ layout: false })
const display = useLandingOption('Your training, explained every morning', 'funnel')

const NOTES = [
  { when: 'now', title: 'Morning brief · good to go', body: 'HRV back inside your normal, 7h40 of sleep. Threshold 3×1k stays on: 4:30–4:35 /km.' },
  ...ANSWERS.filter((a) => a.key !== 'recovered').map((a, i) => ({ when: ['yesterday', 'Sun', 'Sat'][i]!, title: `${a.q} ${a.verdict}.`, body: a.short })),
]
</script>

<template>
  <div class="o" :style="[APP_DARK, { '--display': display, '--hi': '#ffb38a' }]">
    <LandingUnderstandBar />
    <section class="hero">
      <div class="copy">
        <h1>Your training, <em>explained every morning.</em></h1>
        <p class="lede">TriPlan reads last night’s sleep, your HRV and yesterday’s session, then sends you one short brief: how you’re doing, what today looks like, and why. Ask it anything else in the app.</p>
        <div class="cta">
          <NuxtLink to="/register" class="btn">Request access</NuxtLink>
          <span>Free during the beta</span>
        </div>
      </div>
      <LandingHeroPhone :width="360" :lean="-6" :tab="null">
        <div class="lock">
          <p class="date">Tuesday 3 November</p>
          <p class="time">6:40</p>
          <ul class="notes">
            <li v-for="(n, i) in NOTES" :key="n.title" :style="{ animationDelay: `${0.4 + i * 0.5}s` }">
              <div class="nh"><i>TP</i><b>TriPlan</b><span>{{ n.when }}</span></div>
              <p class="nt">{{ n.title }}</p>
              <p class="nb">{{ n.body }}</p>
            </li>
          </ul>
        </div>
      </LandingHeroPhone>
    </section>
    <LandingUnderstandRest end-title="Wake up to" end-em="answers, not numbers." />
  </div>
</template>

<style scoped>
.o {
  min-height: 100vh;
  background:
    linear-gradient(180deg, #0c1024 0%, #1c1a3a 45%, #5a3a4e 80%, #b8705a 108%) top / 100% 110vh no-repeat,
    #0b0a09;
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  overflow-x: clip;
}
.hero {
  display: grid;
  grid-template-columns: minmax(0, 1.1fr) minmax(0, 0.9fr);
  align-items: center;
  gap: 48px;
  min-height: 100vh;
  padding: 120px clamp(16px, 5vw, 72px) 60px;
}
h1 {
  margin: 0;
  font-family: var(--display);
  font-weight: 600;
  font-size: clamp(46px, 6vw, 92px);
  line-height: 0.98;
  letter-spacing: -0.035em;
}
h1 em {
  display: block;
  font-style: normal;
  font-weight: 400;
  color: var(--hi);
}
.lede {
  max-width: 520px;
  margin: 26px 0 32px;
  font-size: 18px;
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
  color: #0c1024;
  font-weight: 600;
  font-size: 16px;
}
.btn:focus-visible {
  outline: 2px solid var(--hi);
  outline-offset: 3px;
}
.lock {
  height: 100%;
  padding: 18px 12px;
  background: linear-gradient(180deg, #141a3a, #3b2a44 60%, #8a5a50);
  color: #fff;
  text-align: center;
}
.date {
  margin: 10px 0 0;
  font-size: 14px;
  opacity: 0.85;
}
.time {
  margin: 0 0 22px;
  font-family: var(--display);
  font-weight: 600;
  font-size: 76px;
  line-height: 1;
  letter-spacing: -0.03em;
}
.notes {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
  text-align: left;
}
.notes li {
  padding: 10px 12px;
  border-radius: 18px;
  background: rgba(255, 255, 255, 0.16);
  backdrop-filter: blur(16px);
  animation: in 0.6s both;
}
.nh {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  opacity: 0.85;
}
.nh i {
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border-radius: 5px;
  background: var(--hi);
  color: #1c1a3a;
  font-style: normal;
  font-size: 8px;
  font-weight: 700;
}
.nh span {
  margin-left: auto;
}
.nt {
  margin: 4px 0 2px;
  font-size: 13px;
  font-weight: 600;
}
.nb {
  margin: 0;
  font-size: 12px;
  line-height: 1.4;
  opacity: 0.9;
}
@keyframes in {
  from {
    opacity: 0;
    transform: translateY(-10px) scale(0.97);
  }
}
@media (prefers-reduced-motion: reduce) {
  .notes li {
    animation: none;
  }
}
@media (max-width: 960px) {
  .hero {
    grid-template-columns: minmax(0, 1fr);
    min-height: 0;
    padding-top: 100px;
  }
}
</style>

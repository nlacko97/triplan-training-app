<script setup lang="ts">
/**
 * Option 6 · Proof. Leads with one number: 24 s/km faster at the same heart
 * rate as in May. The phone shows where that number comes from; the other
 * three answers follow as verdict cards. Plum-black and coral, Funnel Display.
 */
import { APP_DARK } from '~/utils/landing-app'
import { ANSWERS } from '~/utils/landing-answers'

definePageMeta({ layout: false })
const display = useLandingOption('Proof you’re getting fitter', 'funnel')
const others = ANSWERS.filter((a) => a.key !== 'fitter')
</script>

<template>
  <div class="o" :style="[APP_DARK, { '--display': display, '--hi': '#ff8a65' }]">
    <LandingUnderstandBar />
    <section class="hero">
      <div class="copy">
        <h1>Proof you’re <em>getting fitter.</em></h1>
        <p class="stat"><b>24</b><span>s/km faster than in May, at the same heart rate.</span></p>
        <p class="lede">TriPlan reads every session your Garmin records and finds the answers in it. Not a score from a black box: your own runs, plotted, explained in one sentence. Then it plans your week around what it finds.</p>
        <div class="cta">
          <NuxtLink to="/register" class="btn">Request access</NuxtLink>
          <span>Free during the beta</span>
        </div>
      </div>
      <LandingHeroPhone :width="360" :lean="-6">
        <LandingAnswerScreen kind="fitter" />
      </LandingHeroPhone>
    </section>

    <section class="more">
      <h2>And the other questions <em>you ask every week.</em></h2>
      <div class="cards">
        <article v-for="a in others" :key="a.key" class="card">
          <p class="q">{{ a.q }}</p>
          <p class="v" :class="a.tone">{{ a.verdict }}.</p>
          <p class="s">{{ a.short }}</p>
          <div class="ch"><LandingAnswerChart :kind="a.key" narrow /></div>
          <NuxtLink :to="`/learn/${a.why.slug}`" class="why">{{ a.why.title }} →</NuxtLink>
        </article>
      </div>
    </section>

    <LandingUnderstandRest />
  </div>
</template>

<style scoped>
.o {
  min-height: 100vh;
  background:
    radial-gradient(55% 45% at 78% 35%, rgba(255, 138, 101, 0.14), transparent 70%),
    #120d14;
  background-repeat: no-repeat;
  background-size: 100% 110vh;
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
h1,
h2 {
  margin: 0;
  font-family: var(--display);
  font-weight: 600;
  letter-spacing: -0.035em;
}
h1 {
  font-size: clamp(42px, 5vw, 72px);
  line-height: 1;
}
h2 {
  font-size: clamp(32px, 4vw, 56px);
  line-height: 1.04;
}
h1 em,
h2 em {
  display: block;
  font-style: normal;
  font-weight: 400;
  color: var(--hi);
}
.stat {
  display: flex;
  align-items: flex-end;
  gap: 18px;
  margin: 30px 0 6px;
}
.stat b {
  font-family: var(--display);
  font-weight: 700;
  font-size: clamp(120px, 15vw, 220px);
  line-height: 0.8;
  letter-spacing: -0.06em;
  color: var(--hi);
}
.stat span {
  max-width: 220px;
  padding-bottom: 8px;
  font-family: var(--display);
  font-size: clamp(18px, 1.8vw, 24px);
  line-height: 1.25;
}
.lede {
  max-width: 540px;
  margin: 26px 0 30px;
  font-size: 17px;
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
  background: var(--hi);
  color: #120d14;
  font-weight: 600;
  font-size: 16px;
}
.btn:focus-visible,
.why:focus-visible {
  outline: 2px solid var(--hi);
  outline-offset: 3px;
}
.more {
  max-width: 1200px;
  margin: 0 auto;
  padding: 100px clamp(16px, 4vw, 40px) 0;
}
.cards {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 20px;
  margin-top: 44px;
}
.card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 24px;
  border-radius: 24px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
}
.q {
  margin: 0;
  font-size: 15px;
  color: var(--ap-mute);
}
.v {
  margin: 0;
  font-family: var(--display);
  font-size: 40px;
  font-weight: 600;
  letter-spacing: -0.03em;
}
.v.pos {
  color: var(--ap-pos);
}
.v.warn {
  color: var(--ap-warn);
}
.s {
  margin: 0;
  font-size: 15px;
  line-height: 1.55;
  color: var(--ap-ink2);
}
.ch {
  margin: 8px 0 4px;
}
.why {
  margin-top: auto;
  padding-top: 12px;
  border-top: 1px solid var(--ap-line);
  font-size: 14px;
  color: var(--ap-mute);
}
.why:hover {
  color: var(--ap-ink);
}
@media (max-width: 960px) {
  .hero {
    grid-template-columns: minmax(0, 1fr);
    min-height: 0;
    padding-top: 100px;
  }
  .cards {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>

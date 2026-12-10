<script setup lang="ts">
/**
 * Option 1 · Lens. The first Exhale's tilting phone, now showing answers:
 * the question chips under the headline change what the phone shows.
 * Dark, soft teal glow, Funnel Display.
 */
import { APP_DARK } from '~/utils/landing-app'
import { ANSWERS } from '~/utils/landing-answers'

definePageMeta({ layout: false })
const display = useLandingOption('Finally understand your training', 'funnel')
const { active, pick } = useAnswerRotation(6000)
</script>

<template>
  <div class="o" :style="[APP_DARK, { '--display': display, '--hi': '#5fd3b0' }]">
    <LandingUnderstandBar />
    <section class="hero">
      <div class="copy">
        <h1>Finally understand <em>your training.</em></h1>
        <p class="lede">TriPlan turns the numbers from your Garmin into answers: are you getting fitter, are you recovered, did that session work. Then it plans your week around them, and around your life.</p>
        <div class="qs" role="group" aria-label="Ask a question">
          <button v-for="a in ANSWERS" :key="a.key" :class="{ on: active === a.key }" :aria-pressed="active === a.key" @click="pick(a.key)">{{ a.q }}</button>
        </div>
        <div class="cta">
          <NuxtLink to="/register" class="btn">Request access</NuxtLink>
          <span>Free during the beta</span>
        </div>
      </div>
      <LandingHeroPhone :width="370">
        <LandingAnswerScreen :kind="active" />
      </LandingHeroPhone>
    </section>
    <LandingUnderstandRest />
  </div>
</template>

<style scoped>
.o {
  min-height: 100vh;
  background:
    radial-gradient(60% 50% at 75% 30%, rgba(95, 211, 176, 0.16), transparent 70%),
    radial-gradient(50% 40% at 10% 80%, rgba(61, 127, 184, 0.14), transparent 70%),
    #0b0a09;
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
h1 {
  margin: 0;
  font-family: var(--display);
  font-weight: 600;
  font-size: clamp(48px, 6.6vw, 98px);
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
  max-width: 540px;
  margin: 26px 0 28px;
  font-size: 18px;
  line-height: 1.6;
  color: var(--ap-ink2);
}
.qs {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  max-width: 560px;
  margin-bottom: 34px;
}
.qs button {
  padding: 10px 16px;
  border-radius: 99px;
  border: 1px solid var(--ap-line);
  font-size: 14px;
  color: var(--ap-ink2);
  transition: all 0.3s;
}
.qs button.on {
  border-color: var(--hi);
  color: var(--ap-ink);
  background: color-mix(in srgb, var(--hi) 14%, transparent);
}
.qs button:focus-visible,
.btn:focus-visible {
  outline: 2px solid var(--hi);
  outline-offset: 3px;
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
  color: #0b0a09;
  font-weight: 600;
  font-size: 16px;
}
@media (max-width: 960px) {
  .hero {
    grid-template-columns: minmax(0, 1fr);
    min-height: 0;
    padding-top: 100px;
  }
}
</style>

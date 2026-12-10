<script setup lang="ts">
/**
 * Option 10 · Still. Light and quiet: a centred headline, one button, and a
 * large straight-on phone with the answer on it; the questions sit under the
 * phone. Soft mint-to-white, Funnel Display.
 */
import { APP_LIGHT } from '~/utils/landing-app'
import { ANSWERS } from '~/utils/landing-answers'

definePageMeta({ layout: false })
const display = useLandingOption('Understand your training', 'funnel')
const { active, pick } = useAnswerRotation(6000)
</script>

<template>
  <div class="o" :style="[APP_LIGHT, { '--display': display, '--hi': '#0f8a68', '--ap-bg': '#f7f8f5', '--ap-card': '#ffffff' }]">
    <LandingUnderstandBar />
    <section class="hero">
      <h1>Understand <em>your training.</em></h1>
      <p class="lede">Your Garmin records everything. TriPlan tells you what it means, in plain words, and plans your week around it.</p>
      <div class="cta">
        <NuxtLink to="/register" class="btn">Request access</NuxtLink>
        <span>Free during the beta</span>
      </div>
      <div class="phone">
        <LandingHeroPhone :width="380" :tilt="false">
          <LandingAnswerScreen :kind="active" />
        </LandingHeroPhone>
      </div>
      <div class="qs" role="group" aria-label="Pick a question">
        <button v-for="a in ANSWERS" :key="a.key" :class="{ on: active === a.key }" :aria-pressed="active === a.key" @click="pick(a.key)">{{ a.q }}</button>
      </div>
    </section>
    <LandingUnderstandRest />
  </div>
</template>

<style scoped>
.o {
  min-height: 100vh;
  background: linear-gradient(180deg, #e3f3ec 0%, var(--ap-bg) 900px) no-repeat;
  background-color: var(--ap-bg);
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  overflow-x: clip;
}
.hero {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 150px clamp(16px, 5vw, 48px) 0;
  text-align: center;
}
h1 {
  margin: 0;
  font-family: var(--display);
  font-weight: 600;
  font-size: clamp(52px, 8vw, 128px);
  line-height: 0.94;
  letter-spacing: -0.05em;
}
h1 em {
  display: block;
  font-style: normal;
  font-weight: 400;
  color: var(--hi);
}
.lede {
  max-width: 520px;
  margin: 28px 0 30px;
  font-size: 19px;
  line-height: 1.55;
  color: var(--ap-ink2);
}
.cta {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  align-items: center;
  gap: 18px;
}
.cta span {
  font-size: 15px;
  color: var(--ap-ink2);
}
.btn {
  padding: 15px 28px;
  border-radius: 99px;
  background: var(--ap-ink);
  color: var(--ap-bg);
  font-weight: 600;
  font-size: 16px;
}
.phone {
  margin-top: 64px;
}
.qs {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  max-width: 640px;
  margin-top: 28px;
}
.qs button {
  padding: 10px 16px;
  border-radius: 99px;
  border: 1px solid var(--ap-line);
  background: var(--ap-card);
  font-size: 14px;
  color: var(--ap-ink2);
  transition: all 0.3s;
}
.qs button.on {
  border-color: var(--ap-ink);
  color: var(--ap-ink);
}
.qs button:focus-visible,
.btn:focus-visible {
  outline: 2px solid var(--hi);
  outline-offset: 3px;
}
@media (max-width: 560px) {
  .hero {
    padding-top: 110px;
  }
  .phone {
    margin-top: 40px;
  }
}
</style>

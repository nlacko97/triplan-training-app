<script setup lang="ts">
/**
 * Option 3 · Paper. Light and editorial: a big headline across the top, the
 * phone on the right, and the four answers as a row of index cards under the
 * headline that switch what the phone shows. Warm off-white, deep green, Geist.
 */
import { APP_LIGHT } from '~/utils/landing-app'
import { ANSWERS } from '~/utils/landing-answers'

definePageMeta({ layout: false })
const display = useLandingOption('See what your training is really doing', 'geist')
const { active, pick } = useAnswerRotation(6000)
</script>

<template>
  <div class="o" :style="[APP_LIGHT, { '--display': display, '--hi': '#1f7a52', '--ap-bg': '#f4f2ec', '--ap-card': '#ffffff' }]">
    <LandingUnderstandBar />
    <section class="hero">
      <div class="copy">
        <h1>See what your training <em>is really doing.</em></h1>
        <p class="lede">Your Garmin records everything. TriPlan reads it and tells you, in plain words, whether it’s working. Then it plans your week around the answers and around your life.</p>
        <div class="cta">
          <NuxtLink to="/register" class="btn">Request access</NuxtLink>
          <span>Free during the beta</span>
        </div>
        <ol class="cards">
          <li v-for="a in ANSWERS" :key="a.key">
            <button :class="{ on: active === a.key }" :aria-pressed="active === a.key" @click="pick(a.key)">
              <span class="q">{{ a.q }}</span>
              <b :class="a.tone">{{ a.verdict }}</b>
            </button>
          </li>
        </ol>
      </div>
      <div class="phone">
        <LandingHeroPhone :width="350" :tilt="false" :halo="false">
          <LandingAnswerScreen :kind="active" />
        </LandingHeroPhone>
      </div>
    </section>
    <LandingUnderstandRest />
  </div>
</template>

<style scoped>
.o {
  min-height: 100vh;
  background: var(--ap-bg);
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  overflow-x: clip;
}
.hero {
  display: grid;
  grid-template-columns: minmax(0, 1.25fr) minmax(0, 0.75fr);
  align-items: center;
  gap: 48px;
  max-width: 1320px;
  margin: 0 auto;
  min-height: 100vh;
  padding: 120px clamp(16px, 5vw, 64px) 60px;
}
h1 {
  margin: 0;
  font-family: var(--display);
  font-weight: 600;
  font-size: clamp(46px, 6.4vw, 100px);
  line-height: 0.96;
  letter-spacing: -0.045em;
}
h1 em {
  display: block;
  font-style: normal;
  font-weight: 400;
  color: var(--hi);
}
.lede {
  max-width: 560px;
  margin: 26px 0 30px;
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
  color: var(--ap-bg);
  font-weight: 600;
  font-size: 16px;
}
.cards {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
  margin: 48px 0 0;
  padding: 0;
  list-style: none;
}
.cards button {
  display: grid;
  gap: 18px;
  width: 100%;
  height: 100%;
  padding: 16px;
  border-radius: 16px;
  border: 1px solid var(--ap-line);
  background: var(--ap-card);
  text-align: left;
  transition:
    border-color 0.3s,
    transform 0.3s;
}
.cards button.on {
  border-color: var(--ap-ink);
  transform: translateY(-3px);
}
.cards .q {
  font-size: 14px;
  line-height: 1.35;
  color: var(--ap-ink2);
}
.cards b {
  align-self: end;
  font-family: var(--display);
  font-weight: 600;
  font-size: 22px;
}
.cards b.pos {
  color: var(--ap-pos);
}
.cards b.warn {
  color: var(--ap-warn);
}
.cards button:focus-visible,
.btn:focus-visible {
  outline: 2px solid var(--hi);
  outline-offset: 3px;
}
.phone {
  transform: rotate(2deg);
}
@media (max-width: 1100px) {
  .cards {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 960px) {
  .hero {
    grid-template-columns: minmax(0, 1fr);
    min-height: 0;
    padding-top: 100px;
  }
  .phone {
    transform: none;
  }
}
</style>

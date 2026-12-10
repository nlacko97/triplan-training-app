<script setup lang="ts">
/**
 * Option 4 · Split. Two phones side by side: the watch app's raw numbers on
 * the left (grey, flat), TriPlan's answer for the same moment on the right.
 * The highlighted raw number follows the answer. Dark, Bricolage Grotesque.
 * The "numbers vs meaning" section is skipped below: the hero is that idea.
 */
import { APP_DARK } from '~/utils/landing-app'
import { ANSWERS, type AnswerKey } from '~/utils/landing-answers'

definePageMeta({ layout: false })
const display = useLandingOption('Same data. Finally makes sense.', 'bricolage')
const { active, pick } = useAnswerRotation(5500)

const RAW: { k: string; v: string; sub: string; for: AnswerKey }[] = [
  { k: 'Avg pace', v: '5:28 /km', sub: 'Avg HR 145', for: 'fitter' },
  { k: 'HRV status', v: '52 ms', sub: 'Unbalanced', for: 'recovered' },
  { k: 'Easy run', v: '50:12', sub: 'Avg HR 144 · Base', for: 'easy' },
  { k: 'Training effect', v: '3.4', sub: 'Threshold', for: 'intervals' },
  { k: 'Sleep', v: '7h41', sub: 'Score 79', for: 'fitter' },
]
</script>

<template>
  <div class="o" :style="[APP_DARK, { '--display': display, '--hi': '#7dd3fc' }]">
    <LandingUnderstandBar />
    <section class="hero">
      <div class="copy">
        <h1>Same data. <em>Finally makes sense.</em></h1>
        <p class="lede">Your watch hands you numbers. TriPlan tells you what they mean: whether you’re getting fitter, whether you’re recovered, whether the session worked. Then it plans your week around it.</p>
        <div class="cta">
          <NuxtLink to="/register" class="btn">Request access</NuxtLink>
          <span>Free during the beta</span>
        </div>
      </div>
      <div class="pair">
        <figure class="side">
          <figcaption>Your watch</figcaption>
          <LandingHeroPhone :width="260" :tilt="false" :halo="false" :tab="null" class="raw-phone">
            <ul class="raw">
              <li v-for="r in RAW" :key="r.k" :class="{ on: r.for === active && r.k !== 'Sleep' }">
                <span>{{ r.k }}</span>
                <b>{{ r.v }}</b>
                <small>{{ r.sub }}</small>
              </li>
            </ul>
          </LandingHeroPhone>
        </figure>
        <span class="arrow" aria-hidden="true">→</span>
        <figure class="side">
          <figcaption>TriPlan</figcaption>
          <LandingHeroPhone :width="320" :tilt="false">
            <LandingAnswerScreen :kind="active" />
          </LandingHeroPhone>
        </figure>
      </div>
      <div class="qs" role="group" aria-label="Pick a question">
        <button v-for="a in ANSWERS" :key="a.key" :class="{ on: active === a.key }" :aria-pressed="active === a.key" @click="pick(a.key)">{{ a.q }}</button>
      </div>
    </section>
    <LandingUnderstandRest :meaning="false" end-title="Same data." end-em="Finally makes sense." />
  </div>
</template>

<style scoped>
.o {
  min-height: 100vh;
  background: #0d0f12;
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  overflow-x: clip;
}
.hero {
  display: grid;
  grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.2fr);
  align-items: center;
  gap: 32px 48px;
  min-height: 100vh;
  padding: 120px clamp(16px, 5vw, 64px) 60px;
}
h1 {
  margin: 0;
  font-family: var(--display);
  font-weight: 700;
  font-size: clamp(46px, 5.6vw, 86px);
  line-height: 0.98;
  letter-spacing: -0.04em;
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
  color: #0d0f12;
  font-weight: 600;
  font-size: 16px;
}
.pair {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 18px;
}
.side {
  margin: 0;
  display: grid;
  gap: 12px;
  justify-items: center;
}
figcaption {
  font-size: 15px;
  color: var(--ap-mute);
}
.raw-phone {
  filter: saturate(0);
  opacity: 0.85;
}
.raw {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 16px 12px 22px;
  list-style: none;
}
.raw li {
  display: grid;
  gap: 2px;
  padding: 12px 14px;
  border-radius: 14px;
  background: #1f1f1f;
  transition: background 0.4s;
}
.raw li.on {
  background: #3a3a3a;
}
.raw span {
  font-size: 11px;
  color: #9a9a9a;
}
.raw b {
  font-family: 'JetBrains Mono', monospace;
  font-size: 20px;
  color: #e6e6e6;
}
.raw small {
  font-size: 11px;
  color: #9a9a9a;
}
.arrow {
  font-size: 36px;
  color: var(--hi);
}
.qs {
  grid-column: 2;
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
}
.qs button {
  padding: 9px 15px;
  border-radius: 99px;
  border: 1px solid var(--ap-line);
  font-size: 14px;
  color: var(--ap-ink2);
  transition: all 0.3s;
}
.qs button.on {
  border-color: var(--hi);
  color: var(--ap-ink);
  background: color-mix(in srgb, var(--hi) 12%, transparent);
}
.qs button:focus-visible,
.btn:focus-visible {
  outline: 2px solid var(--hi);
  outline-offset: 3px;
}
@media (max-width: 1100px) {
  .hero {
    grid-template-columns: minmax(0, 1fr);
    min-height: 0;
    padding-top: 100px;
  }
  .qs {
    grid-column: 1;
  }
}
@media (max-width: 640px) {
  .pair {
    gap: 8px;
  }
  .arrow {
    display: none;
  }
  .side:first-child {
    display: none;
  }
}
</style>

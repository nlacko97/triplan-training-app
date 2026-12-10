<script setup lang="ts">
/**
 * Option 5 · Pinned. A short hero, then the four questions scroll past on the
 * left while the phone stays pinned on the right and answers whichever one is
 * in view. On a phone the pin is dropped and each question carries its own
 * chart. Deep navy, Funnel Display.
 */
import { APP_DARK } from '~/utils/landing-app'
import { ANSWERS, type AnswerKey } from '~/utils/landing-answers'

definePageMeta({ layout: false })
const display = useLandingOption('Four questions your watch can’t answer', 'funnel')

const active = ref<AnswerKey>('fitter')
const blocks = ref<HTMLElement[]>([])
let io: IntersectionObserver | undefined
onMounted(() => {
  io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) if (e.isIntersecting) active.value = (e.target as HTMLElement).dataset.key as AnswerKey
    },
    { rootMargin: '-45% 0px -45% 0px' },
  )
  blocks.value.forEach((b) => io!.observe(b))
})
onBeforeUnmount(() => io?.disconnect())
</script>

<template>
  <div class="o" :style="[APP_DARK, { '--display': display, '--hi': '#8ab4ff' }]">
    <LandingUnderstandBar />
    <section class="hero">
      <h1>Four questions <em>your watch can’t answer.</em></h1>
      <p class="lede">TriPlan reads everything your Garmin records and answers them in plain words, with your own numbers. Then it plans your week around the answers.</p>
      <div class="cta">
        <NuxtLink to="/register" class="btn">Request access</NuxtLink>
        <span>Free during the beta</span>
      </div>
    </section>

    <section class="story">
      <div class="steps">
        <article v-for="(a, i) in ANSWERS" :key="a.key" ref="blocks" :data-key="a.key" class="step" :class="{ on: active === a.key }">
          <span class="n">{{ i + 1 }}</span>
          <h2>{{ a.q }}</h2>
          <p class="verdict" :class="a.tone">{{ a.verdict }}.</p>
          <p class="a">{{ a.a.replace(/^(Yes|Not yet|Not quite)\. /, '') }}</p>
          <div class="inline-chart"><LandingAnswerChart :kind="a.key" narrow /></div>
          <NuxtLink :to="`/learn/${a.why.slug}`" class="why">How we work this out: {{ a.why.title }} →</NuxtLink>
        </article>
      </div>
      <div class="pin">
        <LandingHeroPhone :width="360" :lean="-4">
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
  background:
    radial-gradient(60% 40% at 50% 0%, rgba(138, 180, 255, 0.16), transparent 70%),
    #0a0e1a;
  background-repeat: no-repeat;
  background-size: 100% 100vh;
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  overflow-x: clip;
}
.hero {
  max-width: 1000px;
  margin: 0 auto;
  padding: 170px clamp(16px, 5vw, 48px) 40px;
  text-align: center;
}
h1 {
  margin: 0;
  font-family: var(--display);
  font-weight: 600;
  font-size: clamp(46px, 6.4vw, 96px);
  line-height: 0.98;
  letter-spacing: -0.04em;
  text-wrap: balance;
}
h1 em {
  display: block;
  font-style: normal;
  font-weight: 400;
  color: var(--hi);
}
.lede {
  max-width: 600px;
  margin: 26px auto 32px;
  font-size: 18px;
  line-height: 1.6;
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
  padding: 14px 26px;
  border-radius: 99px;
  background: var(--ap-ink);
  color: #0a0e1a;
  font-weight: 600;
  font-size: 16px;
}
.btn:focus-visible,
.why:focus-visible {
  outline: 2px solid var(--hi);
  outline-offset: 3px;
}
.story {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 420px;
  gap: 60px;
  max-width: 1180px;
  margin: 0 auto;
  padding: 60px clamp(16px, 4vw, 40px) 0;
}
.step {
  display: grid;
  align-content: center;
  gap: 12px;
  min-height: 80vh;
  opacity: 0.35;
  transition: opacity 0.5s;
}
.step.on {
  opacity: 1;
}
.n {
  font-family: 'JetBrains Mono', monospace;
  font-size: 15px;
  color: var(--hi);
}
h2 {
  margin: 0;
  font-family: var(--display);
  font-weight: 600;
  font-size: clamp(34px, 4vw, 58px);
  line-height: 1.02;
  letter-spacing: -0.035em;
}
.verdict {
  margin: 0;
  font-family: var(--display);
  font-size: clamp(26px, 2.6vw, 36px);
  font-weight: 400;
}
.verdict.pos {
  color: var(--ap-pos);
}
.verdict.warn {
  color: var(--ap-warn);
}
.a {
  max-width: 520px;
  margin: 0;
  font-size: 18px;
  line-height: 1.6;
  color: var(--ap-ink2);
}
.inline-chart {
  display: none;
}
.why {
  margin-top: 8px;
  font-size: 15px;
  color: var(--ap-mute);
}
.why:hover {
  color: var(--ap-ink);
}
.pin {
  position: sticky;
  top: calc((100vh - 760px) / 2);
  align-self: start;
  padding-top: 40px;
}
@media (max-width: 960px) {
  .story {
    grid-template-columns: minmax(0, 1fr);
    gap: 0;
  }
  .pin {
    display: none;
  }
  .step {
    min-height: 0;
    padding: 50px 0;
    opacity: 1;
  }
  .inline-chart {
    display: block;
    padding: 16px 10px 8px 0;
    border-radius: 18px;
    background: var(--ap-card);
    border: 1px solid var(--ap-line);
  }
}
</style>

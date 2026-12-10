<script setup lang="ts">
/**
 * Option 2 · Dialogue. The phone shows the app's coach chat: the athlete
 * asks, the answer comes back as a sentence with the chart inside it. The
 * questions cycle on their own; the chips pick one. Graphite and warm amber.
 */
import { APP_DARK } from '~/utils/landing-app'
import { ANSWERS, answerOf } from '~/utils/landing-answers'

definePageMeta({ layout: false })
const display = useLandingOption('Ask your training anything', 'funnel')
const { active, pick } = useAnswerRotation(6500)
const a = computed(() => answerOf(active.value))
</script>

<template>
  <div class="o" :style="[APP_DARK, { '--display': display, '--hi': '#f2b45c' }]">
    <LandingUnderstandBar />
    <section class="hero">
      <div class="copy">
        <h1>Ask your training. <em>Get a straight answer.</em></h1>
        <p class="lede">TriPlan has read every session, every night of sleep and every heartbeat your Garmin recorded. Ask it anything in plain words. It answers with your own numbers, and shows you the chart.</p>
        <div class="cta">
          <NuxtLink to="/register" class="btn">Request access</NuxtLink>
          <span>Free during the beta</span>
        </div>
        <div class="qs" role="group" aria-label="Try a question">
          <button v-for="q in ANSWERS" :key="q.key" :class="{ on: active === q.key }" :aria-pressed="active === q.key" @click="pick(q.key)">“{{ q.q }}”</button>
        </div>
      </div>
      <LandingHeroPhone :width="370" :lean="-6" tab="coach">
        <div class="chat">
          <p class="chat-k">Coach</p>
          <Transition name="fade" mode="out-in">
            <div :key="active" class="chat-thread">
              <p class="me">{{ a.q }}</p>
              <div class="coach">
                <p>{{ a.a }}</p>
                <div class="chart"><LandingAnswerChart :kind="active" narrow /></div>
                <p class="why">From your data · {{ a.why.title }}</p>
              </div>
            </div>
          </Transition>
          <div class="input"><span>Ask about your training…</span><i>↑</i></div>
        </div>
      </LandingHeroPhone>
    </section>
    <LandingUnderstandRest end-title="Ask your first question" end-em="tonight." />
  </div>
</template>

<style scoped>
.o {
  min-height: 100vh;
  background:
    radial-gradient(55% 45% at 72% 35%, rgba(242, 180, 92, 0.13), transparent 70%),
    #121214;
  background-repeat: no-repeat;
  background-size: 100% 110vh;
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  overflow-x: clip;
}
.hero {
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.95fr);
  align-items: center;
  gap: 48px;
  min-height: 100vh;
  padding: 120px clamp(16px, 5vw, 72px) 60px;
}
h1 {
  margin: 0;
  font-family: var(--display);
  font-weight: 600;
  font-size: clamp(46px, 6vw, 90px);
  line-height: 1;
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
  background: var(--hi);
  color: #121214;
  font-weight: 600;
  font-size: 16px;
}
.qs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 18px;
  margin-top: 40px;
}
.qs button {
  font-size: 15px;
  color: var(--ap-mute);
  border-bottom: 1px solid transparent;
  transition: color 0.3s;
}
.qs button.on {
  color: var(--ap-ink);
  border-bottom-color: var(--hi);
}
.qs button:focus-visible,
.btn:focus-visible {
  outline: 2px solid var(--hi);
  outline-offset: 3px;
}
.chat {
  display: flex;
  flex-direction: column;
  gap: 12px;
  height: 100%;
  padding: 14px 14px 16px;
  font-family: 'Sora', sans-serif;
}
.chat-k {
  margin: 0 4px;
  font-family: 'Anybody', sans-serif;
  font-variation-settings: 'wdth' 90;
  font-weight: 800;
  font-size: 22px;
}
.chat-thread {
  display: grid;
  gap: 10px;
}
.me {
  justify-self: end;
  max-width: 80%;
  margin: 0;
  padding: 10px 14px;
  border-radius: 18px 18px 4px 18px;
  background: var(--ap-ink);
  color: var(--ap-bg);
  font-size: 14px;
}
.coach {
  max-width: 96%;
  padding: 12px 12px 10px;
  border-radius: 18px 18px 18px 4px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
}
.coach > p:first-child {
  margin: 0 2px 10px;
  font-size: 14px;
  line-height: 1.5;
}
.chart {
  padding: 8px 6px 4px 0;
  border-radius: 12px;
  background: var(--ap-bg);
}
.why {
  margin: 8px 2px 0;
  font-size: 11px;
  color: var(--ap-mute);
}
.input {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: auto;
  padding: 10px 10px 10px 16px;
  border-radius: 99px;
  border: 1px solid var(--ap-line);
  font-size: 13px;
  color: var(--ap-mute);
}
.input i {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--hi);
  color: #121214;
  font-style: normal;
}
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.35s;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
@media (max-width: 960px) {
  .hero {
    grid-template-columns: minmax(0, 1fr);
    min-height: 0;
    padding-top: 100px;
  }
}
</style>

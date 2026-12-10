<script setup lang="ts">
/**
 * Everything below the hero on the "understand your training" landing
 * options: numbers vs meaning, the week that adapts, a short list of what
 * else is in the app, the closing call to action and the footer. Styled only
 * through the page's tokens (--ap-* palette, --hi accent, --display face), so
 * each option can theme it.
 */
import { DEMO_EVENTS, type DemoEvent } from '~/utils/landing-demo'
import { MEANING } from '~/utils/landing-answers'

withDefaults(defineProps<{ meaning?: boolean; endTitle?: string; endEm?: string }>(), {
  meaning: true,
  endTitle: 'See what your training',
  endEm: 'is really doing.',
})

const event = ref<DemoEvent['key']>('lowhrv')
const accepted = ref(false)
watch(event, () => (accepted.value = false))
const trigger = computed(() => DEMO_EVENTS.find((e) => e.key === event.value)!.trigger)

const MORE = [
  { t: 'Race day, planned', d: 'Targets for your course, predicted splits and a fuel plan.' },
  { t: 'Workouts you can write', d: 'Type a session like a coach would. TriPlan checks it.' },
  { t: 'Friends', d: 'See each other’s sessions. Never each other’s health data.' },
  { t: '100+ explainers', d: 'Every number in the app links to what it means and the research behind it.', to: '/learn' },
] as const
</script>

<template>
  <div class="ur">
    <section v-if="meaning" class="ur-sec">
      <h2>Your watch gives you numbers. <em>TriPlan tells you what they mean.</em></h2>
      <ul class="ur-mean">
        <li v-for="m in MEANING" :key="m.watch">
          <div class="ur-watch">
            <b>{{ m.watch }}</b>
            <span>{{ m.tag }}</span>
          </div>
          <span class="ur-arrow" aria-hidden="true">→</span>
          <p>{{ m.says }}</p>
        </li>
      </ul>
    </section>

    <section class="ur-sec">
      <h2>Then a week <em>that fits your life.</em></h2>
      <p class="ur-body">Every Sunday TriPlan drafts next week from what your data says. A bad night, a work trip, a crushed Thursday: tell it, and it redrafts with the rules a good coach uses. Nothing changes until you accept.</p>
      <div class="ur-evs" role="group" aria-label="What happened this week">
        <button v-for="e in DEMO_EVENTS" :key="e.key" :class="{ on: event === e.key }" :aria-pressed="event === e.key" @click="event = e.key">{{ e.label }}</button>
      </div>
      <p class="ur-trigger">{{ trigger }}</p>
      <div class="ur-week">
        <LandingAppWeek :event="event" :ghosts="!accepted" class="ur-board" />
        <LandingAppChat :event="event" :accepted="accepted" class="ur-chat" @accept="accepted = true" />
      </div>
    </section>

    <section class="ur-sec">
      <h2>Also in TriPlan</h2>
      <ul class="ur-more">
        <li v-for="f in MORE" :key="f.t">
          <NuxtLink v-if="'to' in f" :to="f.to"><b>{{ f.t }} →</b></NuxtLink>
          <b v-else>{{ f.t }}</b>
          <p>{{ f.d }}</p>
        </li>
      </ul>
    </section>

    <section class="ur-end">
      <h2>{{ endTitle }} <em>{{ endEm }}</em></h2>
      <NuxtLink to="/register" class="ur-btn">Request access</NuxtLink>
    </section>

    <footer class="ur-foot">
      <span>© TriPlan</span>
      <nav><NuxtLink to="/learn">Learn</NuxtLink><NuxtLink to="/privacy">Privacy</NuxtLink><NuxtLink to="/terms">Terms</NuxtLink><NuxtLink to="/legal">Legal</NuxtLink></nav>
    </footer>
  </div>
</template>

<style scoped>
.ur {
  color: var(--ap-ink);
}
h2 {
  max-width: 900px;
  margin: 0;
  font-family: var(--display, 'Sora'), sans-serif;
  font-weight: 600;
  font-size: clamp(32px, 4vw, 56px);
  line-height: 1.04;
  letter-spacing: -0.035em;
  text-wrap: balance;
}
h2 em {
  display: block;
  font-style: normal;
  font-weight: 400;
  color: var(--hi, var(--ap-pos));
}
.ur-sec {
  max-width: 1200px;
  margin: 0 auto;
  padding: 140px clamp(16px, 4vw, 40px) 0;
}
.ur-body {
  max-width: 640px;
  margin: 22px 0 0;
  font-size: 17px;
  line-height: 1.65;
  color: var(--ap-ink2);
}
.ur-mean {
  margin: 48px 0 0;
  padding: 0;
  list-style: none;
  border-top: 1px solid var(--ap-line);
}
.ur-mean li {
  display: grid;
  grid-template-columns: 260px 40px minmax(0, 1fr);
  align-items: center;
  gap: 20px;
  padding: 30px 0;
  border-bottom: 1px solid var(--ap-line);
}
.ur-watch {
  display: grid;
  gap: 4px;
}
.ur-watch b {
  font-family: 'JetBrains Mono', monospace;
  font-weight: 500;
  font-size: 22px;
  color: var(--ap-mute);
}
.ur-watch span {
  font-size: 15px;
  color: var(--ap-mute);
}
.ur-arrow {
  font-size: 28px;
  color: var(--hi, var(--ap-pos));
}
.ur-mean p {
  margin: 0;
  font-family: var(--display, 'Sora'), sans-serif;
  font-size: clamp(20px, 2.1vw, 28px);
  line-height: 1.3;
  letter-spacing: -0.015em;
  text-wrap: pretty;
}
.ur-evs {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 34px;
}
.ur-evs button {
  padding: 10px 18px;
  border-radius: 99px;
  border: 1px solid var(--ap-line);
  font-size: 14px;
  color: var(--ap-ink2);
  transition: all 0.3s;
}
.ur-evs button.on {
  border-color: var(--hi, var(--ap-pos));
  color: var(--ap-ink);
  background: color-mix(in srgb, var(--hi, var(--ap-pos)) 12%, transparent);
}
.ur-evs button:focus-visible,
.ur-btn:focus-visible,
.ur-more a:focus-visible {
  outline: 2px solid var(--hi, var(--ap-pos));
  outline-offset: 3px;
}
.ur-trigger {
  margin: 16px 0 24px;
  font-size: 18px;
  color: var(--ap-ink2);
}
.ur-week {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 320px;
  gap: 22px;
  align-items: center;
}
.ur-board {
  --ap-hi: var(--hi);
}
.ur-board :deep(.ap-wk-s.changed) {
  box-shadow:
    0 0 0 1.5px var(--hi, var(--ap-pos)),
    0 0 22px -2px var(--hi, var(--ap-pos));
}
.ur-chat {
  min-height: 320px;
}
.ur-more {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 32px;
  margin: 36px 0 0;
  padding: 26px 0 0;
  list-style: none;
  border-top: 1px solid var(--ap-line);
}
.ur-more b {
  font-family: var(--display, 'Sora'), sans-serif;
  font-weight: 600;
  font-size: 21px;
  letter-spacing: -0.02em;
}
.ur-more a:hover b {
  color: var(--hi, var(--ap-pos));
}
.ur-more p {
  margin: 8px 0 0;
  font-size: 15px;
  line-height: 1.55;
  color: var(--ap-ink2);
}
.ur-end {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 34px;
  padding: 170px 16px 150px;
  text-align: center;
}
.ur-btn {
  display: inline-flex;
  padding: 14px 26px;
  border-radius: 99px;
  background: var(--ap-ink);
  color: var(--ap-bg);
  font-weight: 600;
  font-size: 16px;
}
.ur-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  padding: 26px clamp(16px, 4vw, 48px);
  border-top: 1px solid var(--ap-line);
  font-size: 13px;
  color: var(--ap-mute);
}
.ur-foot nav {
  display: flex;
  gap: 18px;
}
@media (max-width: 1080px) {
  .ur-more {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 960px) {
  .ur-week {
    grid-template-columns: minmax(0, 1fr);
  }
  .ur-mean li {
    grid-template-columns: minmax(0, 1fr);
    gap: 10px;
    padding: 24px 0;
  }
  .ur-arrow {
    display: none;
  }
}
@media (max-width: 560px) {
  .ur-sec {
    padding-top: 100px;
  }
  .ur-more {
    grid-template-columns: minmax(0, 1fr);
    gap: 22px;
  }
  .ur-end {
    padding: 110px 16px 100px;
  }
}
</style>

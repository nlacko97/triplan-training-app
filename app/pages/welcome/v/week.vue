<script setup lang="ts">
/**
 * Round 8 · Week. The plan that explains itself: the week board redrafting
 * live behind the hero, then the Sunday review with its reasons. Forest
 * aurora, Funnel Display.
 * Components: Week, Chat, Sunday.
 */
import '~/assets/css/landing-options.css'
import { APP_DARK } from '~/utils/landing-app'
import { DEMO_EVENTS, type DemoEvent } from '~/utils/landing-demo'

definePageMeta({ layout: false })
const display = useLandingOption('A plan that explains itself', 'funnel')
const strained = ref(false)
const event = ref<DemoEvent['key']>('travel')
const accepted = ref(false)
watch(event, () => (accepted.value = false))
const trigger = computed(() => DEMO_EVENTS.find((e) => e.key === event.value)!.trigger)
</script>

<template>
  <div class="lo" :style="[APP_DARK, { '--display': display, '--hi': strained ? '#ffb070' : '#7fe0a8', '--lo-bg': '#08100c' }]">
    <LandingUnderstandBar />
    <section class="lo-hero">
      <LandingAurora :warm="strained" :calm="[[40, 140, 90], [30, 110, 120], [90, 170, 100], [20, 80, 60]]" ground="#08100c" />
      <div>
        <h1 class="lo-h1">A plan that <em>explains itself.</em></h1>
        <p class="lo-lede">TriPlan builds your week from what your data says, and tells you why every session is where it is. When a night goes badly or the week falls apart, it redrafts and shows you what changed.</p>
        <LandingToggle v-model="strained" />
        <div class="lo-cta">
          <NuxtLink to="/register" class="lo-btn">Request access</NuxtLink>
          <span>Free during the beta · Garmin or intervals.icu</span>
        </div>
      </div>
      <LandingExhalePhone :strained="strained" />
    </section>

    <section class="lo-sec">
      <h2 class="lo-h2">Life moves. <em>Your week moves with it.</em></h2>
      <p class="lo-body">Tell it what’s coming, or let your watch tell it. It redrafts with the rules a good coach uses: no hard days back to back, the key sessions kept, volume trimmed when stress rises.</p>
      <div class="evs" role="group" aria-label="What happened this week">
        <button v-for="e in DEMO_EVENTS" :key="e.key" :class="{ on: event === e.key }" :aria-pressed="event === e.key" @click="event = e.key">{{ e.label }}</button>
      </div>
      <p class="trigger">{{ trigger }}</p>
      <div class="wk">
        <LandingAppWeek :event="event" :ghosts="!accepted" />
        <LandingAppChat :event="event" :accepted="accepted" @accept="accepted = true" />
      </div>
    </section>

    <section class="lo-sec">
      <div class="split">
        <div>
          <h2 class="lo-h2">Every Sunday, <em>next week and the reasons.</em></h2>
          <p class="lo-body">Last week reviewed against the plan, next week drafted from it, and a line on why for every change. Nothing moves until you accept.</p>
        </div>
        <LandingReveal v-slot="{ shown }"><LandingAppSunday :play="shown" /></LandingReveal>
      </div>
    </section>

    <LandingEnd title="A plan that" em="explains itself." />
  </div>
</template>

<style scoped>
.evs {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 34px;
}
.evs button {
  padding: 10px 18px;
  border-radius: 99px;
  border: 1px solid var(--ap-line);
  font-size: 14px;
  color: var(--ap-ink2);
  transition: all 0.3s;
}
.evs button.on {
  border-color: var(--hi);
  color: var(--ap-ink);
  background: color-mix(in srgb, var(--hi) 12%, transparent);
}
.trigger {
  margin: 16px 0 24px;
  font-size: 18px;
  color: var(--ap-ink2);
}
.wk {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 320px;
  gap: 22px;
  align-items: center;
}
.wk :deep(.ap-wk-s.changed) {
  box-shadow:
    0 0 0 1.5px var(--hi),
    0 0 22px -2px var(--hi);
}
.split {
  display: grid;
  grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr);
  gap: 48px;
  align-items: center;
}
@media (max-width: 960px) {
  .wk,
  .split {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>

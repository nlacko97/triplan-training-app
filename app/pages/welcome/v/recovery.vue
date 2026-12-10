<script setup lang="ts">
/**
 * Round 8 · Recovery. Light. The headline sits over a centred phone with the
 * morning's readings explained in plain words on either side; the toggle
 * changes the phone and the explanations together.
 * Components: Ring, Hrv, Sleep.
 */
import '~/assets/css/landing-options.css'
import { APP_LIGHT } from '~/utils/landing-app'

definePageMeta({ layout: false })
const display = useLandingOption('Know when to push. Know when to rest.', 'geist')
const strained = ref(false)

const NOTES = {
  rested: [
    { k: 'HRV 64 ms', d: 'Inside your own normal. Your body has absorbed yesterday.' },
    { k: 'Sleep 7h52', d: 'A little more than you usually need.' },
    { k: 'Body Battery 88', d: 'Charged. Nothing in the way of a hard session.' },
    { k: 'Form +4', d: 'Neither tired nor flat. Go as planned.' },
  ],
  strained: [
    { k: 'HRV 52 ms', d: '14% under your normal: your body is still busy recovering.' },
    { k: 'Sleep 5h41', d: 'Two hours short of what you need.' },
    { k: 'Body Battery 41', d: 'Drained before the day has started.' },
    { k: 'Form −18', d: 'Fatigue well above fitness. Today becomes an easy swim.' },
  ],
}
const notes = computed(() => (strained.value ? NOTES.strained : NOTES.rested))
</script>

<template>
  <div class="lo" :style="[APP_LIGHT, { '--display': display, '--hi': strained ? '#b4541c' : '#0f7a5c', '--ap-bg': '#f5f3ee', '--ap-card': '#ffffff', '--lo-bg': '#f5f3ee' }]">
    <LandingUnderstandBar />
    <section class="hero">
      <h1 class="lo-h1">Know when to push. <em>Know when to rest.</em></h1>
      <p class="lo-lede">Every morning TriPlan reads your HRV, sleep and form against your own normal, tells you what they mean, and shapes today around them. Always with your OK.</p>
      <div class="lo-cta center">
        <NuxtLink to="/register" class="lo-btn">Request access</NuxtLink>
        <span>Free during the beta · Garmin or intervals.icu</span>
      </div>
      <LandingToggle v-model="strained" class="tg" />
      <div class="stage">
        <ul class="notes left">
          <li v-for="n in notes.slice(0, 2)" :key="n.k"><b>{{ n.k }}</b><p>{{ n.d }}</p></li>
        </ul>
        <LandingExhalePhone :strained="strained" :tilt="false" :halo="false" :width="350" />
        <ul class="notes right">
          <li v-for="n in notes.slice(2)" :key="n.k"><b>{{ n.k }}</b><p>{{ n.d }}</p></li>
        </ul>
      </div>
    </section>

    <section class="lo-sec">
      <h2 class="lo-h2">Measured against you, <em>not an average.</em></h2>
      <p class="lo-body">A “low” HRV for one athlete is a normal one for another. TriPlan builds your own 60-day baseline and only calls it when you leave it, for a few mornings, not one bad night.</p>
      <LandingReveal v-slot="{ shown }" class="rec">
        <div class="lo-card ring"><LandingAppRing :strained="shown && strained" :size="200" /></div>
        <div class="charts">
          <LandingAppHrv :show="shown" :height="140" />
          <LandingAppSleep :show="shown" />
        </div>
      </LandingReveal>
    </section>

    <LandingEnd title="Push on the good days." em="Rest on the others." />
  </div>
</template>

<style scoped>
.lo {
  background: linear-gradient(180deg, #e6f2ec, #f5f3ee 900px) no-repeat;
  background-color: #f5f3ee;
}
.hero {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 140px clamp(16px, 5vw, 48px) 0;
  text-align: center;
}
.hero .lo-lede {
  margin-left: auto;
  margin-right: auto;
}
.center {
  justify-content: center;
  margin-top: 0;
}
.tg {
  margin: 56px 0 30px;
}
.stage {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  gap: 40px;
  align-items: center;
  width: 100%;
  max-width: 1180px;
}
.notes {
  display: grid;
  gap: 40px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.notes.left {
  text-align: right;
}
.notes.right {
  text-align: left;
}
.notes b {
  font-family: var(--display);
  font-weight: 600;
  font-size: 26px;
  letter-spacing: -0.02em;
  color: var(--hi);
  transition: color 1s;
}
.notes p {
  max-width: 300px;
  margin: 6px 0 0;
  font-size: 16px;
  line-height: 1.5;
  color: var(--ap-ink2);
}
.notes.left p {
  margin-left: auto;
}
.rec {
  display: grid;
  grid-template-columns: 300px minmax(0, 1fr);
  gap: 20px;
  margin-top: 44px;
}
.ring {
  display: grid;
  place-items: center;
}
.charts {
  display: grid;
  gap: 20px;
  min-width: 0;
}
@media (max-width: 960px) {
  .stage {
    grid-template-columns: minmax(0, 1fr);
    gap: 24px;
  }
  .notes,
  .notes.left,
  .notes.right {
    text-align: left;
    gap: 18px;
  }
  .notes.left {
    order: 2;
  }
  .notes.right {
    order: 3;
  }
  .notes.left p {
    margin-left: 0;
  }
  .rec {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>

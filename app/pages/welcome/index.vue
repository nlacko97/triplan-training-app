<script setup lang="ts">
/**
 * Temporary picker for the landing-page designs. Once a direction is chosen,
 * it becomes the signed-out home and this page goes away.
 */
definePageMeta({ layout: 'auth' })
useHead({ title: 'TriPlan · Landing designs' })

const designs = [
  { to: '/welcome/dayline', name: 'Dayline', tag: 'Day to night · generalist', note: 'One Tuesday told by scrolling. The phone stays put while the sky runs dawn to night: morning Home, a rough-night chat, send to watch, the watch running it, the debrief, then sleep.' },
  { to: '/welcome/gravity', name: 'Gravity', tag: 'Dark · tri', note: 'The week has physics. Sessions settle into day basins, blocked days rise into hills, and a hard session dropped next to another bounces back with the app’s own rule message.' },
  { to: '/welcome/crown', name: 'Crown', tag: 'Black · watch-first', note: 'A big watch runs today’s workout; its bezel is your week by sport. Send a session across, watch the arcs recolour when life happens, then debrief and sleep.' },
  { to: '/welcome/thread', name: 'Thread', tag: 'Light · generalist', note: 'One ink line draws itself down the page as you scroll and becomes each section’s data: overnight HRV, a ride’s heart rate, a season of fitness, next week’s load.' },
  { to: '/welcome/fettle', name: 'Fettle', tag: 'Light editorial · generalist', note: 'A coach that remembers. Notebook cards fan out; one sentence becomes a note and the note changes next week’s session. Debrief and records follow.' },
  { to: '/welcome/strata', name: 'Strata', tag: 'Sand · tri', note: 'Your history as rock: one 3D layer per week, thickness by hours, banded by sport. Hover a layer to read it; scroll and this week lifts off the stack.' },
]
const previous = [
  { to: '/welcome/exhale', name: 'Exhale' },
  { to: '/welcome/orbit', name: 'Orbit' },
  { to: '/welcome/afterglow', name: 'Afterglow' },
  { to: '/welcome/ebb', name: 'Ebb' },
  { to: '/welcome/cadence', name: 'Cadence' },
]
const earlier = [
  { to: '/welcome/second-wind', name: 'Second Wind' },
  { to: '/welcome/taper', name: 'Taper' },
  { to: '/welcome/draft', name: 'Draft' },
  { to: '/welcome/sundays', name: 'Sundays' },
  { to: '/welcome/legwork', name: 'Legwork' },
]
</script>

<template>
  <div class="space-y-3">
    <p class="text-center text-sm text-mute mb-4">Round 4: six new directions, each with a different idea, built from the app’s real screens.</p>
    <NuxtLink
      v-for="d in designs"
      :key="d.to"
      :to="d.to"
      class="block rounded-card-tight border border-line bg-surface p-4 hover:border-ink transition-colors"
    >
      <div class="flex items-baseline justify-between gap-3">
        <span class="font-display font-bold text-lg">{{ d.name }}</span>
        <span class="font-mono text-[10px] uppercase tracking-mono text-mute">{{ d.tag }}</span>
      </div>
      <p class="text-sm text-mute mt-1">{{ d.note }}</p>
    </NuxtLink>
    <p class="pt-4 text-center text-xs text-mute">
      Round 3:
      <template v-for="(e, i) in previous" :key="e.to"><NuxtLink :to="e.to" class="underline underline-offset-2 hover:text-ink">{{ e.name }}</NuxtLink><span v-if="i < previous.length - 1"> · </span></template>
    </p>
    <p class="text-center text-xs text-mute">
      Earlier rounds:
      <template v-for="(e, i) in earlier" :key="e.to"><NuxtLink :to="e.to" class="underline underline-offset-2 hover:text-ink">{{ e.name }}</NuxtLink><span v-if="i < earlier.length - 1"> · </span></template>
    </p>
  </div>
</template>

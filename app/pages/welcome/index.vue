<script setup lang="ts">
/**
 * Temporary picker for the landing-page designs. Once a direction is chosen,
 * it becomes the signed-out home and this page goes away.
 */
definePageMeta({ layout: 'auth' })
useHead({ title: 'TriPlan · Landing designs' })

const designs = [
  { to: '/welcome/sandbox', name: 'Sandbox', tag: 'Mixing desk · generalist', note: 'No story: a control desk. Move faders for sleep, HRV and what life throws at the week; readiness, today, the week diff, the coach and the watch respond live. Then a race what-if and a session replay.' },
  { to: '/welcome/zoom', name: 'Zoom', tag: 'Black · powers of ten', note: 'One frame that zooms out as you scroll: one second on the watch, one rep, one session, one day, one week, one month, one season, one year. Each scale is a different screen.' },
  { to: '/welcome/versus', name: 'Versus', tag: 'Before / after wipes', note: 'Five frames you wipe across: a generic watch score, a scribbled PDF plan, averages, napkin race maths and a feed that shows your HR, against the same moment in TriPlan.' },
  { to: '/welcome/reel', name: 'Reel', tag: 'Stories · tap through', note: 'You don’t scroll it, you tap it: 13 stories in highlight circles, each a feature with a live screen. Hold to pause, arrows to skip, full list beside it on desktop.' },
  { to: '/welcome/circuit', name: 'Circuit', tag: 'PCB · how it works', note: 'The app as a circuit board: live screens are the nodes, data packets run the traces from watch to coach to plan and back to the watch. Hover a node to light its wiring.' },
]
const features = [
  { to: '/welcome/features-index', name: 'Features C · Index', tag: 'Searchable · light/dark', note: 'All 57 features in one list: search, filter by area and sport, or key features only. Each row says what you get, what it needs and where it lives; hover for a live preview.' },
  { to: '/welcome/features-goals', name: 'Features D · Goals', tag: 'Dark plum · by outcome', note: 'Starts from what you want (first tri, faster, busy life, stay healthy…). Each goal shows its toolkit in order, two live. Then every feature as one “everything included” checklist.' },
  { to: '/welcome/features', name: 'Features A · Catalogue', tag: 'Dark · sticky rail', note: 'Ten pillars with outcome, checklist and live components, a comparison and an FAQ.' },
  { to: '/welcome/tour', name: 'Features B · Tour', tag: 'App look · light/dark', note: 'A pinned phone while nine chapters scroll past, then a week with the app.' },
]
const previous = [
  { to: '/welcome/mosaic', name: 'Mosaic' },
  { to: '/welcome/relay', name: 'Relay' },
  { to: '/welcome/ask', name: 'Ask' },
  { to: '/welcome/countdown', name: 'Countdown' },
  { to: '/welcome/tandem', name: 'Tandem' },
  { to: '/welcome/dayline', name: 'Dayline' },
  { to: '/welcome/gravity', name: 'Gravity' },
  { to: '/welcome/crown', name: 'Crown' },
  { to: '/welcome/strata', name: 'Strata' },
  { to: '/welcome/exhale', name: 'Exhale' },
  { to: '/welcome/orbit', name: 'Orbit' },
  { to: '/welcome/afterglow', name: 'Afterglow' },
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
    <p class="text-center text-sm text-mute mb-4">Round 6: five landing pages that each use the app a different way, plus two more feature pages.</p>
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
    <p class="pt-4 text-center text-sm text-mute">Feature pages</p>
    <NuxtLink
      v-for="d in features"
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
      Rounds 3–5:
      <template v-for="(e, i) in previous" :key="e.to"><NuxtLink :to="e.to" class="underline underline-offset-2 hover:text-ink">{{ e.name }}</NuxtLink><span v-if="i < previous.length - 1"> · </span></template>
    </p>
    <p class="text-center text-xs text-mute">
      Earlier rounds:
      <template v-for="(e, i) in earlier" :key="e.to"><NuxtLink :to="e.to" class="underline underline-offset-2 hover:text-ink">{{ e.name }}</NuxtLink><span v-if="i < earlier.length - 1"> · </span></template>
    </p>
  </div>
</template>

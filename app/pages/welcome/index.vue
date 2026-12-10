<script setup lang="ts">
/**
 * Temporary picker for the landing-page designs. Once a direction is chosen,
 * it becomes the signed-out home and this page goes away.
 */
definePageMeta({ layout: 'auth' })
useHead({ title: 'TriPlan · Landing designs' })

const exhale8 = [
  { to: '/welcome/v/ledger', name: '1 · Ledger', tag: 'Sessions · aurora', note: '“Every session, read back to you.” Plan vs actual, telemetry, time in zone, how it felt, then the Sunday re-plan.' },
  { to: '/welcome/v/season', name: '2 · Season', tag: 'Long view · night blue', note: '“Watch your fitness take shape.” Phone on the left; fitness, fatigue and form in three words, records, the race card, the month.' },
  { to: '/welcome/v/recovery', name: '3 · Recovery', tag: 'Light · readings explained', note: '“Know when to push. Know when to rest.” The phone in the middle, each reading explained beside it; ring, HRV, sleep.' },
  { to: '/welcome/v/week', name: '4 · Week', tag: 'Plan · forest aurora', note: '“A plan that explains itself.” The week redrafting live, then the Sunday review with its reasons.' },
  { to: '/welcome/v/stride', name: '5 · Stride', tag: 'Runners · clay split', note: '“Understand how you run.” Split hero; run form at your usual pace, a ghost replay, run records.' },
  { to: '/welcome/v/raceday', name: '6 · Race day', tag: 'Course horizon · amber', note: '“Know your race before you race it.” The course profile under the hero, a race plan you drag, the season built backward.' },
  { to: '/welcome/v/workshop', name: '7 · Workshop', tag: 'Light paper · workouts', note: '“See a workout before you run it.” The workout builder typing, then each step against its target.' },
  { to: '/welcome/v/explained', name: '8 · Explained', tag: 'Light · Learn-led', note: '“Every number, explained.” The article behind each number on the phone, the library, one idea worked through.' },
  { to: '/welcome/v/year', name: '9 · Year', tag: 'Teal and gold · story', note: '“Your year, finally making sense.” A huge 2026 behind the phone; Season Wrapped, the calendar, records.' },
  { to: '/welcome/v/signal', name: '10 · Signal', tag: 'Minimal · ice blue', note: '“Less noise. More signal.” Centred phone, then the four answers and the numbers next to what they mean.' },
]
const understand = [
  { to: '/welcome/u/lens', name: '1 · Lens', tag: 'Tilting phone · teal', note: 'The first Exhale’s phone, now answering: question chips under the headline change what the phone shows.' },
  { to: '/welcome/u/dialogue', name: '2 · Dialogue', tag: 'Coach chat · amber', note: '“Ask your training. Get a straight answer.” The phone is the coach chat, with the chart inside the reply.' },
  { to: '/welcome/u/paper', name: '3 · Paper', tag: 'Light editorial · green', note: 'Big headline, straight phone, four index cards (question + verdict) that switch the screen.' },
  { to: '/welcome/u/split', name: '4 · Split', tag: 'Watch vs TriPlan · sky', note: '“Same data. Finally makes sense.” Two phones: the watch’s raw numbers beside TriPlan’s answer.' },
  { to: '/welcome/u/pinned', name: '5 · Pinned', tag: 'Scroll story · navy', note: '“Four questions your watch can’t answer.” The questions scroll past a pinned phone that answers each one.' },
  { to: '/welcome/u/proof', name: '6 · Proof', tag: 'One big number · coral', note: '“Proof you’re getting fitter.” A giant 24 s/km, the phone showing where it comes from, then the other answers.' },
  { to: '/welcome/u/morning', name: '7 · Morning', tag: 'Lock screen · dawn', note: '“Your training, explained every morning.” The morning brief and nudges stacking on a 6:40 lock screen.' },
  { to: '/welcome/u/cloud', name: '8 · Cloud', tag: 'Chart-first · mint', note: '“Every dot is a run. The line is you getting fitter.” The chart is the hero; the app’s Home leans in.' },
  { to: '/welcome/u/grid', name: '9 · Grid', tag: 'Bento · slate', note: '“Everything your watch knows. Finally explained.” Phone in the middle, the four answers as tiles around it.' },
  { to: '/welcome/u/still', name: '10 · Still', tag: 'Light minimal · mint', note: '“Understand your training.” Centred, one button, a big straight-on phone with the answer.' },
]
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
    <p class="text-center text-sm text-mute mb-4">Round 8: ten different pages, each with the original Exhale phone and a different set of app screens.</p>
    <NuxtLink
      v-for="d in exhale8"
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
    <p class="pt-4 text-center text-sm text-mute">Round 7: ten takes on “understand your training”, built on the Exhale direction.</p>
    <NuxtLink
      v-for="d in understand"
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
    <p class="pt-4 text-center text-sm text-mute">Round 6: five landing pages that each use the app a different way, plus two more feature pages.</p>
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

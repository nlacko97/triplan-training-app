<script setup lang="ts">
/**
 * Temporary picker for the three landing-page concepts. Once a direction is
 * chosen, it becomes the signed-out home and this page goes away.
 */
definePageMeta({ layout: 'auth' })
useHead({ title: 'TriPlan · Landing concepts' })

const concepts = [
  { to: '/welcome/race-clock', name: 'Race Clock', note: 'Night broadcast. A live race clock, then swim → T1 → bike → T2 → run on one pinned, moving stage.' },
  { to: '/welcome/margin-notes', name: 'Margin Notes', note: 'Editorial notebook. A heart-rate trace draws itself and the coach’s red pen annotates it.' },
  { to: '/welcome/kinetic', name: 'Kinetic', note: 'Moving poster. Variable-width SWIM / BIKE / RUN at real cadences, a week that rearranges itself.' },
]
</script>

<template>
  <div class="space-y-3">
    <p class="text-center text-sm text-mute mb-4">Three landing directions. Open each, then pick one.</p>
    <NuxtLink
      v-for="c in concepts"
      :key="c.to"
      :to="c.to"
      class="block rounded-card-tight border border-line bg-surface p-4 hover:border-ink transition-colors"
    >
      <div class="font-display font-bold text-lg">{{ c.name }}</div>
      <p class="text-sm text-mute mt-1">{{ c.note }}</p>
    </NuxtLink>
  </div>
</template>

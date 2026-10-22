<script setup lang="ts">
import type { ApiPlanRace } from '~~/shared/schemas/plan'

const props = defineProps<{ races: ApiPlanRace[] }>()

const today = computed(() => localTodayIso())

const next = computed(() => {
  return (
    props.races
      .filter((r) => r.raceDate >= today.value)
      .sort((a, b) => a.raceDate.localeCompare(b.raceDate))[0] ?? null
  )
})

const daysOut = computed(() => {
  if (!next.value) return null
  const a = new Date(`${today.value}T00:00:00Z`).getTime()
  const b = new Date(`${next.value.raceDate}T00:00:00Z`).getTime()
  return Math.max(0, Math.round((b - a) / 86_400_000))
})

const weeksOut = computed(() =>
  daysOut.value !== null ? Math.round((daysOut.value / 7) * 10) / 10 : null,
)

const formattedDate = computed(() => {
  if (!next.value) return ''
  return new Date(`${next.value.raceDate}T00:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'short',
    day: 'numeric',
    month: 'long',
  })
})

const priorityTone = computed(() => {
  if (!next.value) return ''
  if (next.value.priority === 'A') return 'bg-accent text-bg'
  if (next.value.priority === 'B') return 'bg-bg/15 text-bg'
  return 'bg-bg/10 text-bg/70'
})

const isToday = computed(() => daysOut.value === 0)
</script>

<template>
  <div
    v-if="next"
    class="bg-ink text-bg rounded-card-tight p-5 relative overflow-hidden h-full flex flex-col"
  >
    <div
      class="absolute -right-16 -bottom-16 w-56 h-56 rounded-full opacity-15 pointer-events-none"
      style="background: radial-gradient(circle, var(--accent) 0%, transparent 70%)"
    />

    <!-- Header row -->
    <div class="flex items-center justify-between gap-2 mb-4 relative">
      <span class="text-[11px] font-mono uppercase tracking-mono text-bg/60">Next race</span>
      <span
        class="text-[11px] font-mono uppercase tracking-mono px-2 py-0.5 rounded-full"
        :class="priorityTone"
      >
        Priority {{ next.priority }}
      </span>
    </div>

    <!-- Big countdown number, label sits beside it on the same baseline -->
    <div class="relative mb-4">
      <div class="flex items-end gap-3">
        <span
          class="font-display font-extrabold leading-[0.85] tracking-tight text-accent"
          :class="isToday ? 'text-[44px]' : 'text-[64px] md:text-[72px]'"
        >
          {{ isToday ? 'TODAY' : daysOut }}
        </span>
        <span
          v-if="!isToday"
          class="text-[11px] font-mono uppercase tracking-mono text-bg/60 pb-2 leading-tight whitespace-nowrap"
        >
          days<br />to go
        </span>
      </div>
      <div
        v-if="!isToday && weeksOut !== null"
        class="text-[11px] font-mono uppercase tracking-mono text-bg/50 mt-1"
      >
        ≈ {{ weeksOut }} weeks
      </div>
    </div>

    <!-- Race meta pinned to the bottom so the card height stays tidy -->
    <div class="relative mt-auto">
      <h3 class="font-display font-extrabold text-[18px] leading-tight tracking-tight mb-1">
        {{ next.name }}
      </h3>
      <p class="text-[11px] font-mono uppercase tracking-mono text-bg/60 leading-relaxed">
        <span class="capitalize">{{ next.distance }}</span>
        <span class="mx-1 text-bg/30">·</span>
        {{ formattedDate }}
      </p>
    </div>
  </div>

  <div
    v-else-if="races.length > 0"
    class="bg-bg border border-line rounded-card-tight p-5 h-full flex flex-col"
  >
    <UiMonoLabel class="mb-2">Season recap</UiMonoLabel>
    <p class="text-[13px] text-mute leading-relaxed">
      All planned races are behind you. Time to pick the next goal.
    </p>
  </div>
</template>

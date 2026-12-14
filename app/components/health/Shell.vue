<script setup lang="ts">
/**
 * Frame shared by the Health pages (Recovery, Trends, Daily log): chrome
 * label, title, the three-page switcher, the error banner and the two
 * "no data yet" states. Page content goes in the default slot.
 */
const props = defineProps<{
  eyebrow: string
  /** Headline, one entry per line. */
  title: string[]
  loading?: boolean
  problems?: string[]
  /** 'loading' = first load still running; 'error' = wellness failed to load; 'connect' = nothing connected yet. null = show the slot. */
  gate?: 'loading' | 'error' | 'connect' | null
}>()
const emit = defineEmits<{ retry: [] }>()

const route = useRoute()
const TABS = [
  { to: '/health', label: 'Recovery' },
  { to: '/health/trends', label: 'Trends' },
  { to: '/health/log', label: 'Daily log' },
]
const isTab = (to: string) => route.path.replace(/\/$/, '') === to
const hasProblems = computed(() => (props.problems?.length ?? 0) > 0)
</script>

<template>
  <div class="pt-3 pb-2 text-[11px] font-mono uppercase tracking-mono flex items-center justify-between text-mute-2">
    <span>TriPlan / Health</span>
    <span v-if="loading" class="flex items-center gap-1.5">
      <span class="w-1.5 h-1.5 rounded-full pulse bg-accent" />
      Loading
    </span>
  </div>

  <header class="pt-3 pb-5">
    <UiMonoLabel class="mb-1.5">{{ eyebrow }}</UiMonoLabel>
    <div class="flex items-end justify-between gap-4 flex-wrap">
      <h1 class="font-display font-extrabold text-[32px] md:text-[44px] leading-[0.92] tracking-tight">
        <template v-for="(line, i) in title" :key="line"><br v-if="i" />{{ line }}</template>
      </h1>
      <nav class="flex gap-1.5" aria-label="Health pages">
        <NuxtLink
          v-for="t in TABS"
          :key="t.to"
          :to="t.to"
          :aria-current="isTab(t.to) ? 'page' : undefined"
          class="px-3 py-1.5 rounded-full border text-[11px] font-mono uppercase tracking-mono transition"
          :class="isTab(t.to) ? 'bg-ink text-bg border-ink' : 'border-line text-mute hover:text-ink hover:border-ink'"
        >
          {{ t.label }}
        </NuxtLink>
      </nav>
    </div>
  </header>

  <div v-if="hasProblems" class="card-tight px-4 py-3 mb-3 text-[12.5px] font-mono text-warn flex items-start justify-between gap-3" role="alert">
    <ul class="space-y-0.5">
      <li v-for="p in problems" :key="p">{{ p }}</li>
    </ul>
    <button type="button" class="shrink-0 underline hover:text-ink" :disabled="loading" @click="emit('retry')">Retry</button>
  </div>

  <div v-if="gate === 'loading'" class="space-y-4" role="status" aria-label="Loading">
    <UiSkeleton :tight="false" class="h-[260px]" />
    <UiSkeleton class="h-[120px]" />
    <UiSkeleton class="h-[180px]" />
  </div>

  <UiCard v-else-if="gate === 'error'" class="mb-4" padding="p-6">
    <UiChipLabel tone="warn" dot class="mb-3">Couldn't load wellness</UiChipLabel>
    <p class="text-[13px] text-mute leading-relaxed">
      Readiness, HRV and recovery need your wellness history. Try again in a moment.
    </p>
  </UiCard>

  <UiCard v-else-if="gate === 'connect'" class="mb-4 card-raised" padding="p-6">
    <UiChipLabel tone="accent" dot class="mb-3">Connect intervals.icu</UiChipLabel>
    <div class="font-display font-extrabold text-[26px] leading-tight tracking-tight mb-3">Bring your wellness data in.</div>
    <p class="text-[13px] text-mute leading-relaxed mb-5 max-w-md">
      HRV, resting heart rate, sleep. Once you sync intervals.icu, these pages become your morning coach.
    </p>
    <NuxtLink to="/settings/integrations" class="inline-block px-5 py-3 rounded-card-tight bg-ink text-bg text-sm font-medium">Connect now →</NuxtLink>
  </UiCard>

  <slot v-else />
</template>

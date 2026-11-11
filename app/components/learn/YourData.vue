<script setup lang="ts">
/**
 * The "In your data" section of an article. Owner-only:
 *   - signed out: the section's text plus a sign-in prompt, no data request;
 *   - signed in: the athlete's own numbers (client-side fetch from
 *     /api/learn/data/:widget, which only ever reads the caller's rows);
 *   - signed in without data: the whole section disappears.
 */
import type { ApiLearnSection } from '~~/shared/learn/schema'
import LearnDataFitness from './data/Fitness.vue'
import LearnDataWellness from './data/Wellness.vue'
import LearnDataLongSessions from './data/LongSessions.vue'
import LearnDataThresholds from './data/Thresholds.vue'
import LearnDataSessions from './data/Sessions.vue'
import LearnDataReadiness from './data/Readiness.vue'
import LearnDataRecords from './data/Records.vue'

const props = defineProps<{ section: ApiLearnSection }>()
const user = useCurrentUser()
const route = useRoute()

const WIDGETS = {
  'your-fitness': LearnDataFitness,
  'your-hrv': LearnDataWellness,
  'your-wellness': LearnDataWellness,
  'your-readiness': LearnDataReadiness,
  'your-thresholds': LearnDataThresholds,
  'your-sessions': LearnDataSessions,
  'your-long-sessions': LearnDataLongSessions,
  'your-records': LearnDataRecords,
} as const
type State = 'loading' | 'ready' | 'empty' | 'error'
const state = ref<State>('loading')
const hidden = computed(() => !!user.value && (state.value === 'empty' || state.value === 'error'))
const widgets = computed(() =>
  props.section.segments.flatMap((s) => (s.type === 'component' && s.name in WIDGETS ? [{ is: WIDGETS[s.name as keyof typeof WIDGETS], props: s.props }] : [])),
)
</script>

<template>
  <section v-show="!hidden" :aria-labelledby="`h-${section.id}`" class="mt-9 rounded-card border border-line bg-card p-5 md:p-6">
    <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <h2 :id="`h-${section.id}`" class="learn-h2 !mb-0">{{ section.title }}</h2>
      <span v-if="user" class="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-mono text-mute">
        <svg viewBox="0 0 24 24" class="h-3 w-3" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
        Only you see this
      </span>
    </div>
    <template v-for="(seg, i) in section.segments" :key="i">
      <!-- eslint-disable-next-line vue/no-v-html -- server-rendered by shared/learn/render.ts (escape-first) -->
      <div v-if="seg.type === 'html'" class="learn-prose mt-3" v-html="seg.html" />
    </template>

    <div v-if="!user" class="mt-4 flex flex-wrap items-center gap-3 rounded-card-tight border border-dashed border-line px-4 py-3.5">
      <p class="min-w-0 flex-1 text-[13.5px] leading-snug text-ink-2">With an account, this is where your own numbers appear, drawn from your training.</p>
      <NuxtLink :to="{ path: '/login', query: { next: route.fullPath } }" class="rounded-full bg-ink px-4 py-2 text-[11px] font-mono uppercase tracking-mono text-bg focus-coral">Sign in</NuxtLink>
    </div>
    <ClientOnly v-else>
      <div class="mt-4">
        <template v-for="(w, i) in widgets" :key="i">
          <component :is="w.is" v-bind="w.props" @state="(s: State) => (state = s)" />
        </template>
      </div>
      <template #fallback>
        <div class="mt-4 h-40 animate-pulse rounded-card-tight bg-line/60" aria-hidden="true" />
      </template>
    </ClientOnly>
  </section>
</template>

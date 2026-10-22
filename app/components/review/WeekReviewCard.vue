<script setup lang="ts">
/**
 * "Week in review" — planned vs actual by sport, intensity strip, findings and
 * a hand-off to the coach. Data comes from GET /api/plan/review/[week].
 */
import type { WeeklyReviewDto } from '~~/server/services/review/types'
import { sportColor, sportLabel } from '~/utils/sport'

const props = defineProps<{ review: WeeklyReviewDto }>()

const m = computed(() => props.review.metrics)

const maxMin = computed(() =>
  Math.max(1, ...m.value.bySport.flatMap((s) => [s.plannedMin, s.actualMin])),
)
const fmt = (min: number) => {
  const h = Math.floor(Math.round(min) / 60)
  const r = Math.round(min) % 60
  return h ? `${h}h${String(r).padStart(2, '0')}` : `${r}m`
}

const coachHref = computed(() => `/coach?prompt=${encodeURIComponent(props.review.coachPrompt)}`)

const SEVERITY_DOT: Record<string, string> = {
  positive: 'bg-positive',
  info: 'bg-accent',
  warn: 'bg-warn',
}

const compliance = computed(() => [
  { label: 'Key', b: m.value.compliance.key },
  { label: 'Easy', b: m.value.compliance.easy },
])
const dateRange = computed(() => {
  const f = (iso: string) =>
    new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
  return `${f(m.value.weekStartDate)} – ${f(m.value.weekEndDate)}`
})
</script>

<template>
  <UiCard tight class="mb-5">
    <div class="flex items-start justify-between gap-3 flex-wrap mb-4">
      <div>
        <UiMonoLabel class="mb-1">Week in review</UiMonoLabel>
        <div class="font-display font-extrabold text-[20px] leading-tight tracking-tight">
          Week {{ m.weekNumber }}
          <span class="text-mute font-semibold text-[14px]">· {{ dateRange }} · {{ m.phase }}</span>
        </div>
      </div>
      <div class="flex items-center gap-4 text-[11px] font-mono text-mute tabular-nums">
        <span v-for="c in compliance" :key="c.label">
          {{ c.label }} <span class="text-ink">{{ c.b.pct ?? '–' }}%</span>
          <span class="text-mute-2">({{ c.b.completed + c.b.partial }}/{{ c.b.planned - c.b.pending }})</span>
        </span>
        <span>
          Volume <span class="text-ink">{{ m.volume.compliancePct ?? '–' }}%</span>
        </span>
      </div>
    </div>

    <div class="grid grid-cols-1 md:grid-cols-[1.1fr_1fr] gap-6">
      <!-- Planned vs actual by sport -->
      <div>
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-2">Planned vs actual</div>
        <ul v-if="m.bySport.length" class="space-y-2.5">
          <li v-for="s in m.bySport" :key="s.sport">
            <div class="flex items-baseline justify-between text-[11.5px] mb-1">
              <span class="font-semibold">{{ sportLabel(s.sport) }}</span>
              <span class="font-mono text-mute tabular-nums">
                <span class="text-ink">{{ fmt(s.actualMin) }}</span> / {{ fmt(s.plannedMin) }}
              </span>
            </div>
            <div class="relative h-2 rounded-full bg-line">
              <div
                class="absolute inset-y-0 left-0 rounded-full opacity-30"
                :style="{ width: `${(s.plannedMin / maxMin) * 100}%`, background: sportColor(s.sport) }"
              />
              <div
                class="absolute inset-y-0 left-0 rounded-full"
                :style="{ width: `${(s.actualMin / maxMin) * 100}%`, background: sportColor(s.sport) }"
              />
            </div>
          </li>
        </ul>
        <p v-else class="text-[12px] text-mute">No sessions to compare.</p>

        <div class="mt-5 space-y-3">
          <ReviewIntensityStrip label="Actual intensity" :share="m.intensity.actual" :model="m.intensity.actualModel" />
          <ReviewIntensityStrip label="Planned intent" :share="m.intensity.planned" :model="m.intensity.plannedModel" />
        </div>
      </div>

      <!-- Findings -->
      <div>
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-2">What stood out</div>
        <ul class="space-y-3">
          <li v-for="f in review.findings" :key="f.id" class="flex gap-2.5">
            <span class="mt-1.5 w-1.5 h-1.5 rounded-full shrink-0" :class="SEVERITY_DOT[f.severity] ?? 'bg-mute'" />
            <div class="min-w-0">
              <div class="text-[13px] font-semibold leading-snug">{{ f.title }}</div>
              <p class="text-[12px] text-ink-2 leading-relaxed">{{ f.detail }}</p>
              <p class="text-[12px] text-mute leading-relaxed italic">{{ f.recommendation }}</p>
            </div>
          </li>
        </ul>
        <NuxtLink
          :to="coachHref"
          class="inline-block mt-4 text-[11px] font-mono uppercase tracking-mono text-accent hover:underline"
        >
          Discuss with coach →
        </NuxtLink>
      </div>
    </div>
  </UiCard>
</template>

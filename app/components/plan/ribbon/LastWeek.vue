<script setup lang="ts">
/**
 * Last week, on its own row: the adherence score, the numbers that explain it
 * (time, key sessions, load, form), planned vs actual by sport, intensity split
 * and what stood out, with a hand-off to the coach.
 */
import type { WeeklyReviewDto } from '~~/server/services/review/types'
import { VERDICT } from '~/utils/plan-outcome'
import { sportColor, sportLabel } from '~/utils/sport'

const props = defineProps<{ review: WeeklyReviewDto }>()

const m = computed(() => props.review.metrics)
const overall = computed(() => m.value.compliance.overall)
const pct = computed(() => overall.value.pct)
const pctColor = computed(() => {
  const p = pct.value
  if (p == null) return 'var(--mute-2)'
  return p >= 85 ? 'var(--positive)' : p >= 65 ? 'var(--warn)' : 'var(--danger)'
})

// Progress ring (r=38 → circumference 238.76)
const RING = 2 * Math.PI * 38
const ringOffset = computed(() => RING * (1 - Math.min(100, pct.value ?? 0) / 100))

const segments = computed(() => {
  const o = overall.value
  const due = Math.max(1, o.completed + o.partial + o.missed)
  return [
    { key: 'hit', n: o.completed, color: VERDICT.hit.color, label: 'done' },
    { key: 'under', n: o.partial, color: VERDICT.under.color, label: 'cut short' },
    { key: 'missed', n: o.missed, color: VERDICT.missed.color, label: 'missed' },
  ]
    .filter((s) => s.n > 0)
    .map((s) => ({ ...s, pct: (s.n / due) * 100 }))
})

const fmt = (min: number) => {
  const h = Math.floor(Math.round(min) / 60)
  const r = Math.round(min) % 60
  return h ? `${h}h${String(r).padStart(2, '0')}` : `${r}m`
}
const dateRange = computed(() => {
  const f = (iso: string) =>
    new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
  return `${f(m.value.weekStartDate)} – ${f(m.value.weekEndDate)}`
})

const key = computed(() => m.value.compliance.key)
const fat = computed(() => m.value.fatigue)
const ctlDelta = computed(() =>
  fat.value.ctlStart != null && fat.value.ctlEnd != null ? Math.round((fat.value.ctlEnd - fat.value.ctlStart) * 10) / 10 : null,
)

type Stat = { label: string; value: string; sub: string }
const stats = computed<Stat[]>(() => {
  const v = m.value.volume
  const out: Stat[] = [
    { label: 'Time', value: fmt(v.actualMin), sub: `of ${fmt(v.plannedMin)} planned` },
    {
      label: 'Key sessions',
      value: key.value.planned ? `${key.value.completed + key.value.partial}/${key.value.planned - key.value.pending}` : '–',
      sub: key.value.pct != null ? `${Math.round(key.value.pct)}% hit` : 'none planned',
    },
    {
      label: 'Load',
      value: String(Math.round(v.actualLoad)),
      sub: v.plannedLoad ? `of ${Math.round(v.plannedLoad)} planned` : 'no load target',
    },
    {
      label: 'Fitness',
      value: ctlDelta.value == null ? '–' : `${ctlDelta.value > 0 ? '+' : ''}${ctlDelta.value}`,
      sub: fat.value.ctlEnd != null ? `CTL now ${Math.round(fat.value.ctlEnd)}` : 'CTL change',
    },
  ]
  return out
})

const maxMin = computed(() => Math.max(1, ...m.value.bySport.flatMap((s) => [s.plannedMin, s.actualMin])))

const SEVERITY_DOT: Record<string, string> = { positive: 'bg-positive', info: 'bg-accent', warn: 'bg-warn' }
const findings = computed(() => {
  const rank = { warn: 0, info: 1, positive: 2 } as Record<string, number>
  return [...props.review.findings].sort((a, b) => (rank[a.severity] ?? 3) - (rank[b.severity] ?? 3)).slice(0, 4)
})
const coachHref = computed(() => `/coach?prompt=${encodeURIComponent(props.review.coachPrompt)}`)
const showIntensity = computed(() => !!m.value.intensity.actual)
</script>

<template>
  <section class="card-raised p-4 md:p-6 mb-4 min-w-0" aria-labelledby="last-week-h">
    <header class="flex items-start justify-between gap-3 flex-wrap">
      <div>
        <h2 id="last-week-h" class="text-[11px] font-mono uppercase tracking-mono text-mute">Last week in review</h2>
        <p class="font-display font-extrabold text-[20px] leading-tight tracking-tight mt-1">
          Week {{ review.weekNumber }}
          <span class="text-mute font-semibold text-[14px]">· {{ dateRange }} · {{ m.phase }}</span>
        </p>
      </div>
      <NuxtLink
        :to="coachHref"
        class="shrink-0 rounded-full border border-line px-3.5 py-1.5 text-[12px] font-semibold hover:border-ink transition focus-coral"
      >
        Discuss with coach →
      </NuxtLink>
    </header>

    <!-- Score + the numbers behind it -->
    <div class="mt-5 grid grid-cols-1 sm:grid-cols-[auto_minmax(0,1fr)] gap-5 items-center">
      <div class="flex items-center gap-4">
        <div class="relative w-[92px] h-[92px] shrink-0">
          <svg viewBox="0 0 92 92" class="w-full h-full -rotate-90" aria-hidden="true">
            <circle cx="46" cy="46" r="38" fill="none" stroke="var(--line)" stroke-width="8" />
            <circle
              cx="46" cy="46" r="38" fill="none" stroke-width="8" stroke-linecap="round"
              :stroke="pctColor" :stroke-dasharray="RING" :stroke-dashoffset="ringOffset"
            />
          </svg>
          <div class="absolute inset-0 flex flex-col items-center justify-center">
            <span class="font-display text-[24px] font-extrabold leading-none tnum" :style="{ color: pctColor }">
              <template v-if="pct != null">{{ pct }}<span class="text-[12px]">%</span></template>
              <template v-else>—</template>
            </span>
            <span class="mt-0.5 text-[8.5px] font-mono uppercase tracking-normal text-mute">adherence</span>
          </div>
        </div>
        <div class="sm:hidden text-[12px] font-mono text-mute">
          <span v-for="(s, i) in segments" :key="s.key"><span v-if="i">, </span>{{ s.n }} {{ s.label }}</span>
        </div>
      </div>

      <div>
        <dl class="grid grid-cols-2 md:grid-cols-4 gap-2.5">
          <div v-for="s in stats" :key="s.label" class="card-tight px-3.5 py-3">
            <dt class="text-[10.5px] font-mono uppercase tracking-mono text-mute">{{ s.label }}</dt>
            <dd class="font-display font-extrabold text-[22px] leading-none mt-1.5 tnum">{{ s.value }}</dd>
            <dd class="text-[11px] text-mute mt-1 tnum">{{ s.sub }}</dd>
          </div>
        </dl>
        <div v-if="segments.length" class="mt-3 hidden sm:block">
          <div class="flex h-1.5 w-full gap-px overflow-hidden rounded-full bg-line" role="img" :aria-label="segments.map((s) => `${s.n} ${s.label}`).join(', ')">
            <div v-for="s in segments" :key="s.key" class="h-full" :style="{ width: `${s.pct}%`, background: s.color }" />
          </div>
          <div class="mt-1.5 text-[11px] font-mono text-mute">
            <span v-for="(s, i) in segments" :key="s.key"><span v-if="i">, </span>{{ s.n }} {{ s.label }}</span>
            <template v-if="m.extras.length"> · {{ m.extras.length }} unplanned</template>
          </div>
        </div>
      </div>
    </div>

    <div class="mt-6 pt-5 border-t border-line grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] gap-6">
      <!-- Planned vs actual, intensity -->
      <div class="min-w-0">
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-2.5">Planned vs actual</div>
        <ul v-if="m.bySport.length" class="space-y-2.5">
          <li v-for="s in m.bySport" :key="s.sport">
            <div class="flex items-baseline justify-between text-[12px] mb-1">
              <span class="font-semibold">{{ sportLabel(s.sport) }}</span>
              <span class="font-mono text-mute tnum"><span class="text-ink">{{ fmt(s.actualMin) }}</span> / {{ fmt(s.plannedMin) }}</span>
            </div>
            <div class="relative h-2 rounded-full bg-line">
              <div class="absolute inset-y-0 left-0 rounded-full opacity-30" :style="{ width: `${(s.plannedMin / maxMin) * 100}%`, background: sportColor(s.sport) }" />
              <div class="absolute inset-y-0 left-0 rounded-full" :style="{ width: `${(s.actualMin / maxMin) * 100}%`, background: sportColor(s.sport) }" />
            </div>
          </li>
        </ul>
        <p v-else class="text-[12px] text-mute">No sessions to compare.</p>

        <div v-if="showIntensity" class="mt-5 space-y-3">
          <ReviewIntensityStrip label="Actual intensity" :share="m.intensity.actual" :model="m.intensity.actualModel" />
          <ReviewIntensityStrip label="Planned intent" :share="m.intensity.planned" :model="m.intensity.plannedModel" />
        </div>
      </div>

      <!-- What stood out -->
      <div class="min-w-0">
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-2.5">What stood out</div>
        <ul v-if="findings.length" class="space-y-3.5">
          <li v-for="f in findings" :key="f.id" class="flex gap-2.5">
            <span class="mt-1.5 w-1.5 h-1.5 rounded-full shrink-0" :class="SEVERITY_DOT[f.severity] ?? 'bg-mute'" />
            <div class="min-w-0">
              <div class="text-[13.5px] font-semibold leading-snug">{{ f.title }}</div>
              <p class="text-[12.5px] text-ink-2 leading-relaxed mt-0.5">{{ f.detail }}</p>
              <p class="text-[12.5px] text-mute leading-relaxed italic mt-0.5">{{ f.recommendation }}</p>
            </div>
          </li>
        </ul>
        <p v-else class="text-[12.5px] text-mute">Nothing unusual. A clean week.</p>
      </div>
    </div>
  </section>
</template>

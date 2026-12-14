<script setup lang="ts">
/**
 * Consistency card for the Fitness page: how regularly you train, and how it
 * compares with the plan. Data from /api/stats/consistency (athlete-local
 * days, streaks over the past year, plan completion from the effective plan +
 * reconciliation matches, break labels from the notebook).
 *
 *   - streaks: current + longest (computed with UTC day arithmetic, so a
 *     daylight-saving change can't split a run; see shared/consistency.ts)
 *   - heatmap: week columns fill the card, each day shaded by its training load
 *   - plan done, your typical week (average load per weekday, stacked by sport),
 *     sessions per week by sport against the plan, longest break
 */
import type { ConsistencyResponse } from '~~/shared/schemas/consistency'
import { mondayOfIso, addIso, typicalWeekTakeaway, type SportKey } from '~~/shared/consistency'
import { SPORT_LABEL, sportColor } from '~/utils/sport'
import { fmtDay, TIP_CLASS, tipStyle } from '~/components/progress/format'

const props = withDefaults(defineProps<{ range?: number }>(), { range: 84 })
const api = useApi()
const { data, status } = useCachedAsyncData<ConsistencyResponse | null>(
  'stats-consistency',
  () => api<ConsistencyResponse>('/api/stats/consistency', { query: { days: props.range } }).catch(() => null),
  // lazy: never hold up navigation to the page this sits on.
  { watch: [() => props.range] },
)
const loading = computed(() => status.value === 'pending' || status.value === 'idle')

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/** Week columns, Monday-first, from the window start's Monday to this week. */
const grid = computed(() => {
  const d = data.value
  if (!d) return null
  const byDate = new Map(d.days.map((x) => [x.date, x]))
  const loads = d.days.map((x) => x.load).filter((v) => v > 0).sort((a, b) => a - b)
  // Shade against a high-ish day (90th percentile), so one monster day doesn't wash everything else out.
  const ref90 = loads.length ? loads[Math.min(loads.length - 1, Math.floor(loads.length * 0.9))]! : 1
  const start = mondayOfIso(d.from)
  const weeks: Array<{ monday: string; cells: Array<{ date: string; load: number; count: number; level: number; future: boolean; outside: boolean } | null> }> = []
  for (let m = start; m <= d.today; m = addIso(m, 7)) {
    const cells = Array.from({ length: 7 }, (_, i) => {
      const date = addIso(m, i)
      const v = byDate.get(date)
      const future = date > d.today
      const outside = date < d.from
      const level = !v || v.count === 0 ? 0 : Math.min(4, Math.max(1, Math.ceil((v.load / ref90) * 4)))
      return { date, load: v?.load ?? 0, count: v?.count ?? 0, level, future, outside }
    })
    weeks.push({ monday: m, cells })
  }
  return { weeks }
})

const SHADE = [null, 22, 42, 66, 90] as const
const cellStyle = (c: { level: number; future: boolean; outside: boolean }) => {
  if (c.future || c.outside) return { background: 'transparent', border: '1px dashed var(--line)', opacity: c.future ? '0.6' : '0.35' }
  const pct = SHADE[c.level]
  return { background: pct === null ? 'var(--line)' : `color-mix(in srgb, var(--ink) ${pct}%, var(--surface))` }
}

const perWeek = computed(() => {
  const d = data.value
  if (!d) return 0
  const weeks = Math.max(1, (new Date(`${d.to}T00:00:00Z`).getTime() - new Date(`${d.from}T00:00:00Z`).getTime()) / 86_400_000 / 7)
  return Math.round((d.activeDays / weeks) * 10) / 10
})

// Per-day tooltip, anchored to the hovered cell's column
const hover = ref<{ date: string; load: number; count: number; col: number } | null>(null)
const heatEl = ref<HTMLElement | null>(null)
const nCols = computed(() => grid.value?.weeks.length ?? 1)
const hoverPct = computed(() => (hover.value ? ((hover.value.col + 0.5) / nCols.value) * 100 : 50))
function dayLine(h: { date: string; load: number; count: number }) {
  if (h.count === 0) return 'Rest day'
  return `${h.count} session${h.count > 1 ? 's' : ''} · load ${h.load}`
}

/** Typical week: bar heights share one scale (the biggest weekday), stacked by sport. */
const typical = computed(() => {
  const days = data.value?.typicalWeek ?? []
  const max = Math.max(1, ...days.map((d) => d.avgLoad))
  return { days, max, takeaway: typicalWeekTakeaway(days) }
})
const hoverDay = ref<number | null>(null)
const fmtMin = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}` : `${m}m`)
const sportName = (k: SportKey) => (k === 'other' ? 'Other' : SPORT_LABEL[k])

/** Sessions per week by sport: bar = actual against the plan (or, without one, against the busiest sport). */
const sportRows = computed(() => {
  const rows = data.value?.perWeek ?? []
  const peak = Math.max(0.1, ...rows.map((r) => r.actual))
  return rows.map((r) => ({
    ...r,
    fill: r.planned != null && r.planned > 0 ? Math.min(100, (r.actual / r.planned) * 100) : (r.actual / peak) * 100,
  }))
})
const breakText = computed(() => {
  const b = data.value?.longestBreak
  if (!b || b.days < 2) return null
  const span = b.start === b.end ? fmtDay(b.start, false) : `${fmtDay(b.start, false)}–${fmtDay(b.end, false)}`
  return { head: `${b.days} days`, span, reason: b.reason, ongoing: b.ongoing }
})
const planPct = (p: { pct: number | null }) => (p.pct === null ? '—' : `${p.pct}%`)
</script>

<template>
  <UiCard padding="p-5 md:p-6" class="h-full">
    <UiMonoLabel class="mb-5">Consistency</UiMonoLabel>

    <UiSkeleton v-if="loading && !data" class="h-[260px]" />
    <p v-else-if="!data || !grid" class="text-[12.5px] text-mute">Consistency couldn't load right now.</p>

    <template v-else>
      <div class="grid grid-cols-3 gap-3 mb-5">
        <div>
          <div class="flex items-baseline gap-1">
            <span class="font-display font-extrabold text-[32px] leading-none tnum text-accent">{{ data.streak.current }}</span>
            <span class="text-[11px] font-mono text-mute-2">d</span>
          </div>
          <div class="text-[10.5px] font-mono uppercase tracking-mono text-mute mt-1.5">Current streak</div>
        </div>
        <div>
          <div class="flex items-baseline gap-1">
            <span class="font-display font-extrabold text-[32px] leading-none tnum">{{ data.streak.longest }}</span>
            <span class="text-[11px] font-mono text-mute-2">d</span>
          </div>
          <div class="text-[10.5px] font-mono uppercase tracking-mono text-mute mt-1.5">Longest · 1y</div>
        </div>
        <div>
          <div class="flex items-baseline gap-1">
            <span class="font-display font-extrabold text-[32px] leading-none tnum">{{ perWeek }}</span>
            <span class="text-[11px] font-mono text-mute-2">/ wk</span>
          </div>
          <div class="text-[10.5px] font-mono uppercase tracking-mono text-mute mt-1.5">{{ data.activeDays }} active days</div>
        </div>
      </div>

      <!-- Heatmap: week columns flex to the card width; each day shaded by its load -->
      <div ref="heatEl" class="relative">
        <div class="flex gap-1.5">
          <div class="flex flex-col gap-[3px] text-[9.5px] font-mono text-mute-2 leading-none" aria-hidden="true">
            <span v-for="(w, i) in WEEKDAYS" :key="w" class="flex items-center h-[15px] md:h-[20px]">{{ i % 2 === 0 ? w.slice(0, 1) : '' }}</span>
          </div>
          <div
            class="grid gap-[3px] flex-1 min-w-0"
            role="img"
            :aria-label="`Training heatmap, ${data.activeDays} active days, shaded by training load`"
            :style="{ gridTemplateColumns: `repeat(${nCols}, minmax(0, 1fr))` }"
            @pointerleave="hover = null"
          >
            <div v-for="(wk, ci) in grid.weeks" :key="wk.monday" class="grid grid-rows-7 gap-[3px]">
              <span
                v-for="c in wk.cells"
                :key="c!.date"
                class="block w-full rounded-[3px] h-[15px] md:h-[20px]"
                :style="cellStyle(c!)"
                @pointerenter="!c!.future && !c!.outside ? (hover = { date: c!.date, load: c!.load, count: c!.count, col: ci }) : (hover = null)"
                @pointerdown="!c!.future && !c!.outside ? (hover = { date: c!.date, load: c!.load, count: c!.count, col: ci }) : (hover = null)"
              />
            </div>
          </div>
        </div>
        <div class="flex justify-between mt-2 text-[10.5px] font-mono uppercase tracking-mono text-mute-2">
          <span>{{ nCols - 1 }} weeks ago</span>
          <span class="hidden sm:flex items-center gap-1.5">Less
            <span v-for="p in SHADE" :key="String(p)" class="inline-block w-2.5 h-2.5 rounded-[2px]" :style="{ background: p === null ? 'var(--line)' : `color-mix(in srgb, var(--ink) ${p}%, var(--surface))` }" />
            More
          </span>
          <span>This week</span>
        </div>

        <div v-if="hover" :class="TIP_CLASS" :style="tipStyle(hoverPct, '-4px')" style="width: min(168px, 100%); transform-origin: bottom" role="status">
          <div class="text-mute uppercase tracking-mono mb-0.5">{{ fmtDay(hover.date) }}</div>
          <div class="text-ink tnum">{{ dayLine(hover) }}</div>
        </div>
      </div>

      <!-- Plan done -->
      <div class="mt-5 pt-4 border-t border-line/70">
        <div class="text-[10.5px] font-mono uppercase tracking-mono text-mute mb-2">Plan done</div>
        <template v-if="data.plan">
          <div class="grid grid-cols-2 gap-3">
            <div>
              <div class="flex items-baseline gap-2">
                <span class="font-display font-bold text-[24px] leading-none tnum">{{ planPct(data.plan.window) }}</span>
                <span class="text-[11px] font-mono text-mute tnum">{{ data.plan.window.done }} of {{ data.plan.window.planned }}</span>
              </div>
              <div class="mt-1.5 h-1.5 rounded-full bg-line overflow-hidden"><div class="h-full bg-ink rounded-full" :style="{ width: `${data.plan.window.pct ?? 0}%` }" /></div>
              <div class="text-[10.5px] font-mono text-mute-2 mt-1">this window</div>
            </div>
            <div>
              <div class="flex items-baseline gap-2">
                <span class="font-display font-bold text-[24px] leading-none tnum">{{ planPct(data.plan.last4w) }}</span>
                <span class="text-[11px] font-mono text-mute tnum">{{ data.plan.last4w.done }} of {{ data.plan.last4w.planned }}</span>
              </div>
              <div class="mt-1.5 h-1.5 rounded-full bg-line overflow-hidden"><div class="h-full bg-ink rounded-full" :style="{ width: `${data.plan.last4w.pct ?? 0}%` }" /></div>
              <div class="text-[10.5px] font-mono text-mute-2 mt-1">last 4 weeks</div>
            </div>
          </div>
        </template>
        <p v-else class="text-[12px] text-mute"><span class="font-display font-bold text-[24px] leading-none text-mute-2 mr-2">—</span>No plan sessions in this window.</p>
      </div>

      <!-- Your typical week: average load per weekday, stacked by sport -->
      <div class="mt-5 relative">
        <div class="text-[10.5px] font-mono uppercase tracking-mono text-mute mb-2">Your typical week · avg load</div>
        <div class="grid grid-cols-7 gap-1.5 items-end h-[74px]" @pointerleave="hoverDay = null">
          <div
            v-for="d in typical.days"
            :key="d.weekday"
            class="h-full flex flex-col justify-end items-stretch cursor-default"
            :aria-label="`${WEEKDAYS[d.weekday]}: average load ${d.avgLoad}`"
            @pointerenter="hoverDay = d.weekday"
            @pointerdown="hoverDay = d.weekday"
          >
            <div class="text-[10px] font-mono text-mute tnum text-center leading-none mb-1">{{ d.avgLoad || '' }}</div>
            <div class="flex flex-col-reverse overflow-hidden rounded-[3px]" :style="{ height: `${Math.max(d.avgLoad > 0 ? 3 : 0, (d.avgLoad / typical.max) * 52)}px` }">
              <div v-for="s in d.bySport" :key="s.sport" class="w-full" :style="{ flex: `${s.avgLoad} 1 0`, background: sportColor(s.sport), boxShadow: '0 -1px 0 var(--surface)' }" />
            </div>
            <div v-if="d.avgLoad === 0" class="h-[2px] rounded bg-line" />
          </div>
        </div>
        <div class="grid grid-cols-7 gap-1.5 mt-1 text-[10px] font-mono uppercase text-mute-2 text-center">
          <span v-for="w in WEEKDAYS" :key="w">{{ w.slice(0, 1) }}</span>
        </div>
        <p v-if="typical.takeaway" class="mt-2 text-[12px] text-ink-2 leading-snug">{{ typical.takeaway }}</p>

        <div
          v-if="hoverDay !== null && typical.days[hoverDay]"
          :class="TIP_CLASS"
          :style="tipStyle(((hoverDay + 0.5) / 7) * 100, '14px')"
          style="width: min(176px, 100%)"
          role="status"
        >
          <div class="text-mute uppercase tracking-mono mb-0.5">{{ WEEKDAYS[hoverDay] }} · average</div>
          <div class="text-ink tnum">load {{ typical.days[hoverDay]!.avgLoad }} · {{ fmtMin(typical.days[hoverDay]!.avgMin) }}</div>
          <div v-if="typical.days[hoverDay]!.bySport.length" class="mt-1 space-y-0.5">
            <div v-for="s in typical.days[hoverDay]!.bySport" :key="s.sport" class="flex items-center justify-between gap-2">
              <span class="flex items-center gap-1.5 text-mute"><span class="w-2 h-2 rounded-[2px]" :style="{ background: sportColor(s.sport) }" />{{ sportName(s.sport) }}</span>
              <span class="text-ink tnum">{{ s.avgLoad }}</span>
            </div>
          </div>
          <div v-else class="text-mute-2">Usually a rest day</div>
        </div>
      </div>

      <!-- Per week, by sport: average sessions against the plan for the same weeks -->
      <div class="mt-5">
        <div class="flex items-baseline justify-between gap-2 mb-2">
          <div class="text-[10.5px] font-mono uppercase tracking-mono text-mute">Per week, by sport</div>
          <div class="text-[10.5px] font-mono text-mute-2">{{ data.perWeekSpan.hasPlan ? `vs plan · since plan start, ${data.perWeekSpan.weeks} wks` : `avg over ${data.perWeekSpan.weeks} wks` }}</div>
        </div>
        <ul class="space-y-2.5">
          <li v-for="r in sportRows" :key="r.sport" class="grid grid-cols-[3.25rem_1fr_auto] items-center gap-3">
            <span class="flex items-center gap-1.5 text-[12px] text-ink"><span class="w-2 h-2 rounded-full" :style="{ background: sportColor(r.sport) }" />{{ SPORT_LABEL[r.sport] }}</span>
            <div class="h-2 rounded-full bg-line overflow-hidden" role="img" :aria-label="`${SPORT_LABEL[r.sport]} ${r.actual} sessions a week${r.planned != null ? `, ${r.planned} planned` : ''}`">
              <div class="h-full rounded-full" :style="{ width: `${r.fill}%`, background: sportColor(r.sport) }" />
            </div>
            <span class="text-[11.5px] font-mono text-ink-2 tnum text-right min-w-[5.5rem]">{{ r.actual.toFixed(1) }}<template v-if="r.planned != null"> / {{ r.planned % 1 === 0 ? r.planned : r.planned.toFixed(1) }} planned</template><template v-else> / wk</template></span>
          </li>
        </ul>
      </div>

      <!-- Longest break -->
      <p class="mt-5 text-[12px] text-ink-2 leading-snug">
        <span class="text-[10.5px] font-mono uppercase tracking-mono text-mute mr-2">{{ breakText?.ongoing ? 'Current break' : 'Longest break' }}</span>
        <template v-if="breakText"><span class="font-semibold tnum">{{ breakText.head }}</span>, {{ breakText.span }}<template v-if="breakText.reason"> ({{ breakText.reason }})</template></template>
        <template v-else>no break longer than a day.</template>
      </p>
    </template>
  </UiCard>
</template>

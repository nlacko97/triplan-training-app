<script setup lang="ts">
/**
 * Durability — how output/efficiency fades with accumulated work.
 *   - Scatter: decoupling % vs session duration, coloured by sport, 5% band
 *   - kJ-fade card: best 5/20-min power fresh vs after 1k/2k/3k kJ
 *   - Long-session table with a within-session fade sparkline
 * Loads lazily: the first request may compute a few missing sessions from
 * intervals.icu streams, so it must not block the rest of the stats page.
 */
import { formatDuration } from '~/composables/useFormat'
import { sportColor, sportLabel } from '~/utils/sport'
import type { DurabilityPoint, DurabilityResponse } from '../../../server/services/durability/types'

const api = useApi()
// Cached across navigation: a return visit shows the last copy at once while it refreshes.
const range = usePageCache<'90d' | '180d' | '365d'>('durability:range', () => '180d')
const data = usePageCache<DurabilityResponse | null>('durability:data', () => null)
const loading = ref(false)
const error = ref<string | null>(null)

async function load() {
  loading.value = true
  error.value = null
  try {
    data.value = await api<DurabilityResponse>('/api/stats/durability', { query: { range: range.value } })
  } catch (e) {
    error.value = e instanceof Error && e.message ? e.message : 'Failed to load durability.'
  } finally {
    loading.value = false
  }
}
onMounted(load)
watch(range, load)

// Keep topping up while the server reports sessions still pending (few per request).
let retries = 0
watch(data, (d) => {
  if (d && d.backfill.pending > 0 && d.backfill.computedThisRequest > 0 && retries < 6 && !d.backfill.error) {
    retries++
    setTimeout(load, 400)
  }
})

const W = 640
const PAD_L = 34
const PAD_R = 12
const PAD_T = 12
const PLOT_H = 170
const PLOT_BOTTOM = PAD_T + PLOT_H
const TOTAL_H = PLOT_BOTTOM + 22

const scatter = computed(() => {
  const pts = (data.value?.points ?? []).filter((p) => p.decouplingPct !== null)
  if (pts.length === 0) return null
  const hrs = pts.map((p) => p.durationSec / 3600)
  const xLo = Math.floor(Math.min(...hrs, 1) * 2) / 2
  const xHi = Math.ceil(Math.max(...hrs, 3) * 2) / 2
  const vals = pts.map((p) => p.decouplingPct!)
  const yLo = Math.min(-2, Math.floor(Math.min(...vals) / 2) * 2)
  const yHi = Math.max(10, Math.ceil(Math.max(...vals) / 2) * 2)
  const x = (h: number) => PAD_L + ((h - xLo) / (xHi - xLo)) * (W - PAD_L - PAD_R)
  const y = (v: number) => PLOT_BOTTOM - ((v - yLo) / (yHi - yLo)) * PLOT_H
  const yTicks: number[] = []
  for (let v = Math.ceil(yLo / 5) * 5; v <= yHi; v += 5) yTicks.push(v)
  const xTicks: number[] = []
  for (let h = Math.ceil(xLo); h <= xHi; h += 1) xTicks.push(h)
  return {
    dots: pts.map((p) => ({ p, cx: x(p.durationSec / 3600), cy: y(p.decouplingPct!) })),
    band: { y: y(5), h: Math.max(0, y(Math.max(yLo, 0)) - y(5)) },
    yTicks: yTicks.map((v) => ({ v, y: y(v) })),
    xTicks: xTicks.map((h) => ({ h, x: x(h) })),
    zeroY: y(0),
  }
})

const hover = ref<DurabilityPoint | null>(null)

const longSessions = computed(() =>
  [...(data.value?.points ?? [])].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 14),
)

const kjRows = computed(() => data.value?.season.kjFade ?? null)
const kjLabel = (kj: number) => (kj === 0 ? 'Fresh' : `After ${kj} kJ`)
const decTone = (d: number | null) =>
  d === null ? 'text-mute' : d < 5 ? 'text-positive' : d < 10 ? 'text-warn' : 'text-danger'
const flagText = (p: DurabilityPoint) => {
  const f: string[] = []
  if (p.isRace || p.flags.includes('race')) f.push('race')
  if (p.isTrainer || p.flags.includes('trainer')) f.push('trainer')
  if (p.flags.includes('intervals')) f.push('intervals')
  if (p.source === 'payload') f.push('intervals.icu')
  if (p.source === 'pending') f.push('pending')
  return f.join(' · ')
}
const seasonCards = computed(() =>
  (['bike', 'run'] as const)
    .map((s) => data.value?.season[s])
    .filter((s): s is NonNullable<typeof s> => !!s && s.withMetrics > 0),
)
</script>

<template>
  <section data-testid="durability-section">
    <div class="flex items-end justify-between mb-3 gap-3 flex-wrap">
      <div class="flex items-center gap-2">
        <UiMonoLabel>Durability</UiMonoLabel>
        <span v-if="loading" class="w-1.5 h-1.5 rounded-full pulse bg-accent" />
      </div>
      <div class="card-tight inline-flex p-0.5">
        <button
          v-for="opt in ['90d', '180d', '365d'] as const"
          :key="opt"
          type="button"
          class="px-2.5 py-1 rounded-card-tight text-[11px] font-mono uppercase tracking-mono transition"
          :class="range === opt ? 'bg-ink text-bg' : 'text-mute hover:text-ink'"
          @click="range = opt"
        >
          {{ opt }}
        </button>
      </div>
    </div>

    <UiCard v-if="error" padding="p-5">
      <p class="text-[12.5px] font-mono text-warn">Durability unavailable — {{ error }}</p>
      <button type="button" class="text-[12px] underline text-mute hover:text-ink mt-2" @click="load">Retry</button>
    </UiCard>

    <UiSkeleton v-else-if="!data" class="h-[260px]" aria-label="Reading long-session streams" />

    <UiCard v-else-if="data.points.length === 0" padding="p-5">
      <p class="text-[13px] text-mute leading-relaxed">
        No qualifying sessions in this window — durability needs rides of 90 min or more, or runs of an hour or more.
      </p>
    </UiCard>

    <div v-else class="space-y-3">
      <!-- Interpretation + season headline -->
      <UiCard padding="p-5">
        <ul v-if="data.interpretation.length" class="space-y-1.5 mb-4">
          <li v-for="(line, i) in data.interpretation" :key="i" class="text-[13px] text-ink-2 leading-relaxed">{{ line }}</li>
        </ul>
        <div v-if="seasonCards.length" class="grid grid-cols-2 md:grid-cols-4 gap-2">
          <template v-for="s in seasonCards" :key="s.sport">
            <div class="card-tight p-3 bg-bg/60">
              <div class="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-mono text-mute mb-1">
                <span class="w-1.5 h-1.5 rounded-full" :style="{ background: sportColor(s.sport) }" />
                {{ sportLabel(s.sport) }} decoupling
              </div>
              <div class="font-display font-bold text-[22px] leading-none tnum" :class="decTone(s.medianDecouplingPct)">
                {{ s.medianDecouplingPct !== null ? `${s.medianDecouplingPct}%` : '—' }}
              </div>
              <div class="text-[11px] font-mono text-mute-2 mt-1">median · {{ s.withMetrics }} sessions</div>
            </div>
            <div class="card-tight p-3 bg-bg/60">
              <div class="text-[11px] font-mono uppercase tracking-mono text-mute mb-1">{{ sportLabel(s.sport) }} final ÷ first 25%</div>
              <div class="font-display font-bold text-[22px] leading-none tnum">
                {{ s.medianDurabilityIndex !== null ? `${Math.round(s.medianDurabilityIndex * 100)}%` : '—' }}
              </div>
              <div class="text-[11px] font-mono text-mute-2 mt-1">{{ s.sport === 'bike' ? 'NP' : 'pace' }} held late</div>
            </div>
          </template>
        </div>
      </UiCard>

      <!-- Scatter: decoupling vs duration -->
      <UiCard padding="p-5">
        <div class="flex items-end justify-between mb-2 gap-3 flex-wrap">
          <UiMonoLabel>Decoupling vs duration</UiMonoLabel>
          <div class="flex items-center gap-3 text-[11px] font-mono uppercase tracking-mono text-mute">
            <span class="flex items-center gap-1"><span class="w-2 h-2 rounded-full" :style="{ background: sportColor('bike') }" />Bike</span>
            <span class="flex items-center gap-1"><span class="w-2 h-2 rounded-full" :style="{ background: sportColor('run') }" />Run</span>
            <span class="flex items-center gap-1"><span class="w-3 h-2 rounded-sm bg-positive/15" />Under 5%</span>
          </div>
        </div>
        <svg v-if="scatter" :viewBox="`0 0 ${W} ${TOTAL_H}`" class="w-full h-auto" role="img" aria-label="Aerobic decoupling versus session duration">
          <rect :x="PAD_L" :y="scatter.band.y" :width="W - PAD_L - PAD_R" :height="scatter.band.h" fill="var(--positive)" fill-opacity="0.12" />
          <g v-for="t in scatter.yTicks" :key="`y${t.v}`">
            <line :x1="PAD_L" :x2="W - PAD_R" :y1="t.y" :y2="t.y" stroke="var(--line)" :stroke-dasharray="t.v === 0 ? undefined : '2 4'" />
            <text :x="PAD_L - 6" :y="t.y + 3" text-anchor="end" font-size="9.5" font-family="monospace" fill="var(--mute)">{{ t.v }}%</text>
          </g>
          <g v-for="t in scatter.xTicks" :key="`x${t.h}`">
            <text :x="t.x" :y="PLOT_BOTTOM + 15" text-anchor="middle" font-size="9.5" font-family="monospace" fill="var(--mute)">{{ t.h }}h</text>
          </g>
          <NuxtLink v-for="d in scatter.dots" :key="d.p.externalId" :to="`/activities/${d.p.externalId}`">
            <circle
              :cx="d.cx"
              :cy="d.cy"
              :r="hover?.externalId === d.p.externalId ? 7 : 5"
              :fill="sportColor(d.p.sport)"
              :fill-opacity="d.p.source === 'streams' ? 0.9 : 0.45"
              :stroke="d.p.isRace ? 'var(--ink)' : 'var(--surface)'"
              :stroke-width="d.p.isRace ? 2 : 1"
              @mouseenter="hover = d.p"
              @mouseleave="hover = null"
            >
              <title>{{ d.p.title }} · {{ d.p.date }} · {{ formatDuration(d.p.durationSec) }} · {{ d.p.decouplingPct }}%</title>
            </circle>
          </NuxtLink>
        </svg>
        <p class="text-[11px] font-mono text-mute-2 mt-1 h-4">
          <template v-if="hover">{{ hover.date }} · {{ hover.title }} · {{ formatDuration(hover.durationSec) }} · {{ hover.decouplingPct }}%</template>
          <template v-else>Outlined dot = race. Faded dot = intervals.icu value (streams not read yet).</template>
        </p>
      </UiCard>

      <!-- kJ fade -->
      <UiCard v-if="kjRows" padding="p-5">
        <div class="flex items-end justify-between mb-3 gap-3 flex-wrap">
          <UiMonoLabel>Power after accumulated work</UiMonoLabel>
          <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2">Best in window · % of fresh</span>
        </div>
        <div class="space-y-2.5">
          <div v-for="r in kjRows" :key="r.kj" class="grid grid-cols-[88px_1fr_auto] items-center gap-3">
            <span class="text-[11px] font-mono text-mute tnum">{{ kjLabel(r.kj) }}</span>
            <div class="h-2.5 rounded-full bg-line/50 overflow-hidden">
              <div
                v-if="r.pct20 !== null || r.kj === 0"
                class="h-full rounded-full"
                :style="{
                  width: `${Math.min(100, r.kj === 0 ? 100 : r.pct20 ?? 0)}%`,
                  background: r.kj === 0 || (r.pct20 ?? 0) >= 92 ? 'var(--sport-bike)' : (r.pct20 ?? 0) >= 85 ? 'var(--warn)' : 'var(--danger)',
                }"
              />
            </div>
            <span class="text-[11.5px] font-mono tnum text-ink-2 text-right min-w-[150px]">
              <template v-if="r.best20 !== null">
                20′ {{ r.best20 }} W<template v-if="r.kj > 0"> · {{ r.pct20 }}%</template>
              </template>
              <template v-else>—</template>
              <span v-if="r.best5 !== null" class="text-mute-2"> · 5′ {{ r.best5 }} W</span>
            </span>
          </div>
        </div>
        <p class="text-[11px] font-mono text-mute-2 mt-3">Windows are counted from rides that reached each kJ mark; an Ironman bike is roughly 3,000–4,000 kJ.</p>
      </UiCard>

      <!-- Table -->
      <UiCard padding="p-0">
        <div class="px-5 pt-4 pb-2 flex items-end justify-between gap-3">
          <UiMonoLabel>Long sessions</UiMonoLabel>
          <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2">Efficiency across the session</span>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-[12px] font-mono">
            <thead>
              <tr class="text-left text-[11px] uppercase tracking-mono text-mute">
                <th class="px-5 py-2 font-normal">Session</th>
                <th class="px-2 py-2 font-normal text-right">Time</th>
                <th class="px-2 py-2 font-normal text-right">Decoup.</th>
                <th class="px-2 py-2 font-normal text-right">Final/first</th>
                <th class="px-2 py-2 font-normal text-right">HR drift</th>
                <th class="px-5 py-2 font-normal">Fade</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="p in longSessions" :key="p.externalId" class="border-t border-line/60 hover:bg-bg/60">
                <td class="px-5 py-2">
                  <NuxtLink :to="`/activities/${p.externalId}`" class="flex items-center gap-2 min-w-0">
                    <span class="w-2 h-2 rounded-full shrink-0" :style="{ background: sportColor(p.sport) }" />
                    <span class="min-w-0">
                      <span class="block truncate text-ink">{{ p.title }}</span>
                      <span class="block text-[11px] text-mute-2">{{ p.date }}<template v-if="flagText(p)"> · {{ flagText(p) }}</template></span>
                    </span>
                  </NuxtLink>
                </td>
                <td class="px-2 py-2 text-right tnum text-ink-2">{{ formatDuration(p.durationSec) }}</td>
                <td class="px-2 py-2 text-right tnum" :class="decTone(p.decouplingPct)">{{ p.decouplingPct !== null ? `${p.decouplingPct}%` : '—' }}</td>
                <td class="px-2 py-2 text-right tnum text-ink-2">{{ p.durabilityIndex !== null ? `${Math.round(p.durabilityIndex * 100)}%` : '—' }}</td>
                <td class="px-2 py-2 text-right tnum text-ink-2">{{ p.hrDriftBpm !== null ? `${p.hrDriftBpm > 0 ? '+' : ''}${p.hrDriftBpm}` : '—' }}</td>
                <td class="px-5 py-2"><DurabilitySpark :values="p.efSeries" :color="sportColor(p.sport)" /></td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="data.backfill.pending > 0" class="px-5 py-3 text-[11px] font-mono text-mute-2 border-t border-line/60">
          {{ data.backfill.pending }} more session{{ data.backfill.pending === 1 ? '' : 's' }} waiting for stream analysis<template v-if="!data.backfill.cacheAvailable"> (results not cached yet)</template>.
          <template v-if="data.backfill.error"> {{ data.backfill.error }}</template>
        </p>
      </UiCard>
    </div>
  </section>
</template>

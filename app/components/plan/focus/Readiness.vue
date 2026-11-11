<script setup lang="ts">
import { FORM_ZONE_LABEL, formZone } from '~/utils/formZones'
/**
 * "Ready for it?" beside today's session: the readiness engine's green / amber /
 * red call (/api/readiness/today) with the numbers behind it, drawn as the
 * small tracks from the Health page's Garmin recovery card — HRV inside its
 * band, sleep against need, Body Battery, form. Garmin figures are used when
 * Garmin is connected; otherwise intervals.icu wellness (7-day vs 60-day).
 * When the engine wants to change today, its suggestion can be applied here.
 */
import type { ReadinessTodayResponse } from '~~/server/services/adjust/types'
import type { GarminDay } from '~~/shared/types/garmin'

const emit = defineEmits<{ changed: [] }>()

const api = useApi()
const { data, status, refresh } = useAsyncData('plan-readiness-today', () => api<ReadinessTodayResponse>('/api/readiness/today'), {
  server: false,
})
const { data: garmin } = useAsyncData(
  'plan-garmin-days-2',
  () => api<{ connected: boolean; days: GarminDay[] }>('/api/garmin/days', { query: { days: 2 } }),
  { server: false },
)
// 'idle' during SSR counts as loading (hydration-safe).
const loading = computed(() => status.value === 'idle' || status.value === 'pending')

const today = localTodayIso()
const g = computed<GarminDay | null>(() => {
  const days = garmin.value?.connected ? garmin.value.days : []
  return days.find((d) => d.date === today) ?? null
})
const m = computed(() => data.value?.metrics ?? null)

const TONE = {
  green: { label: 'Go as planned', color: 'var(--positive)' },
  amber: { label: 'Ease off today', color: 'var(--warn)' },
  red: { label: 'Recover today', color: 'var(--danger)' },
} as const
const tone = computed(() => TONE[data.value?.status ?? 'green'])

const clamp = (v: number) => Math.min(100, Math.max(0, v))
const signedPct = (v: number | null) => (v == null ? '' : `${v > 0 ? '+' : ''}${Math.round(v)}%`)

type Row = {
  key: string
  label: string
  value: string
  unit?: string
  note: string
  noteColor: string
  /** 0–100 marker, with an optional "good" band. */
  track?: { value: number; bandStart?: number; bandEnd?: number; fill?: boolean }
}

const rows = computed<Row[]>(() => {
  const out: Row[] = []
  const h = g.value?.hrv
  if (h?.lastNightAvg && h.baselineLow && h.baselineHigh) {
    const lo = h.baselineLow * 0.8
    const hi = h.baselineHigh * 1.2
    const pos = (v: number) => clamp(((v - lo) / (hi - lo)) * 100)
    const balanced = h.status === 'BALANCED'
    out.push({
      key: 'hrv',
      label: 'HRV',
      value: String(h.lastNightAvg),
      unit: 'ms',
      note: h.status ? h.status.charAt(0) + h.status.slice(1).toLowerCase() : 'Last night',
      noteColor: balanced ? 'var(--positive)' : 'var(--warn)',
      track: { value: pos(h.lastNightAvg), bandStart: pos(h.baselineLow), bandEnd: pos(h.baselineHigh) },
    })
  } else if (m.value?.hrv7d != null) {
    const d = m.value.hrvDeltaPct
    out.push({
      key: 'hrv',
      label: 'HRV · 7d',
      value: String(Math.round(m.value.hrv7d)),
      unit: 'ms',
      note: d == null ? 'No baseline yet' : `${signedPct(d)} vs baseline`,
      noteColor: d != null && d < -7 ? 'var(--warn)' : 'var(--mute-2)',
      track: d == null ? undefined : { value: clamp(50 + d * 2.5), bandStart: 35, bandEnd: 65 },
    })
  }

  const s = g.value?.sleep
  if (s?.durationSec) {
    const need = s.needMin ? s.needMin * 60 : 8 * 3600
    out.push({
      key: 'sleep',
      label: 'Sleep',
      value: fmtMinutes(s.durationSec / 60),
      note: [s.score ? `Score ${s.score}` : null, s.needMin ? `need ${fmtMinutes(s.needMin)}` : null].filter(Boolean).join(' · ') || 'Last night',
      noteColor: 'var(--mute-2)',
      track: { value: clamp((s.durationSec / need) * 100), fill: true },
    })
  } else if (m.value?.sleepHours != null) {
    out.push({
      key: 'sleep',
      label: 'Sleep',
      value: fmtMinutes(m.value.sleepHours * 60),
      note: m.value.sleepScore ? `Score ${m.value.sleepScore}` : 'Last night',
      noteColor: 'var(--mute-2)',
      track: { value: clamp((m.value.sleepHours / 8) * 100), fill: true },
    })
  }

  const bb = g.value?.bodyBattery?.max
  if (bb != null) {
    out.push({
      key: 'bb',
      label: 'Body Battery',
      value: String(bb),
      note: bb >= 70 ? 'Charged' : bb >= 40 ? 'Moderate' : 'Low',
      noteColor: bb >= 40 ? 'var(--mute-2)' : 'var(--warn)',
      track: { value: clamp(bb), fill: true },
    })
  } else if (m.value?.rhr7d != null) {
    const d = m.value.rhrDeltaPct
    out.push({
      key: 'rhr',
      label: 'Resting HR · 7d',
      value: String(Math.round(m.value.rhr7d)),
      unit: 'bpm',
      note: d == null ? 'No baseline yet' : `${signedPct(d)} vs baseline`,
      noteColor: d != null && d > 5 ? 'var(--warn)' : 'var(--mute-2)',
    })
  }

  const tsb = m.value?.tsb
  if (tsb != null) {
    const word = FORM_ZONE_LABEL[formZone(tsb)]
    out.push({
      key: 'tsb',
      label: 'Form',
      value: `${tsb > 0 ? '+' : ''}${Math.round(tsb)}`,
      note: word,
      noteColor: formZone(tsb) === 'overreaching' ? 'var(--warn)' : 'var(--mute-2)',
      // −40 … +25, with −10 … +5 marked as the neutral band.
      track: { value: clamp(((tsb + 40) / 65) * 100), bandStart: (30 / 65) * 100, bandEnd: (45 / 65) * 100 },
    })
  }
  return out
})

const proposal = computed(() => data.value?.proposal ?? null)
const showProposal = computed(
  () => !!proposal.value && proposal.value.kind !== 'none' && (data.value?.state === 'pending' || data.value?.state === 'applied'),
)
const staleNote = computed(() => {
  const s = data.value?.stale
  if (!s?.hasWellness) return 'No wellness synced yet.'
  if (s.wellnessIgnored) return `Wellness is ${s.daysStale} days old, so it's left out.`
  if (s.isStale) return `Today's wellness hasn't synced yet.`
  return null
})

const busy = ref(false)
const error = ref<string | null>(null)
async function act(path: 'apply' | 'revert' | 'dismiss') {
  const d = data.value
  if (!d || busy.value) return
  busy.value = true
  error.value = null
  try {
    data.value = await api<ReadinessTodayResponse>(`/api/readiness/today/${path}`, {
      method: 'POST',
      body: path === 'apply' ? { proposalId: d.proposal.id } : undefined,
    })
    if (path !== 'dismiss') emit('changed')
  } catch {
    error.value = "That didn't go through. Try again."
    await refresh()
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="min-w-0" aria-labelledby="ready-h">
    <div class="flex items-center justify-between gap-2 mb-3">
      <div class="flex items-baseline gap-2"><h3 id="ready-h" class="text-[11px] font-mono uppercase tracking-mono text-mute">Ready for it?</h3><LearnWhy slug="readiness" /></div>
      <span v-if="data" class="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-mono" :style="{ color: tone.color }">
        <span class="w-1.5 h-1.5 rounded-full" :style="{ background: tone.color }" aria-hidden="true" />
        {{ tone.label }}
      </span>
    </div>

    <div v-if="loading && !data" class="space-y-3" aria-hidden="true">
      <div v-for="i in 4" :key="i" class="h-9 rounded-md bg-line/50 animate-pulse" />
    </div>

    <template v-else-if="data">
      <dl class="grid grid-cols-2 lg:grid-cols-1 gap-x-4 gap-y-3">
        <div v-for="r in rows" :key="r.key" class="min-w-0">
          <!-- Amounts (sleep vs need, Body Battery): a small ring, no good/bad colour. -->
          <div v-if="r.track?.fill" class="flex items-center gap-2.5">
            <svg viewBox="0 0 36 36" class="w-9 h-9 shrink-0 -rotate-90" aria-hidden="true">
              <circle cx="18" cy="18" r="15" fill="none" stroke="var(--line)" stroke-width="3.5" />
              <circle
                cx="18"
                cy="18"
                r="15"
                fill="none"
                stroke="var(--ink-2)"
                stroke-width="3.5"
                stroke-linecap="round"
                :stroke-dasharray="`${(r.track.value / 100) * 94.25} 94.25`"
              />
            </svg>
            <div class="min-w-0 flex-1">
              <div class="flex items-baseline justify-between gap-2">
                <dt class="text-[12px] text-mute truncate">{{ r.label }}</dt>
                <dd class="font-display font-bold text-[16px] leading-none tnum shrink-0">
                  {{ r.value }}<span v-if="r.unit" class="text-[11px] font-mono text-mute ml-0.5">{{ r.unit }}</span>
                </dd>
              </div>
              <div class="text-[11px] font-mono mt-1 truncate" :style="{ color: r.noteColor }">{{ r.note }}</div>
            </div>
          </div>
          <template v-else>
            <div class="flex items-baseline justify-between gap-2">
              <dt class="text-[12px] text-mute truncate">{{ r.label }}</dt>
              <dd class="font-display font-bold text-[16px] leading-none tnum shrink-0">
                {{ r.value }}<span v-if="r.unit" class="text-[11px] font-mono text-mute ml-0.5">{{ r.unit }}</span>
              </dd>
            </div>
            <!-- Position vs a "good" band (HRV, form). -->
            <div v-if="r.track" class="relative h-1.5 rounded-full bg-line mt-1.5" aria-hidden="true">
              <div
                v-if="r.track.bandStart != null && r.track.bandEnd != null"
                class="absolute inset-y-0 rounded-full bg-positive/35"
                :style="{ left: `${r.track.bandStart}%`, width: `${r.track.bandEnd - r.track.bandStart}%` }"
              />
              <div class="absolute -top-[3px] w-[3px] h-3 rounded-full bg-ink" :style="{ left: `calc(${r.track.value}% - 1.5px)` }" />
            </div>
            <div class="text-[11px] font-mono mt-1 truncate" :style="{ color: r.noteColor }">{{ r.note }}</div>
          </template>
        </div>
      </dl>
      <p v-if="!rows.length" class="text-[12px] text-mute leading-relaxed">No recovery data yet. The call uses training load only.</p>
      <p v-if="staleNote" class="text-[11px] text-mute-2 mt-3">{{ staleNote }}</p>

      <div
        v-if="showProposal && proposal"
        class="mt-4 rounded-card-tight border p-3"
        :style="{ borderColor: `color-mix(in srgb, ${tone.color} 40%, transparent)`, background: `color-mix(in srgb, ${tone.color} 7%, transparent)` }"
      >
        <template v-if="data.state === 'applied'">
          <p class="text-[12.5px] text-ink-2 leading-snug"><span class="font-semibold">Adjusted:</span> {{ proposal.headline }}</p>
          <button type="button" class="mt-2 text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink transition focus-coral rounded" :disabled="busy" @click="act('revert')">Undo</button>
        </template>
        <template v-else>
          <p class="text-[12.5px] text-ink-2 leading-snug"><span class="font-semibold">{{ proposal.headline }}.</span> {{ proposal.summary }}</p>
          <div class="mt-2.5 flex items-center gap-2">
            <button
              type="button"
              class="rounded-full bg-ink text-bg px-3 py-1.5 text-[12px] font-semibold hover:opacity-90 transition focus-coral disabled:opacity-50"
              :disabled="busy"
              @click="act('apply')"
            >
              Adjust today
            </button>
            <button type="button" class="px-2 py-1.5 text-[12px] text-mute hover:text-ink transition focus-coral rounded" :disabled="busy" @click="act('dismiss')">
              Keep the plan
            </button>
          </div>
        </template>
        <p v-if="error" class="text-[11px] text-danger mt-2">{{ error }}</p>
      </div>
    </template>
    <p v-else class="text-[12px] text-mute">Readiness isn't available right now.</p>
  </div>
</template>

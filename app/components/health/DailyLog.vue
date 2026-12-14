<script setup lang="ts">
/**
 * Daily log — every day's wellness record, newest first. Dense table on
 * desktop, card list on mobile. Columns for metrics the athlete never records
 * are hidden. Rows expand into a full detail panel (DayDetail). Long ranges
 * are paged: months are separated by headers and "Show more" reveals the next
 * page. Data: GET /api/wellness/days?from&to.
 */
import type { HealthDay, HealthDaysResponse } from '~~/shared/health'
import { readinessState } from '~/composables/useReadiness'
import { BAND_COLOR, bandTitle, dateParts, fmtNum, fmtSleepH, sleepSignal, SPORT_LABEL, SPORT_VAR } from './healthFormat'
import { BAND_LABEL } from '~~/shared/healthBands'
import { todayIso, addDays } from '~/composables/useFormat'

const api = useApi()
const PAGE = 45
const LEGEND = ['high', 'good', 'low', 'warn'] as const

type RangeKey = '30' | '90' | '365' | 'all'
// Cached across navigation: a return visit shows the last copy at once while it refreshes.
const range = usePageCache<RangeKey>('dailyLog:range', () => '30')
const month = usePageCache<string>('dailyLog:month', () => '') // YYYY-MM, '' = use range
const data = usePageCache<HealthDaysResponse | null>('dailyLog:data', () => null)
const loading = ref(false)
const error = ref<string | null>(null)
const shown = ref(PAGE)
const open = ref<Set<string>>(new Set())
/** Earliest date, remembered across fetches so the month picker stays complete. */
const firstDate = usePageCache<string | null>('dailyLog:firstDate', () => null)
const todayStr = ref(todayIso())

function bounds(): { from?: string; to?: string } {
  if (month.value) {
    const [y, m] = month.value.split('-').map(Number) as [number, number]
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
    return { from: `${month.value}-01`, to: `${month.value}-${String(last).padStart(2, '0')}` }
  }
  if (range.value === 'all') return {}
  return { from: addDays(todayStr.value, -(Number(range.value) - 1)), to: todayStr.value }
}

async function load() {
  loading.value = true
  error.value = null
  try {
    const res = await api<HealthDaysResponse>('/api/wellness/days', { query: bounds() })
    data.value = res
    todayStr.value = res.today
    firstDate.value = res.firstDate ?? firstDate.value
    shown.value = PAGE
    open.value = new Set()
  } catch (e) {
    error.value = e instanceof Error && e.message ? e.message : 'Failed to load the daily log.'
  } finally {
    loading.value = false
  }
}
// Never awaited: an awaited load here holds up navigation to the whole page.
load()

function setRange(r: RangeKey) {
  range.value = r
  month.value = ''
  load()
}
function setMonth(m: string) {
  month.value = m
  if (!m) range.value = '30'
  load()
}

const monthOptions = computed(() => {
  const first = firstDate.value
  if (!first) return []
  const out: Array<{ value: string; label: string }> = []
  let y = Number(todayStr.value.slice(0, 4))
  let m = Number(todayStr.value.slice(5, 7))
  const fy = Number(first.slice(0, 4))
  const fm = Number(first.slice(5, 7))
  while (y > fy || (y === fy && m >= fm)) {
    const value = `${y}-${String(m).padStart(2, '0')}`
    out.push({ value, label: dateParts(`${value}-01`).monthLong })
    m--
    if (m === 0) {
      m = 12
      y--
    }
  }
  return out
})

const avail = computed(() => data.value?.available ?? {})
const days = computed<HealthDay[]>(() => data.value?.days ?? [])
const visible = computed(() => days.value.slice(0, shown.value))

/** Rows interleaved with month headers. */
type Item = { kind: 'month'; label: string; key: string } | { kind: 'day'; day: HealthDay }
const items = computed<Item[]>(() => {
  const out: Item[] = []
  let cur = ''
  for (const d of visible.value) {
    const mk = d.date.slice(0, 7)
    if (mk !== cur) {
      cur = mk
      out.push({ kind: 'month', label: dateParts(d.date).monthLong, key: `m-${mk}` })
    }
    out.push({ kind: 'day', day: d })
  }
  return out
})

function toggle(date: string) {
  const s = new Set(open.value)
  if (s.has(date)) s.delete(date)
  else s.add(date)
  open.value = s
}

const subjective = (d: HealthDay) => [d.mood, d.motivation, d.soreness, d.fatigue].some((v) => v !== null)
const hasSubjective = computed(() => ['mood', 'motivation', 'soreness', 'fatigue'].some((k) => avail.value[k]))
function subjText(d: HealthDay): string {
  const parts: string[] = []
  if (d.mood !== null) parts.push(`Mood ${d.mood}`)
  if (d.motivation !== null) parts.push(`Mot ${d.motivation}`)
  if (d.soreness !== null) parts.push(`Sore ${d.soreness}`)
  if (d.fatigue !== null) parts.push(`Fat ${d.fatigue}`)
  return parts.join(' · ')
}

const optional = computed(() => {
  const cols: Array<{ key: 'weightKg' | 'stress' | 'bodyBattery' | 'spo2' | 'respiration' | 'steps'; label: string; dec: number }> = [
    { key: 'weightKg', label: 'Weight', dec: 1 },
    { key: 'stress', label: 'Stress', dec: 0 },
    { key: 'bodyBattery', label: 'Batt', dec: 0 },
    { key: 'spo2', label: 'SpO2', dec: 0 },
    { key: 'respiration', label: 'Resp', dec: 1 },
    { key: 'steps', label: 'Steps', dec: 0 },
  ]
  return cols.filter((c) => avail.value[c.key])
})
const colCount = computed(() => 6 + optional.value.length + (hasSubjective.value ? 1 : 0) + (avail.value.notes ? 1 : 0))

const rangeLabel = computed(() => {
  if (month.value) return dateParts(`${month.value}-01`).monthLong
  return ({ '30': 'Last 30 days', '90': 'Last 90 days', '365': 'Last year', all: 'All history' } as const)[range.value]
})
const withData = computed(() => days.value.filter((d) => !d.empty).length)

function sportsOf(d: HealthDay) {
  return d.sessions.slice(0, 3)
}
function stateOf(d: HealthDay) {
  return readinessState(d.readiness)
}
</script>

<template>
  <section data-testid="daily-log">
    <div class="flex items-end justify-between gap-3 mb-3 flex-wrap">
      <div>
        <UiMonoLabel class="mb-1">Daily log</UiMonoLabel>
        <div class="text-[12px] text-mute">
          {{ rangeLabel }} · {{ withData }} of {{ days.length }} days with a record
        </div>
        <div class="flex items-center gap-x-3 gap-y-1 flex-wrap mt-1.5 text-[11px] text-mute" data-testid="band-legend">
          <span v-for="b in LEGEND" :key="b" class="inline-flex items-center gap-1.5">
            <span class="w-1.5 h-1.5 rounded-full" :style="{ background: BAND_COLOR[b] }" />{{ BAND_LABEL[b] }}
          </span>
          <span class="text-mute-2">vs your last 60 days</span>
        </div>
      </div>
      <div class="flex items-center gap-2 flex-wrap">
        <div class="inline-flex p-0.5 rounded-card-tight border border-line bg-card" role="tablist" aria-label="Log range">
          <button
            v-for="r in ([['30', '30d'], ['90', '90d'], ['365', '1y'], ['all', 'All']] as const)"
            :key="r[0]"
            type="button"
            role="tab"
            :aria-selected="!month && range === r[0]"
            class="px-2.5 py-1 rounded-[12px] text-[11px] font-mono uppercase tracking-mono transition"
            :class="!month && range === r[0] ? 'bg-ink text-bg' : 'text-mute hover:text-ink'"
            @click="setRange(r[0])"
          >
            {{ r[1] }}
          </button>
        </div>
        <label class="sr-only" for="log-month">Month</label>
        <select
          id="log-month"
          :value="month"
          class="rounded-card-tight border border-line bg-card px-2.5 py-1.5 text-[11.5px] font-mono text-ink max-w-[11rem]"
          @change="setMonth(($event.target as HTMLSelectElement).value)"
        >
          <option value="">Month…</option>
          <option v-for="m in monthOptions" :key="m.value" :value="m.value">{{ m.label }}</option>
        </select>
      </div>
    </div>

    <div v-if="error" class="card-tight px-4 py-3 text-[12.5px] font-mono text-warn flex justify-between gap-3" role="alert">
      <span>{{ error }}</span>
      <button type="button" class="underline hover:text-ink" @click="load">Retry</button>
    </div>
    <UiSkeleton v-else-if="loading && !data" class="h-[420px]" />
    <UiCard v-else-if="!days.length && !loading" padding="p-6" tight>
      <p class="text-[13px] text-mute">No records in this period.</p>
    </UiCard>

    <template v-else>
      <!-- Desktop / tablet table -->
      <div class="hidden md:block card-tight overflow-hidden" :class="loading && 'opacity-60 transition-opacity'">
        <div class="overflow-x-auto">
          <table class="w-full text-[12.5px] border-collapse">
            <thead>
              <tr class="text-left text-[11px] font-mono uppercase tracking-mono text-mute bg-bg/60">
                <th class="sticky left-0 z-[1] bg-card font-normal px-3 py-2.5 whitespace-nowrap">Date</th>
                <th class="font-normal px-2 py-2.5" title="Readiness score (shared model)">Ready</th>
                <th class="font-normal px-2 py-2.5 text-right">HRV</th>
                <th class="font-normal px-2 py-2.5 text-right">RHR</th>
                <th class="font-normal px-2 py-2.5 text-right">Sleep</th>
                <th v-for="c in optional" :key="c.key" class="font-normal px-2 py-2.5 text-right">{{ c.label }}</th>
                <th v-if="hasSubjective" class="font-normal px-2 py-2.5">Feel</th>
                <th class="font-normal px-2 py-2.5 text-right">Load</th>
                <th class="font-normal px-2 py-2.5">Sessions</th>
                <th v-if="avail.notes" class="font-normal px-2 py-2.5">Notes</th>
              </tr>
            </thead>
            <tbody>
              <template v-for="it in items" :key="it.kind === 'month' ? it.key : it.day.date">
                <tr v-if="it.kind === 'month'" class="bg-bg/70">
                  <th :colspan="colCount" class="text-left px-3 py-1.5 text-[11px] font-mono uppercase tracking-mono text-mute-2 font-normal">{{ it.label }}</th>
                </tr>
                <template v-else>
                  <tr
                    class="border-t border-line/60 cursor-pointer hover:bg-bg/60 transition-colors"
                    :class="[it.day.empty && 'text-mute-2', open.has(it.day.date) && 'bg-bg/60']"
                    @click="toggle(it.day.date)"
                  >
                    <td class="sticky left-0 z-[1] px-3 py-2 whitespace-nowrap" :class="open.has(it.day.date) ? 'bg-bg' : 'bg-card'">
                      <button
                        type="button"
                        class="flex items-center gap-2 text-left"
                        :aria-expanded="open.has(it.day.date)"
                        :aria-label="`${dateParts(it.day.date).full}, ${open.has(it.day.date) ? 'collapse' : 'expand'} details`"
                        @click.stop="toggle(it.day.date)"
                      >
                        <span class="text-mute-2 text-[11px] w-2 inline-block transition-transform" :class="open.has(it.day.date) && 'rotate-90'">▸</span>
                        <span class="font-mono tnum">
                          <span :class="dateParts(it.day.date).isWeekend ? 'text-ink' : 'text-mute'">{{ dateParts(it.day.date).weekday }}</span>
                          {{ dateParts(it.day.date).day }} {{ dateParts(it.day.date).month }}
                        </span>
                      </button>
                    </td>
                    <td class="px-2 py-2">
                      <span v-if="it.day.readiness !== null" class="inline-flex items-center gap-1.5 font-mono tnum" :title="stateOf(it.day).label">
                        <span class="w-1.5 h-1.5 rounded-full" :style="{ background: stateOf(it.day).color }" />{{ it.day.readiness }}
                      </span>
                      <span v-else class="text-mute-2/60">·</span>
                    </td>
                    <td class="px-2 py-2 text-right font-mono tnum whitespace-nowrap">
                      <template v-if="it.day.hrv !== null">
                        {{ fmtNum(it.day.hrv, 0) }}
                        <span
                          class="inline-block w-1.5 h-1.5 rounded-full ml-1 align-middle"
                          :style="{ background: BAND_COLOR[it.day.refs.hrv.band] }"
                          :title="bandTitle(it.day.refs.hrv)"
                        />
                      </template>
                      <span v-else class="text-mute-2/60">·</span>
                    </td>
                    <td class="px-2 py-2 text-right font-mono tnum whitespace-nowrap">
                      <template v-if="it.day.rhr !== null">
                        {{ fmtNum(it.day.rhr, 0) }}
                        <span
                          class="inline-block w-1.5 h-1.5 rounded-full ml-1 align-middle"
                          :style="{ background: BAND_COLOR[it.day.refs.rhr.band] }"
                          :title="bandTitle(it.day.refs.rhr)"
                        />
                      </template>
                      <span v-else class="text-mute-2/60">·</span>
                    </td>
                    <td class="px-2 py-2 text-right font-mono tnum whitespace-nowrap">
                      <template v-if="it.day.sleepSec !== null">
                        <span :class="it.day.sleepSec < 6.5 * 3600 && 'text-warn'">{{ fmtSleepH(it.day.sleepSec) }}</span>
                        <span v-if="it.day.sleepScore !== null" class="text-mute-2 ml-1.5 text-[11px]">{{ fmtNum(it.day.sleepScore, 0) }}</span>
                        <span
                          class="inline-block w-1.5 h-1.5 rounded-full ml-1 align-middle"
                          :style="{ background: BAND_COLOR[sleepSignal(it.day).band] }"
                          :title="sleepSignal(it.day).title"
                        />
                      </template>
                      <span v-else class="text-mute-2/60">·</span>
                    </td>
                    <td v-for="c in optional" :key="c.key" class="px-2 py-2 text-right font-mono tnum">
                      <template v-if="it.day[c.key] !== null">{{ c.key === 'steps' ? (it.day.steps as number).toLocaleString('en-US') : fmtNum(it.day[c.key] as number, c.dec) }}</template>
                      <span v-else class="text-mute-2/60">·</span>
                    </td>
                    <td v-if="hasSubjective" class="px-2 py-2 text-[11px] font-mono text-mute whitespace-nowrap">
                      <template v-if="subjective(it.day)">{{ subjText(it.day) }}</template>
                      <span v-else class="text-mute-2/60">·</span>
                    </td>
                    <td class="px-2 py-2 text-right font-mono tnum">
                      <template v-if="it.day.load > 0">{{ it.day.load }}</template>
                      <span v-else class="text-mute-2/60">·</span>
                    </td>
                    <td class="px-2 py-2">
                      <div class="flex items-center gap-1 flex-nowrap">
                        <NuxtLink
                          v-for="s in sportsOf(it.day)"
                          :key="s.externalId"
                          :to="`/activities/${s.externalId}`"
                          class="inline-flex items-center gap-1 rounded-full border border-line px-1.5 py-0.5 text-[11px] font-mono text-mute hover:text-ink hover:border-ink transition whitespace-nowrap"
                          :title="s.title"
                          @click.stop
                        >
                          <span class="w-1.5 h-1.5 rounded-full" :style="{ background: SPORT_VAR[s.sport] }" />{{ SPORT_LABEL[s.sport] }}
                        </NuxtLink>
                        <span v-if="it.day.sessions.length > 3" class="text-[11px] font-mono text-mute-2">+{{ it.day.sessions.length - 3 }}</span>
                        <span v-if="!it.day.sessions.length" class="text-mute-2/60">·</span>
                      </div>
                    </td>
                    <td v-if="avail.notes" class="px-2 py-2 max-w-[14rem] truncate text-[11.5px] text-mute" :title="it.day.notes ?? ''">{{ it.day.notes ?? '' }}</td>
                  </tr>
                  <tr v-if="open.has(it.day.date)" class="border-t border-line/60">
                    <td :colspan="colCount" class="p-0"><HealthDayDetail :day="it.day" /></td>
                  </tr>
                </template>
              </template>
            </tbody>
          </table>
        </div>
      </div>

      <!-- Mobile cards -->
      <ul class="md:hidden space-y-2" :class="loading && 'opacity-60 transition-opacity'">
        <template v-for="it in items" :key="it.kind === 'month' ? it.key : it.day.date">
          <li v-if="it.kind === 'month'" class="pt-2 text-[11px] font-mono uppercase tracking-mono text-mute-2">{{ it.label }}</li>
          <li v-else class="card-tight overflow-hidden" :class="it.day.empty && 'opacity-70'">
            <button
              type="button"
              class="w-full text-left p-3"
              :aria-expanded="open.has(it.day.date)"
              @click="toggle(it.day.date)"
            >
              <div class="flex items-center justify-between gap-2 mb-2">
                <span class="font-mono text-[12px] tnum">
                  <span :class="dateParts(it.day.date).isWeekend ? 'text-ink' : 'text-mute'">{{ dateParts(it.day.date).weekday }}</span>
                  {{ dateParts(it.day.date).day }} {{ dateParts(it.day.date).month }}
                </span>
                <span v-if="it.day.readiness !== null" class="inline-flex items-center gap-1.5 text-[11px] font-mono tnum">
                  <span class="w-1.5 h-1.5 rounded-full" :style="{ background: stateOf(it.day).color }" />{{ it.day.readiness }}
                  <span class="text-mute-2">{{ stateOf(it.day).label }}</span>
                </span>
                <span v-else class="text-[11px] font-mono uppercase text-mute-2">No record</span>
              </div>
              <div class="grid grid-cols-3 gap-2 text-center">
                <div>
                  <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2">HRV</div>
                  <div class="font-mono text-[14px] tnum">
                    <template v-if="it.day.hrv !== null">{{ fmtNum(it.day.hrv, 0) }}<span class="inline-block w-1.5 h-1.5 rounded-full ml-1 align-middle" :style="{ background: BAND_COLOR[it.day.refs.hrv.band] }" :title="bandTitle(it.day.refs.hrv)" /></template>
                    <span v-else class="text-mute-2/60">·</span>
                  </div>
                </div>
                <div>
                  <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2">RHR</div>
                  <div class="font-mono text-[14px] tnum">
                    <template v-if="it.day.rhr !== null">{{ fmtNum(it.day.rhr, 0) }}<span class="inline-block w-1.5 h-1.5 rounded-full ml-1 align-middle" :style="{ background: BAND_COLOR[it.day.refs.rhr.band] }" :title="bandTitle(it.day.refs.rhr)" /></template>
                    <span v-else class="text-mute-2/60">·</span>
                  </div>
                </div>
                <div>
                  <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2">Sleep</div>
                  <div class="font-mono text-[14px] tnum">
                    <template v-if="it.day.sleepSec !== null"><span :class="it.day.sleepSec < 6.5 * 3600 && 'text-warn'">{{ fmtSleepH(it.day.sleepSec) }}</span><span class="inline-block w-1.5 h-1.5 rounded-full ml-1 align-middle" :style="{ background: BAND_COLOR[sleepSignal(it.day).band] }" :title="sleepSignal(it.day).title" /></template>
                    <span v-else class="text-mute-2/60">·</span>
                  </div>
                </div>
              </div>
              <div v-if="it.day.sessions.length || it.day.load > 0" class="flex items-center gap-1.5 mt-2.5 flex-wrap">
                <span v-for="s in sportsOf(it.day)" :key="s.externalId" class="inline-flex items-center gap-1 text-[11px] font-mono text-mute">
                  <span class="w-1.5 h-1.5 rounded-full" :style="{ background: SPORT_VAR[s.sport] }" />{{ SPORT_LABEL[s.sport] }}
                </span>
                <span v-if="it.day.load > 0" class="ml-auto text-[11px] font-mono text-mute-2">load {{ it.day.load }}</span>
              </div>
            </button>
            <HealthDayDetail v-if="open.has(it.day.date)" :day="it.day" class="border-t border-line" />
          </li>
        </template>
      </ul>

      <div v-if="days.length > shown" class="mt-3 flex justify-center">
        <button
          type="button"
          class="text-[11px] font-mono uppercase tracking-mono px-4 py-2 rounded-full border border-line text-mute hover:text-ink hover:border-ink transition"
          @click="shown += PAGE"
        >
          Show more · {{ Math.min(PAGE, days.length - shown) }} of {{ days.length - shown }} remaining
        </button>
      </div>
    </template>
  </section>
</template>

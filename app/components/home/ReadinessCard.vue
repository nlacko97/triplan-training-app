<script setup lang="ts">
import type {
  AdjustSession,
  ReadinessTodayResponse,
} from '~~/server/services/adjust/types'
import { sportColor, sportIcon, sportLabel, sportTint } from '~/utils/sport'

/**
 * Readiness-adaptive morning card. Shows the deterministic green/amber/red call
 * from /api/readiness/today, the numbers behind it, and — when the engine wants
 * to change today — the planned session next to the suggested alternative as a
 * two-state toggle ("As planned" / "Adjusted") with a one-tap Apply, an Undo
 * toast and Dismiss. Renders nothing when there is no change to offer.
 */
const emit = defineEmits<{ changed: [] }>()

const api = useApi()
// Cached across navigation: a return visit shows the last copy at once while it refreshes.
const data = usePageCache<ReadinessTodayResponse | null>('home:readinessToday', () => null)
const view = ref<'planned' | 'adjusted'>('adjusted')
const busy = ref<null | 'apply' | 'revert' | 'dismiss'>(null)
const error = ref<string | null>(null)
const toast = ref<{ text: string } | null>(null)
let toastTimer: ReturnType<typeof setTimeout> | null = null

function errorMessage(e: unknown, fallback: string): string {
  if (typeof e === 'object' && e !== null && 'data' in e) {
    const d = (e as { data?: { statusMessage?: string; message?: string } }).data
    if (d?.statusMessage) return d.statusMessage
    if (d?.message) return d.message
  }
  return e instanceof Error && e.message ? e.message : fallback
}

function setData(next: ReadinessTodayResponse) {
  data.value = next
  view.value = next.state === 'applied' || next.proposal.kind !== 'none' ? 'adjusted' : 'planned'
}
if (data.value) setData(data.value)

async function load() {
  try {
    setData(await api<ReadinessTodayResponse>('/api/readiness/today'))
  } catch {
    // Non-critical surface: stay hidden rather than shout on a failed fetch.
    data.value = null
  }
}
defineExpose({ reload: load })
// Never awaited: an awaited load here holds up navigation to the whole page.
load()

/* ── derived state ── */
const status = computed(() => data.value?.status ?? 'green')
const proposal = computed(() => data.value?.proposal ?? null)
const state = computed(() => data.value?.state ?? 'pending')
const hasChange = computed(() => !!proposal.value && proposal.value.kind !== 'none')
const planned = computed<AdjustSession[]>(() => data.value?.todaySessions ?? [])
const activePlanned = computed(() => planned.value.filter((s) => s.type !== 'rest'))
const visible = computed(() => {
  const d = data.value
  if (!d || !d.hasPlan) return false
  if (d.state === 'dismissed') return false
  // Home's Today card already shows readiness and the sessions, so this card
  // only appears when the engine wants to change today (or already did).
  return (hasChange.value && activePlanned.value.length > 0) || d.state === 'applied'
})
const shown = computed<AdjustSession[]>(() => {
  const list = view.value === 'planned' || !hasChange.value ? planned.value : (proposal.value?.adjustedToday ?? [])
  return list.filter((s) => s.type !== 'rest' || view.value === 'adjusted')
})
const maxMin = computed(() => {
  const all = [...planned.value, ...(proposal.value?.adjustedToday ?? [])]
  return Math.max(30, ...all.map((s) => s.durationMin ?? 0))
})

const TONE = {
  green: {
    label: 'Green',
    headline: 'Execute as written',
    text: 'text-positive',
    soft: 'bg-positive-soft',
    border: 'border-positive/40',
    dot: 'bg-positive',
  },
  amber: {
    label: 'Amber',
    headline: 'Ease off today',
    text: 'text-warn',
    soft: 'bg-warn-soft',
    border: 'border-warn/40',
    dot: 'bg-warn',
  },
  red: {
    label: 'Red',
    headline: 'Recover today',
    text: 'text-danger',
    soft: 'bg-danger-soft',
    border: 'border-danger/40',
    dot: 'bg-danger',
  },
} as const
const tone = computed(() => TONE[status.value])
const headline = computed(() => {
  if (status.value === 'green') return TONE.green.headline
  if (hasChange.value) return TONE[status.value].headline
  return proposal.value?.headline === 'Keep it easy' ? 'Keep it easy' : TONE[status.value].headline
})

const staleNote = computed(() => {
  const s = data.value?.stale
  if (!s) return null
  if (!s.hasWellness) return 'No wellness data synced yet — this call uses training load and RPE only.'
  if (s.wellnessIgnored) return `Wellness is ${s.daysStale} days old (${s.asOfDate}) — HRV, resting HR and sleep left out of today's call.`
  if (s.isStale) return `Today's wellness hasn't synced — using ${s.asOfDate}. Last night's sleep isn't counted.`
  return null
})

function fmtDur(min: number | null): string {
  const m = min ?? 0
  if (m <= 0) return '—'
  if (m >= 60) {
    const h = Math.floor(m / 60)
    const r = m % 60
    return r === 0 ? `${h}h` : `${h}h${String(r).padStart(2, '0')}`
  }
  return `${m}′`
}
function intensityLabel(s: AdjustSession): string {
  if (s.type === 'rest') return 'Recovery'
  return s.intensity === 'hard' ? 'Quality' : s.intensity === 'moderate' ? 'Moderate' : s.isLong ? 'Long' : 'Easy'
}

/* ── toggle: radiogroup with roving tabindex + arrow keys ── */
const OPTIONS = [
  { value: 'planned', label: 'As planned' },
  { value: 'adjusted', label: 'Adjusted' },
] as const
const radioEls = ref<HTMLElement[]>([])
function onRadioKey(e: KeyboardEvent) {
  const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End']
  if (!keys.includes(e.key)) return
  e.preventDefault()
  const next = e.key === 'Home' || e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? 'planned' : 'adjusted'
  view.value = next
  nextTick(() => radioEls.value[next === 'planned' ? 0 : 1]?.focus())
}

/* ── actions ── */
function showToast(text: string) {
  toast.value = { text }
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (toast.value = null), 9000)
}
onBeforeUnmount(() => toastTimer && clearTimeout(toastTimer))

async function apply() {
  const d = data.value
  if (!d || busy.value || !hasChange.value) return
  const snapshot = d
  busy.value = 'apply'
  error.value = null
  data.value = { ...d, state: 'applied', appliedAt: new Date().toISOString() } // optimistic
  view.value = 'adjusted'
  try {
    setData(await api<ReadinessTodayResponse>('/api/readiness/today/apply', {
      method: 'POST',
      body: { proposalId: d.proposal.id },
    }))
    showToast(`Today's plan adjusted: ${d.proposal.headline}`)
    emit('changed')
  } catch (e) {
    data.value = snapshot
    error.value = errorMessage(e, "Couldn't apply the adjustment.")
  } finally {
    busy.value = null
  }
}

async function undo() {
  const d = data.value
  if (!d || busy.value) return
  const snapshot = d
  busy.value = 'revert'
  error.value = null
  toast.value = null
  data.value = { ...d, state: 'pending', appliedAt: null } // optimistic
  try {
    setData(await api<ReadinessTodayResponse>('/api/readiness/today/revert', { method: 'POST' }))
    emit('changed')
  } catch (e) {
    data.value = snapshot
    error.value = errorMessage(e, "Couldn't undo the adjustment.")
  } finally {
    busy.value = null
  }
}

async function dismiss() {
  const d = data.value
  if (!d || busy.value) return
  const snapshot = d
  busy.value = 'dismiss'
  error.value = null
  data.value = { ...d, state: 'dismissed' } // optimistic
  try {
    setData(await api<ReadinessTodayResponse>('/api/readiness/today/dismiss', { method: 'POST' }))
  } catch (e) {
    data.value = snapshot
    error.value = errorMessage(e, "Couldn't dismiss.")
  } finally {
    busy.value = null
  }
}

</script>

<template>
  <section
    v-if="visible && data"
    aria-label="Today's readiness check"
    class="relative rounded-card border bg-card overflow-hidden transition-colors duration-300"
    :class="tone.border"
  >
    <!-- Status wash -->
    <div class="absolute inset-x-0 top-0 h-1" :class="tone.dot" aria-hidden="true" />
    <div class="p-5 md:p-6">
      <!-- Header -->
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <div class="flex items-center gap-2 text-[11px] font-mono uppercase tracking-mono" :class="tone.text">
            <span class="w-1.5 h-1.5 rounded-full" :class="tone.dot" aria-hidden="true" />
            <span>Readiness · {{ tone.label }}</span>
          </div>
          <h2 class="mt-1.5 font-display font-extrabold text-[24px] md:text-[28px] leading-[1.05] tracking-tight">
            {{ state === 'applied' ? 'Plan adjusted' : headline }}
          </h2>
        </div>
        <span
          v-if="state === 'applied'"
          class="shrink-0 px-2 py-0.5 rounded-full text-[11px] font-mono uppercase tracking-mono"
          :class="[tone.soft, tone.text]"
        >
          Applied
        </span>
      </div>

      <!-- Why-line -->
      <p v-if="data.whyLine" class="mt-2 text-[12px] font-mono text-mute tnum leading-relaxed">{{ data.whyLine }}</p>

      <!-- Stale notice -->
      <div
        v-if="staleNote"
        class="mt-3 flex items-start gap-2 rounded-card-tight bg-warn-soft px-3 py-2 text-[11.5px] leading-snug text-warn"
        role="note"
      >
        <svg viewBox="0 0 24 24" class="w-3.5 h-3.5 mt-px shrink-0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />
        </svg>
        <span>{{ staleNote }}</span>
      </div>

      <!-- Two-state toggle -->
      <div v-if="hasChange" class="mt-4">
        <div
          role="radiogroup"
          aria-label="Today's session version"
          class="inline-flex p-0.5 rounded-full bg-bg border border-line"
          @keydown="onRadioKey"
        >
          <button
            v-for="(o, i) in OPTIONS"
            :key="o.value"
            :ref="(el) => { if (el) radioEls[i] = el as HTMLElement }"
            type="button"
            role="radio"
            :aria-checked="view === o.value"
            :tabindex="view === o.value ? 0 : -1"
            class="px-3.5 py-1.5 rounded-full text-[11px] font-mono uppercase tracking-mono transition-colors duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            :class="view === o.value ? 'bg-ink text-bg' : 'text-mute hover:text-ink'"
            @click="view = o.value"
          >
            {{ o.label }}
          </button>
        </div>
      </div>

      <!-- Sessions (rows morph between the two versions) -->
      <TransitionGroup
        tag="ul"
        name="rc-row"
        class="relative mt-4 space-y-2.5"
        :aria-label="view === 'planned' ? 'Planned sessions' : 'Adjusted sessions'"
        aria-live="polite"
      >
        <li
          v-for="s in shown"
          :key="s.id"
          class="rounded-card-tight border border-line px-3.5 py-3"
          :style="{ background: sportTint(s.type, 0.06) }"
        >
          <div class="flex items-center gap-3">
            <span
              class="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 transition-colors duration-300"
              :style="{ background: sportTint(s.type, 0.16), color: sportColor(s.type) }"
              aria-hidden="true"
            >
              <svg viewBox="0 0 24 24" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path :d="sportIcon(s.type)" />
              </svg>
            </span>
            <div class="min-w-0 flex-1">
              <Transition name="rc-text" mode="out-in">
                <div :key="s.title" class="font-display font-bold text-[15px] leading-tight truncate">{{ s.title }}</div>
              </Transition>
              <div class="mt-0.5 flex items-center gap-2 text-[11px] font-mono uppercase tracking-mono text-mute-2">
                <span>{{ sportLabel(s.type) }}</span>
                <span aria-hidden="true">·</span>
                <Transition name="rc-text" mode="out-in">
                  <span :key="intensityLabel(s)">{{ intensityLabel(s) }}</span>
                </Transition>
              </div>
            </div>
            <Transition name="rc-text" mode="out-in">
              <span :key="s.durationMin ?? 0" class="shrink-0 font-display font-extrabold text-[18px] tnum">{{ fmtDur(s.durationMin) }}</span>
            </Transition>
          </div>
          <div class="mt-2.5 h-1 rounded-full bg-line overflow-hidden" aria-hidden="true">
            <div
              class="h-full rounded-full transition-[width,background-color] duration-500 ease-out"
              :style="{ width: `${Math.max(2, Math.round(((s.durationMin ?? 0) / maxMin) * 100))}%`, background: sportColor(s.type) }"
            />
          </div>
        </li>
      </TransitionGroup>

      <!-- Summary / confident state -->
      <p v-if="hasChange" class="mt-3 text-[12.5px] leading-snug text-ink-2">
        <template v-if="view === 'adjusted'">{{ proposal!.summary }}</template>
        <template v-else>Original plan. Switch to “Adjusted” to see the suggested change.</template>
      </p>
      <p v-else-if="status === 'green'" class="mt-3 text-[12.5px] leading-snug text-ink-2">
        {{ proposal?.summary }}
      </p>
      <p v-else class="mt-3 text-[12.5px] leading-snug text-ink-2">{{ proposal?.summary }}</p>

      <ul v-if="proposal?.policy.warnings.length && hasChange && state !== 'applied'" class="mt-2 space-y-1">
        <li v-for="w in proposal.policy.warnings" :key="w" class="text-[11px] text-warn">{{ w }}</li>
      </ul>

      <!-- Why details -->
      <details v-if="data.rationale.length" class="mt-3 group">
        <summary class="cursor-pointer select-none text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink transition list-none flex items-center gap-1.5">
          <span class="inline-block transition-transform group-open:rotate-90" aria-hidden="true">›</span> Why this call
        </summary>
        <ul class="mt-2 space-y-1.5">
          <li v-for="r in data.rationale" :key="r.key + r.text" class="flex items-start gap-2 text-[12px] leading-snug text-ink-2">
            <span
              class="mt-1.5 w-1.5 h-1.5 rounded-full shrink-0"
              :class="r.level === 'red' ? 'bg-danger' : r.level === 'amber' ? 'bg-warn' : r.level === 'ok' ? 'bg-positive' : 'bg-mute-2'"
              aria-hidden="true"
            />
            <span>{{ r.text }}</span>
          </li>
        </ul>
      </details>

      <div v-if="error" role="alert" class="mt-3 rounded-card-tight bg-danger-soft px-3 py-2 text-[12px] text-danger">{{ error }}</div>

      <!-- Actions -->
      <div v-if="hasChange" class="mt-4 flex flex-wrap items-center gap-2">
        <template v-if="state === 'applied'">
          <button
            type="button"
            class="px-4 py-2 rounded-full text-[11px] font-mono uppercase tracking-mono border border-line text-ink hover:border-ink transition disabled:opacity-50"
            :disabled="busy !== null"
            @click="undo"
          >
            {{ busy === 'revert' ? 'Undoing…' : 'Undo' }}
          </button>
        </template>
        <template v-else>
          <button
            type="button"
            class="px-5 py-2.5 rounded-full text-[11px] font-mono uppercase tracking-mono bg-ink text-bg hover:bg-accent transition disabled:opacity-50"
            :disabled="busy !== null || !proposal!.policy.approved"
            @click="apply"
          >
            {{ busy === 'apply' ? 'Applying…' : 'Apply adjustment' }}
          </button>
          <button
            type="button"
            class="px-4 py-2.5 rounded-full text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink transition disabled:opacity-50"
            :disabled="busy !== null"
            @click="dismiss"
          >
            Keep as planned
          </button>
        </template>
      </div>
      <div v-else-if="status !== 'green'" class="mt-3">
        <button
          type="button"
          class="text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink transition disabled:opacity-50"
          :disabled="busy !== null"
          @click="dismiss"
        >
          Dismiss
        </button>
      </div>
    </div>

    <!-- Undo toast -->
    <Teleport to="body">
      <Transition name="rc-toast">
        <div
          v-if="toast"
          role="status"
          class="fixed left-1/2 -translate-x-1/2 bottom-24 md:bottom-8 z-50 max-w-[calc(100vw-2rem)] flex items-center gap-3 rounded-full bg-ink text-bg pl-4 pr-2 py-2 shadow-hero"
        >
          <span class="text-[12.5px] truncate">{{ toast.text }}</span>
          <button
            type="button"
            class="shrink-0 px-3 py-1 rounded-full text-[11px] font-mono uppercase tracking-mono bg-bg/15 hover:bg-bg/25 transition"
            @click="undo"
          >
            Undo
          </button>
        </div>
      </Transition>
    </Teleport>
  </section>
</template>

<style scoped>
.rc-row-enter-active,
.rc-row-leave-active {
  transition:
    opacity 0.3s ease,
    transform 0.35s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.rc-row-move {
  transition: transform 0.35s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.rc-row-enter-from {
  opacity: 0;
  transform: translateY(8px);
}
.rc-row-leave-to {
  opacity: 0;
  transform: translateY(-8px);
}
.rc-row-leave-active {
  position: absolute;
  left: 0;
  right: 0;
}
.rc-text-enter-active,
.rc-text-leave-active {
  transition:
    opacity 0.16s ease,
    transform 0.16s ease;
}
.rc-text-enter-from {
  opacity: 0;
  transform: translateY(4px);
}
.rc-text-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}
.rc-toast-enter-active,
.rc-toast-leave-active {
  transition:
    opacity 0.25s ease,
    transform 0.25s ease;
}
.rc-toast-enter-from,
.rc-toast-leave-to {
  opacity: 0;
  transform: translate(-50%, 12px);
}
@media (prefers-reduced-motion: reduce) {
  .rc-row-enter-active,
  .rc-row-leave-active,
  .rc-row-move,
  .rc-text-enter-active,
  .rc-text-leave-active,
  .rc-toast-enter-active,
  .rc-toast-leave-active {
    transition: none;
  }
}
</style>

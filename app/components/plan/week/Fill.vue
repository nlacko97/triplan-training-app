<script setup lang="ts">
import { PHASE_LABELS, type ApiPlanWeek } from '~~/shared/schemas/plan'
import type { ApiWeekDraft, WeekDraftSession } from '~~/shared/schemas/weekDraft'

/**
 * Rolling plans: plan the selected week with AI. Shows the outline and a
 * notes box, drafts the week (POST /api/plan/weeks/:n/fill, 1–3 min), then
 * lets the athlete review it session by session and accept (optionally
 * pushing everything to intervals.icu → Garmin) or discard.
 */

const props = defineProps<{
  week: ApiPlanWeek
  /** The week already has sessions: planning replaces them. */
  hasSessions: boolean
  /** The plan can draft weeks in the app (rolling or AI plan). Drafts from Claude show either way. */
  canFill: boolean
  /** Show only a pending draft; the re-plan form waits until asked for (`open`). */
  quiet?: boolean
  /** Start with the re-plan form open. */
  open?: boolean
}>()
const emit = defineEmits<{ accepted: [message: string]; close: [] }>()

const api = useApi()
const { confirm } = useConfirm()

// Each week's draft is cached across navigation: the board shows it at once while it refreshes.
const draftCache = usePageCache<Record<number, ApiWeekDraft | null>>('plan:weekDrafts', () => ({}))
const draft = ref<ApiWeekDraft | null>(draftCache.value[props.week.weekNumber] ?? null)
/** This week's draft has been asked for once (now or earlier): until then a skeleton, not the empty form. */
const draftKnown = ref(props.week.weekNumber in draftCache.value)
watch(draft, (v) => (draftCache.value = { ...draftCache.value, [props.week.weekNumber]: v }))
const context = ref('')
/** "Not right? Re-plan with notes": separate from the original notes and cleared once the new draft lands. */
const replanNotes = ref('')
const replanOpen = ref(false)
const formOpen = ref(!!props.open)
const filling = ref(false)
const elapsed = ref(0)
const busy = ref<null | 'accept' | 'push' | 'discard'>(null)
const error = ref<string | null>(null)
const expanded = ref(new Set<string>())
let timer: ReturnType<typeof setInterval> | null = null

function errorText(e: unknown): string {
  const data = (e as { data?: { statusMessage?: string; message?: string } })?.data
  return data?.statusMessage ?? data?.message ?? (e instanceof Error ? e.message : 'Something went wrong.')
}

async function loadDraft() {
  error.value = null
  expanded.value = new Set()
  const week = props.week.weekNumber
  draftKnown.value = week in draftCache.value
  draft.value = draftCache.value[week] ?? null
  try {
    const res = await api<{ draft: ApiWeekDraft | null }>(`/api/plan/weeks/${week}/draft`)
    if (week !== props.week.weekNumber) return
    draft.value = res.draft
    context.value = res.draft?.context ?? ''
  } catch (e) {
    draft.value = null
    error.value = errorText(e)
  } finally {
    if (week === props.week.weekNumber) draftKnown.value = true
  }
}
onMounted(loadDraft)
watch(() => props.week.weekNumber, loadDraft)
onBeforeUnmount(() => timer && clearInterval(timer))

async function fill(mode: 'plan' | 'replan' = 'plan') {
  if (filling.value) return
  // A re-plan keeps the week's original notes and adds what should change.
  const extra = mode === 'replan' ? replanNotes.value.trim() : ''
  const base = context.value.trim()
  const notes = extra ? (base ? `${base}\n\nChanges to the previous draft: ${extra}` : extra) : base
  filling.value = true
  error.value = null
  elapsed.value = 0
  timer = setInterval(() => elapsed.value++, 1000)
  try {
    draft.value = await api<ApiWeekDraft>(`/api/plan/weeks/${props.week.weekNumber}/fill`, {
      method: 'POST',
      body: { context: notes.slice(0, 4000) || null },
    })
    context.value = draft.value.context ?? notes
    replanNotes.value = ''
    replanOpen.value = false
    formOpen.value = false
  } catch (e) {
    error.value = errorText(e)
  } finally {
    filling.value = false
    if (timer) clearInterval(timer)
    timer = null
  }
}

type AcceptResult = {
  created: unknown[]
  kept: string[]
  pushed: Array<{ sessionKey: string; ok: boolean; message: string | null }>
  warnings: string[]
}

const isEdit = computed(() => draft.value?.summary.kind === 'edit')

async function accept(push: boolean) {
  if (!draft.value || busy.value) return
  if (props.hasSessions && !isEdit.value) {
    const ok = await confirm({
      title: `Replace week ${props.week.weekNumber}?`,
      message: 'The sessions planned for this week are replaced by the draft. Sessions you already logged stay.',
      confirmLabel: 'Replace',
    })
    if (!ok) return
  }
  busy.value = push ? 'push' : 'accept'
  error.value = null
  try {
    const res = await api<AcceptResult>(`/api/plan/drafts/${draft.value.id}/accept`, { method: 'POST', body: { push } })
    const failed = res.pushed.filter((p) => !p.ok)
    const parts = [
      isEdit.value
        ? `Updated ${res.created.map((c) => `“${(c as { title: string }).title}”`).join(', ')}.`
        : `Week ${props.week.weekNumber} is planned (${res.created.length} sessions).`,
    ]
    if (push) {
      parts.push(
        failed.length
          ? `${res.pushed.length - failed.length} pushed; ${failed.length} failed: ${failed[0]!.message}`
          : `All ${res.pushed.length} pushed to intervals.icu.`,
      )
    }
    if (res.kept.length) parts.push(`Kept (already logged): ${res.kept.join(', ')}.`)
    parts.push(...res.warnings)
    draft.value = null
    context.value = ''
    emit('accepted', parts.join(' '))
  } catch (e) {
    error.value = errorText(e)
  } finally {
    busy.value = null
  }
}

async function discard() {
  if (!draft.value || busy.value) return
  busy.value = 'discard'
  try {
    await api(`/api/plan/drafts/${draft.value.id}`, { method: 'DELETE' })
    draft.value = null
  } catch (e) {
    error.value = errorText(e)
  } finally {
    busy.value = null
  }
}

function toggle(key: string) {
  const next = new Set(expanded.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  expanded.value = next
}

const hours = (min: number | null | undefined) => (min ? `${(min / 60).toFixed(1)} h` : '—')
const elapsedLabel = computed(() => `${Math.floor(elapsed.value / 60)}:${String(elapsed.value % 60).padStart(2, '0')}`)
const weekRange = computed(() => {
  const start = new Date(`${props.week.weekStartDate}T00:00:00Z`)
  const end = new Date(start)
  end.setUTCDate(end.getUTCDate() + 6)
  const f = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
  return `${f(start)} – ${f(end)}`
})

/** All seven days of the week, so a rest day shows as "Off" instead of vanishing. */
const days = computed(() => {
  const sessions = draft.value?.sessions ?? []
  const start = new Date(`${props.week.weekStartDate}T00:00:00Z`)
  const out: Array<{ date: string; label: string; sessions: WeekDraftSession[] }> = []
  for (let i = 0; i < 7; i++) {
    const d = new Date(start)
    d.setUTCDate(d.getUTCDate() + i)
    const date = d.toISOString().slice(0, 10)
    const label = d.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', timeZone: 'UTC' })
    out.push({ date, label, sessions: sessions.filter((s) => s.date === date && s.type !== 'rest') })
  }
  // An edit draft only touches some days: show just those.
  return isEdit.value ? out.filter((d) => d.sessions.length) : out
})

// Same scale as the week's Intensity bar (WeekTargets): tempo amber, hard red.
const intentTone = { recovery: 'mute', easy: 'positive', moderate: 'warn', hard: 'accent' } as const
const problemCount = computed(() => draft.value?.sessions.reduce((n, s) => n + s.problems.length, 0) ?? 0)
const showForm = computed(() => props.canFill && !draft.value && (!props.hasSessions || formOpen.value))
</script>

<template>
  <UiSkeleton v-if="!draftKnown && canFill && !quiet" class="h-[150px]" aria-label="Loading this week's draft" />
  <section v-else-if="draft || (canFill && !quiet)" class="bg-card border border-line rounded-card-tight p-5" aria-labelledby="week-fill-title">
    <!-- Header: the outline for this week -->
    <div class="flex items-start justify-between gap-3 flex-wrap">
      <div class="min-w-0">
        <UiMonoLabel class="mb-1">Week {{ week.weekNumber }} · {{ weekRange }}</UiMonoLabel>
        <h2 id="week-fill-title" class="font-display font-extrabold text-[20px] leading-tight tracking-tight flex items-center gap-2 flex-wrap">
          {{ draft ? (isEdit ? 'Proposed change' : 'Draft week') : hasSessions ? 'Re-plan this week' : 'Not planned yet' }}
          <UiChipLabel v-if="draft?.source === 'coach'" tone="accent">From Claude</UiChipLabel>
        </h2>
        <p class="text-[13px] text-mute mt-1 leading-relaxed">
          <span class="text-ink-2 font-medium">{{ PHASE_LABELS[week.phase] }}</span>
          · {{ hours(week.targetMinutes) }}<template v-if="week.focus"> · {{ week.focus }}</template>
        </p>
        <p v-if="week.notes" class="text-[12.5px] text-mute mt-1 leading-relaxed italic">{{ week.notes }}</p>
      </div>
      <button
        v-if="canFill && hasSessions && !draft && !formOpen"
        type="button"
        class="text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink transition px-2 py-1"
        @click="formOpen = true"
      >
        Re-plan with AI →
      </button>
    </div>

    <p v-if="error" class="mt-3 text-[12.5px] font-mono text-warn" role="alert">{{ error }}</p>

    <!-- Form: notes for this week -->
    <div v-if="showForm" class="mt-4">
      <label for="week-fill-context" class="block text-[12.5px] text-ink-2 font-medium mb-1.5">
        Anything the coach should know about this week?
      </label>
      <textarea
        id="week-fill-context"
        v-model="context"
        rows="4"
        maxlength="4000"
        :disabled="filling"
        class="w-full rounded-card-tight border border-line bg-bg px-3 py-2 text-[13px] leading-relaxed text-ink placeholder:text-mute-2 focus-coral disabled:opacity-60"
        placeholder="e.g. Tue + Thu evening sessions are fixed: track 10×1k, swim 3k. Travelling Wed. Knee a bit niggly, no track this week."
      />
      <div class="mt-3 flex items-center gap-3 flex-wrap">
        <button
          type="button"
          class="rounded-full bg-ink text-bg px-5 py-2.5 text-[14px] font-semibold hover:opacity-90 transition focus-coral disabled:opacity-60"
          :disabled="filling"
          @click="fill()"
        >
          {{ filling ? `Planning… ${elapsedLabel}` : `Plan week ${week.weekNumber}` }}
        </button>
        <button
          v-if="hasSessions"
          type="button"
          class="text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink transition"
          :disabled="filling"
          @click="formOpen = false; emit('close')"
        >
          Cancel
        </button>
        <span v-if="filling" class="text-[12px] text-mute">Usually 1–3 minutes. Every workout is checked before you see it.</span>
      </div>
    </div>

    <!-- Draft review -->
    <div v-if="draft" class="mt-4 space-y-4">
      <div
        v-if="draft.summary.trigger === 'sunday'"
        class="rounded-card-tight border border-line border-l-[3px] border-l-accent bg-bg px-3.5 py-3"
        data-testid="sunday-banner"
      >
        <p class="text-[11px] font-mono uppercase tracking-mono text-accent">Drafted Sunday evening from how last week went</p>
        <ul v-if="draft.summary.why?.length" class="mt-1.5 space-y-0.5">
          <li v-for="(w, n) in draft.summary.why" :key="`why${n}`" class="text-[13px] text-ink-2 leading-relaxed">{{ w }}</li>
        </ul>
      </div>
      <p v-if="draft.rationale" class="text-[13px] text-ink-2 leading-relaxed">{{ draft.rationale }}</p>
      <p v-if="draft.context && !isEdit" class="text-[12px] text-mute leading-relaxed">
        <span class="font-mono uppercase tracking-mono text-[11px] text-mute-2 mr-1">Your notes</span>
        <span class="whitespace-pre-line">{{ draft.context }}</span>
      </p>

      <dl v-if="!isEdit" class="grid grid-cols-3 gap-2">
        <div class="rounded-card-tight border border-line px-3 py-2">
          <dt class="text-[10.5px] font-mono uppercase tracking-mono text-mute">Time</dt>
          <dd class="text-[15px] font-semibold tabular-nums">
            {{ hours(draft.summary.minutes) }}
            <span class="text-[11.5px] font-normal text-mute">/ {{ hours(draft.summary.targetMinutes) }}</span>
          </dd>
        </div>
        <div class="rounded-card-tight border border-line px-3 py-2">
          <dt class="text-[10.5px] font-mono uppercase tracking-mono text-mute">Est. load</dt>
          <dd class="text-[15px] font-semibold tabular-nums">{{ draft.summary.estLoad }}</dd>
        </div>
        <div class="rounded-card-tight border border-line px-3 py-2">
          <dt class="text-[10.5px] font-mono uppercase tracking-mono text-mute">Hard days</dt>
          <dd class="text-[15px] font-semibold tabular-nums">{{ draft.summary.hardDays }}</dd>
        </div>
      </dl>

      <ul v-if="draft.summary.issues.length || problemCount" class="space-y-1">
        <li
          v-for="(i, n) in draft.summary.issues"
          :key="`i${n}`"
          class="text-[12.5px] leading-relaxed"
          :class="i.severity === 'hard' ? 'text-warn' : 'text-mute'"
        >
          {{ i.severity === 'hard' ? '⚠' : '·' }} {{ i.message }}
        </li>
        <li v-if="problemCount" class="text-[12.5px] text-warn leading-relaxed">
          ⚠ {{ problemCount }} workout {{ problemCount === 1 ? 'problem' : 'problems' }} left after the automatic check (see the sessions marked below).
        </li>
      </ul>

      <ol class="space-y-3">
        <li v-for="d in days" :key="d.date">
          <div class="text-[11px] font-mono uppercase tracking-mono text-mute mb-1.5">{{ d.label }}</div>
          <div
            v-if="!d.sessions.length"
            class="rounded-card-tight border border-dashed border-line px-3 py-2 text-[12.5px] text-mute flex items-center gap-2"
          >
            <span class="w-1.5 h-1.5 rounded-full bg-mute-2" aria-hidden="true" />
            Off · rest day
          </div>
          <ul v-else class="space-y-1.5">
            <li
              v-for="s in d.sessions"
              :key="s.sessionKey"
              class="rounded-card-tight border border-line overflow-hidden"
              :style="{ borderLeft: `3px solid ${sportColor(s.type)}` }"
            >
              <button
                type="button"
                class="w-full text-left px-3 py-2 flex items-center gap-2.5 hover:bg-bg transition focus-coral"
                :aria-expanded="expanded.has(s.sessionKey)"
                @click="toggle(s.sessionKey)"
              >
                <svg viewBox="0 0 24 24" class="w-4 h-4 shrink-0" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" :style="{ stroke: sportColor(s.type) }" aria-hidden="true">
                  <path :d="sportIcon(s.type)" />
                </svg>
                <span class="min-w-0 flex-1">
                  <span class="block text-[13.5px] font-medium truncate">{{ s.title }}</span>
                  <span class="block text-[11.5px] text-mute">
                    {{ sportLabel(s.type) }} · {{ s.slot.toUpperCase() }} · {{ s.durationMin }}′
                    <template v-if="s.problems.length"> · <span class="text-warn">needs a look</span></template>
                  </span>
                </span>
                <UiChipLabel :tone="intentTone[s.intent]" class="shrink-0">{{ s.intent }}</UiChipLabel>
              </button>
              <div v-if="expanded.has(s.sessionKey)" class="px-3 pb-3 space-y-2 border-t border-line pt-2">
                <p v-if="s.description" class="text-[12.5px] text-ink-2 leading-relaxed">{{ s.description }}</p>
                <pre
                  v-if="s.workoutText"
                  class="text-[12px] font-mono leading-relaxed bg-bg rounded-card-tight px-3 py-2 overflow-x-auto whitespace-pre"
                >{{ s.workoutText }}</pre>
                <ul v-if="s.problems.length" class="space-y-0.5">
                  <li v-for="(p, n) in s.problems" :key="`p${n}`" class="text-[12px] text-warn leading-relaxed">⚠ {{ p.message }}</li>
                </ul>
                <ul v-if="s.fixes.length" class="space-y-0.5">
                  <li v-for="(f, n) in s.fixes" :key="`f${n}`" class="text-[11.5px] text-mute leading-relaxed">Fixed: {{ f.message }}</li>
                </ul>
              </div>
            </li>
          </ul>
        </li>
      </ol>

      <!-- Re-plan with different notes -->
      <details v-if="canFill && !isEdit" class="group" :open="replanOpen" @toggle="replanOpen = ($event.target as HTMLDetailsElement).open">
        <summary class="cursor-pointer text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink transition list-none">
          Not right? Re-plan with notes →
        </summary>
        <div class="mt-2">
          <label for="week-fill-replan" class="sr-only">Notes for the re-plan</label>
          <textarea
            id="week-fill-replan"
            v-model="replanNotes"
            rows="3"
            maxlength="4000"
            :disabled="filling"
            class="w-full rounded-card-tight border border-line bg-bg px-3 py-2 text-[13px] leading-relaxed text-ink placeholder:text-mute-2 focus-coral"
            placeholder="What should change? e.g. move the long run to Saturday, no bike on Tuesday."
          />
          <button
            type="button"
            class="mt-2 rounded-full border border-line px-4 py-2 text-[13px] font-medium hover:bg-bg transition focus-coral disabled:opacity-60"
            :disabled="filling || !!busy || !replanNotes.trim()"
            @click="fill('replan')"
          >
            {{ filling ? `Planning… ${elapsedLabel}` : 'Re-plan' }}
          </button>
        </div>
      </details>

      <div class="flex items-center gap-2 flex-wrap pt-1">
        <button
          type="button"
          class="rounded-full bg-ink text-bg px-5 py-2.5 text-[14px] font-semibold hover:opacity-90 transition focus-coral disabled:opacity-60"
          :disabled="!!busy || filling"
          @click="accept(true)"
        >
          {{ busy === 'push' ? 'Saving + pushing…' : isEdit ? 'Apply & push to Garmin' : 'Accept & push to Garmin' }}
        </button>
        <button
          type="button"
          class="rounded-full border border-line px-4 py-2.5 text-[13.5px] font-medium hover:bg-bg transition focus-coral disabled:opacity-60"
          :disabled="!!busy || filling"
          @click="accept(false)"
        >
          {{ busy === 'accept' ? 'Saving…' : isEdit ? 'Apply' : 'Accept' }}
        </button>
        <button
          type="button"
          class="text-[11px] font-mono uppercase tracking-mono text-mute hover:text-warn transition px-2 py-1 disabled:opacity-60"
          :disabled="!!busy || filling"
          @click="discard"
        >
          Discard
        </button>
      </div>
    </div>
  </section>
</template>

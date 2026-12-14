<script setup lang="ts">
/**
 * /coach — the tool-using coach. It reads the athlete's data through tools,
 * so it works without an app plan (most weeks are agreed in chat and live in
 * the notebook); the plan only adds the context strip and plan-edit cards.
 *
 * Layout:
 *   - Mobile (<md): chat fills viewport; thread list opens as a drawer.
 *   - Desktop (≥md): 280px sticky thread sidebar, chat in the rest. Header,
 *     transcript and composer share one centred `coach-col` so they line up.
 *   - The default app layout supplies the nav rail; we render inside its main
 *     column but override the inner max-width so the chat can use full width.
 */
import type { ApiPlan } from '~~/shared/schemas/plan'
import { localTodayIso } from '~/utils/date'

definePageMeta({ middleware: 'auth' })

const coach = useCoach()
const api = useApi()

const drawerOpen = ref(false)
const route = useRoute()
const { confirm } = useConfirm()

// `/coach?prompt=…` (weekly review, command palette) prefills the composer in
// a fresh thread. Deliberately not auto-sent: following a link must never
// spend an AI call on its own.
const prefill = typeof route.query.prompt === 'string' ? route.query.prompt.slice(0, 2000) : null

// The active plan feeds the context strip (optional: the coach works without one).
// lazy: navigation shows the coach at once; threads and plan fill in.
const planState = useAsyncData('coach-plan', () => api<{ plan: ApiPlan | null }>('/api/plan/active'), { lazy: true })
const plan = computed(() => planState.data.value?.plan ?? null)

// A prompt link always starts a fresh thread: drop whatever thread is still
// active in app state, so the first send creates a new one instead of landing
// in an unrelated conversation.
if (prefill) coach.activeThread.value = null
// Threads live in app state, so a return visit shows them at once; refresh behind.
Promise.all([coach.refreshThreads(), coach.refreshRateLimit()]).then(async () => {
  // Auto-load the most recent thread if any (skipped when prefilling a new one).
  if (!prefill && coach.threads.value.length && !coach.activeThread.value) {
    await coach.loadThread(coach.threads.value[0]!.id)
  }
})

async function selectThread(id: string) {
  drawerOpen.value = false
  await coach.loadThread(id)
}

async function newThread() {
  drawerOpen.value = false
  const t = await coach.createThread()
  await coach.loadThread(t.id)
}

async function deleteThread(id: string) {
  const ok = await confirm({
    title: 'Delete this thread?',
    message: 'Applied actions stay applied — undo them from history first if needed.',
    tone: 'danger',
  })
  if (!ok) return
  await coach.deleteThread(id)
  if (!coach.activeThread.value && coach.threads.value.length) {
    await coach.loadThread(coach.threads.value[0]!.id)
  }
}

async function handleSend(text: string) {
  let threadId = coach.activeThread.value?.thread.id
  if (!threadId) {
    const t = await coach.createThread()
    threadId = t.id
    await coach.loadThread(threadId)
  }
  await coach.sendMessage(threadId!, text)
}

async function startFromPrompt(prompt: string) {
  const t = await coach.createThread(truncateTitle(prompt))
  await coach.loadThread(t.id)
  await coach.sendMessage(t.id, prompt)
}

function truncateTitle(s: string): string {
  const trimmed = s.trim().replace(/\s+/g, ' ')
  return trimmed.length > 48 ? `${trimmed.slice(0, 45)}…` : trimmed
}

/* ─── Context strip data ─── */

const currentWeek = computed(() => {
  const p = plan.value
  if (!p) return null
  const today = localTodayIso()
  // A finished plan has no current week; fall back to week 1 only before it starts.
  if (isPlanFinished(p.weeks, today)) return null
  return findCurrentPlanWeek(p.weeks, today) ?? p.weeks[0] ?? null
})

const sessionsThisWeek = computed(() => {
  if (!plan.value || !currentWeek.value) return null
  return plan.value.sessions.filter((s) => s.weekNumber === currentWeek.value!.weekNumber).length
})

const sessionsCompleted = computed(() => {
  if (!plan.value || !currentWeek.value) return null
  return plan.value.sessions.filter((s) => {
    if (s.weekNumber !== currentWeek.value!.weekNumber) return false
    const log = plan.value!.logs[`${s.sessionKey}:${s.weekNumber}`]
    return log?.status === 'completed'
  }).length
})

const nextRace = computed(() => {
  if (!plan.value || !plan.value.races.length) return null
  const today = localTodayIso()
  const future = plan.value.races.filter((r) => r.raceDate >= today)
  return future[0] ?? plan.value.races[plan.value.races.length - 1] ?? null
})

const nextRaceDaysOut = computed(() => {
  if (!nextRace.value) return null
  const ms =
    new Date(`${nextRace.value.raceDate}T00:00:00Z`).getTime() -
    new Date(`${localTodayIso()}T00:00:00Z`).getTime()
  return Math.round(ms / 86_400_000)
})

const phaseLabel = computed(() =>
  currentWeek.value
    ? currentWeek.value.phase.charAt(0).toUpperCase() + currentWeek.value.phase.slice(1)
    : null,
)

/* ─── Composer disabled state ─── */
const composerDisabled = computed(() => {
  if (coach.rateLimit.value && !coach.rateLimit.value.bypassed && coach.rateLimit.value.remaining <= 0) return true
  return false
})

const composerDisabledReason = computed(() => {
  if (coach.rateLimit.value && !coach.rateLimit.value.bypassed && coach.rateLimit.value.remaining <= 0) {
    return `Daily limit reached · resets ${new Date(coach.rateLimit.value.resetAt).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}`
  }
  return null
})

const rateLimitLabel = computed(() => {
  const r = coach.rateLimit.value
  if (!r) return null
  if (r.bypassed) return 'Unlimited'
  return `${r.used} of ${r.limit} today`
})
</script>

<template>
  <!-- The page uses a fixed left sidebar + scrollable chat column. We DO NOT
       want the default layout's max-w-mobile/desktop wrapper to constrain
       chat width on desktop, so we break out with a negative margin trick. -->
  <div class="flex md:-mx-6 md:-mb-8 h-[calc(100dvh-9rem)] md:h-dvh">
    <CoachThreadSidebar
      :threads="coach.threads.value"
      :active-id="coach.activeThread.value?.thread.id ?? null"
      :open="drawerOpen"
      @select="selectThread"
      @create="newThread"
      @close="drawerOpen = false"
      @delete="deleteThread"
    />

    <!-- Main chat column -->
    <section class="flex-1 min-w-0 min-h-0 flex flex-col">
      <!-- Header -->
      <header class="coach-col pt-3 pb-3">
        <div class="flex items-center justify-between gap-3 mb-3">
          <div class="flex items-center gap-3 min-w-0">
            <button
              type="button"
              class="md:hidden p-2 -ml-2 text-mute hover:text-ink"
              aria-label="Open thread list"
              @click="drawerOpen = true"
            >
              <svg viewBox="0 0 24 24" class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
                <path d="M3 6h18M3 12h18M3 18h18" />
              </svg>
            </button>
            <div class="min-w-0">
              <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-0.5">
                TriPlan / Coach
              </div>
              <h1 class="font-display font-extrabold text-[24px] md:text-[30px] leading-[1] tracking-tight truncate">
                {{ coach.activeThread.value?.thread.title ?? 'Coach' }}
              </h1>
            </div>
          </div>
          <div v-if="rateLimitLabel" class="text-[11px] font-mono uppercase tracking-mono text-mute-2 shrink-0">
            {{ rateLimitLabel }}
          </div>
        </div>

        <CoachContextStrip
          v-if="plan && currentWeek"
          :week-number="currentWeek?.weekNumber ?? null"
          :phase="phaseLabel"
          :sessions-this-week="sessionsThisWeek"
          :sessions-completed="sessionsCompleted"
          :next-race-name="nextRace?.name ?? null"
          :next-race-days-out="nextRaceDaysOut"
        />
      </header>

      <!-- Garmin-primary athletes without AI consent (Garmin agreement §15.10); renders nothing otherwise. -->
      <div class="coach-col">
        <SettingsGarminAiConsent variant="prompt" class="mb-3" @change="coach.error.value = null" />
      </div>

      <p v-if="coach.error.value" class="coach-col mb-3 bg-card border border-warn/30 px-4 py-3 rounded-card-tight text-[12.5px] font-mono text-warn">
        {{ coach.error.value }}
      </p>

      <!-- Empty (no thread yet) -->
      <div
        v-if="!coach.activeThread.value"
        class="no-scrollbar flex-1 overflow-y-auto"
      >
        <div class="coach-col py-6">
          <CoachEmptyState @start="startFromPrompt" />
        </div>
      </div>

      <!-- Active thread -->
      <CoachChatTranscript
        v-else
        :messages="coach.activeThread.value.messages"
        :busy="coach.sending.value"
        :pending-apply="coach.pendingApply.value"
        :streaming="coach.streaming.value"
        @apply="coach.applyAction"
        @revert="coach.revertAction"
        @dismiss="coach.dismissAction"
        @follow-up="(t) => handleSend(t)"
      />

      <!-- Composer -->
      <div class="coach-col pt-2 pb-3 md:pb-6">
        <CoachComposer
          :busy="coach.sending.value"
          :disabled="composerDisabled"
          :disabled-reason="composerDisabledReason"
          :show-quick-prompts="!coach.activeThread.value || coach.activeThread.value.messages.length === 0"
          :initial-draft="prefill"
          @submit="handleSend"
        />
      </div>
    </section>
  </div>
</template>

<style scoped>
.no-scrollbar {
  scrollbar-width: none;
}
.no-scrollbar::-webkit-scrollbar {
  display: none;
}
.coach-col {
  width: 100%;
  max-width: 48rem;
  margin-inline: auto;
  padding-inline: 0.75rem;
}
@media (min-width: 768px) {
  .coach-col {
    padding-inline: 1.5rem;
  }
}
</style>

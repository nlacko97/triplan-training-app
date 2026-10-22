<script setup lang="ts">
/**
 * /coach — AI tactician page.
 *
 * Layout:
 *   - Mobile (<md): chat fills viewport; thread list opens as a drawer.
 *   - Desktop (≥md): fixed 280px left thread sidebar, chat in the rest.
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

// We need the active plan for the context strip + a "no plan" empty state.
const planState = await useAsyncData('coach-plan', () =>
  api<{ plan: ApiPlan | null }>('/api/plan/active'),
)
const plan = computed(() => planState.data.value?.plan ?? null)

await coach.refreshThreads()
await coach.refreshRateLimit()

// Auto-load the most recent thread if any (skipped when prefilling a new one).
if (!prefill && coach.threads.value.length && !coach.activeThread.value) {
  await coach.loadThread(coach.threads.value[0]!.id)
}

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
  if (!plan.value) return true
  if (coach.rateLimit.value && !coach.rateLimit.value.bypassed && coach.rateLimit.value.remaining <= 0) return true
  return false
})

const composerDisabledReason = computed(() => {
  if (!plan.value) return 'Generate a plan first — coach needs your training calendar.'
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
  <div class="flex md:-mx-6 md:-mt-0 -mt-1 min-h-[calc(100dvh-12rem)] md:min-h-[calc(100dvh-2rem)]">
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
    <section class="flex-1 min-w-0 flex flex-col">
      <!-- Header -->
      <header class="pt-3 pb-4 px-3 md:px-6">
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
          v-if="plan"
          :week-number="currentWeek?.weekNumber ?? null"
          :phase="phaseLabel"
          :sessions-this-week="sessionsThisWeek"
          :sessions-completed="sessionsCompleted"
          :next-race-name="nextRace?.name ?? null"
          :next-race-days-out="nextRaceDaysOut"
        />
      </header>

      <p v-if="coach.error.value" class="mx-3 md:mx-6 mb-3 bg-card border border-warn/30 px-4 py-3 rounded-card-tight text-[12.5px] font-mono text-warn">
        {{ coach.error.value }}
      </p>

      <!-- Empty (no plan at all) -->
      <div
        v-if="!plan"
        class="flex-1 flex items-center justify-center px-4 md:px-6 py-10"
      >
        <div class="bg-card border border-line rounded-card-tight px-6 py-8 max-w-[460px] text-center">
          <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-2">No active plan</div>
          <div class="font-display font-extrabold text-[22px] leading-tight mb-2 tracking-tight">
            The coach needs your plan.
          </div>
          <p class="text-[13px] text-mute leading-relaxed mb-5">
            Generate a training plan first — the coach reads your weekly
            schedule, fitness, and race calendar to give grounded advice.
          </p>
          <NuxtLink
            to="/plan"
            class="inline-block px-5 py-2.5 rounded-card-tight bg-ink text-bg text-[13px] font-medium hover:bg-ink-2 transition"
          >
            Go to plan generator
          </NuxtLink>
        </div>
      </div>

      <!-- Empty (no thread yet) -->
      <div
        v-else-if="!coach.activeThread.value"
        class="flex-1 overflow-y-auto px-3 md:px-6 py-6"
      >
        <CoachEmptyState @start="startFromPrompt" />
      </div>

      <!-- Active thread -->
      <CoachChatTranscript
        v-else
        :messages="coach.activeThread.value.messages"
        :busy="coach.sending.value"
        :pending-apply="coach.pendingApply.value"
        @apply="coach.applyAction"
        @revert="coach.revertAction"
        @dismiss="coach.dismissAction"
        @follow-up="(t) => handleSend(t)"
      />

      <!-- Composer -->
      <div v-if="plan" class="px-3 md:px-6 pt-2 pb-4 md:pb-6 border-t border-line bg-bg">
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

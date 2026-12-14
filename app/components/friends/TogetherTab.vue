<script setup lang="ts">
import { errorText, useFriendsList, useSharedSessions } from './data'
import { firstName } from './format'
import type { ApiSharedSession } from '~~/shared/friends'

/** Upcoming shared sessions, invites waiting on me, and the "New session" sheet. */
const route = useRoute()
const api = useApi()
const { confirm } = useConfirm()
const { data, status, refresh } = useSharedSessions()
const { data: friends } = useFriendsList()
const loading = computed(() => !data.value && (status.value === 'idle' || status.value === 'pending'))
const error = ref<string | null>(null)
const busy = ref<number | null>(null)
/** Messages after an accept / create (plan-rule and absolute-target warnings). */
const notices = ref<Record<number, string[]>>({})
const banner = ref<string | null>(null)

const sheetOpen = ref(false)
onMounted(() => {
  if (route.query.new === '1') sheetOpen.value = true
})

async function respond(s: ApiSharedSession, accept: boolean) {
  busy.value = s.id
  error.value = null
  try {
    const res = await api<{ warnings: string[]; planSessionId: number | null }>(`/api/friends/sessions/${s.id}/respond`, {
      method: 'POST',
      body: { accept },
    })
    if (accept) {
      notices.value = { ...notices.value, [s.id]: res.planSessionId ? ['Added to your plan.', ...res.warnings] : ['You’re in.', ...res.warnings] }
    }
    await Promise.all([refresh(), refreshNuxtData('friends-summary')])
  } catch (e) {
    error.value = errorText(e, 'Couldn’t answer the invite.')
  } finally {
    busy.value = null
  }
}

async function cancel(s: ApiSharedSession) {
  const ok = await confirm({
    title: `Cancel “${s.title}”?`,
    message: 'It comes out of everyone’s plan. Anyone who already logged it keeps it.',
    confirmLabel: 'Cancel session',
    tone: 'danger',
  })
  if (!ok) return
  busy.value = s.id
  try {
    await api(`/api/friends/sessions/${s.id}`, { method: 'DELETE' })
    await refresh()
  } catch (e) {
    error.value = errorText(e, 'Couldn’t cancel.')
  } finally {
    busy.value = null
  }
}

async function leave(s: ApiSharedSession) {
  if (await confirm({ title: `Leave “${s.title}”?`, message: 'It comes out of your plan.', confirmLabel: 'Leave', tone: 'danger' })) {
    await respond(s, false)
  }
}

function onCreated(p: { session: ApiSharedSession; warnings: string[] }) {
  sheetOpen.value = false
  banner.value = `Invite sent to ${p.session.participants.filter((x) => !x.isOwner).map((x) => firstName(x.name)).join(', ')}.`
  notices.value = { ...notices.value, [p.session.id]: p.warnings }
  refresh()
}

const hasFriends = computed(() => (friends.value?.friends.length ?? 0) > 0)
const upcoming = computed(() => data.value?.upcoming ?? [])
const invites = computed(() => data.value?.invites ?? [])
</script>

<template>
  <div class="space-y-5">
    <div class="flex items-center justify-between gap-3 flex-wrap">
      <p class="text-[13px] text-mute max-w-[46ch] leading-relaxed">
        One workout in % of threshold lands in each plan with <em class="not-italic font-medium text-ink">their own</em> paces and power.
      </p>
      <button
        type="button"
        class="rounded-full bg-ink text-bg px-5 py-2.5 text-[13px] font-medium hover:opacity-90 focus-coral"
        @click="sheetOpen = true"
      >
        + New session
      </button>
    </div>

    <p v-if="banner" class="card-tight p-3.5 text-[13px] bg-positive-soft text-positive border-transparent" role="status">{{ banner }}</p>
    <p v-if="error" class="text-[12.5px] font-mono text-warn" role="alert">{{ error }}</p>

    <div v-if="loading" class="space-y-3" aria-busy="true" aria-label="Loading sessions">
      <UiSkeleton v-for="n in 2" :key="n" :tight="false" class="h-28" />
    </div>

    <template v-else>
      <section v-if="invites.length" aria-labelledby="inv-h">
        <h2 id="inv-h" class="px-1 mb-2 text-[11px] font-mono uppercase tracking-mono text-accent">Invitations</h2>
        <ul class="space-y-3">
          <li v-for="s in invites" :key="s.id" class="card p-4 border-accent/40">
            <FriendsSessionBody :session="s" />
            <div class="mt-3 flex gap-2">
              <button
                type="button"
                class="rounded-full bg-ink text-bg px-5 py-2 text-[13px] font-medium disabled:opacity-50 focus-coral"
                :disabled="busy === s.id"
                @click="respond(s, true)"
              >
                {{ busy === s.id ? 'Adding…' : 'Accept' }}
              </button>
              <button
                type="button"
                class="rounded-full border border-line px-4 py-2 text-[13px] hover:border-ink disabled:opacity-50 focus-coral"
                :disabled="busy === s.id"
                @click="respond(s, false)"
              >
                Decline
              </button>
            </div>
          </li>
        </ul>
      </section>

      <section aria-labelledby="up-h">
        <h2 id="up-h" class="px-1 mb-2 text-[11px] font-mono uppercase tracking-mono text-mute-2">Coming up</h2>
        <ul v-if="upcoming.length" class="space-y-3 stagger">
          <li v-for="s in upcoming" :key="s.id" class="card p-4">
            <FriendsSessionBody :session="s" />
            <ul v-if="notices[s.id]?.length" class="mt-3 space-y-1">
              <li v-for="(n, i) in notices[s.id]" :key="i" class="text-[12.5px] leading-snug" :class="i === 0 && /^(Added|You)/.test(n) ? 'text-positive' : 'text-warn'">
                {{ n }}
              </li>
            </ul>
            <div class="mt-3">
              <button
                v-if="s.iAmOwner"
                type="button"
                class="rounded-full border border-line px-3.5 py-1.5 text-[12px] text-danger hover:border-danger focus-coral"
                :disabled="busy === s.id"
                @click="cancel(s)"
              >
                Cancel session
              </button>
              <button
                v-else
                type="button"
                class="rounded-full border border-line px-3.5 py-1.5 text-[12px] hover:border-ink focus-coral"
                :disabled="busy === s.id"
                @click="leave(s)"
              >
                Can't make it
              </button>
            </div>
          </li>
        </ul>
        <div v-else class="card-tight p-5 text-[13.5px] text-mute leading-relaxed">
          <p class="font-medium text-ink mb-1">Nothing planned together yet.</p>
          <template v-if="hasFriends">Pick a friend and a workout; it drops into both plans with each athlete's own targets.</template>
          <template v-else>
            Add a friend first: share your invite link on the <NuxtLink to="/friends" class="underline underline-offset-2 text-ink">Timeline</NuxtLink> tab.
          </template>
        </div>
      </section>
    </template>

    <FriendsNewSessionSheet :open="sheetOpen" @close="sheetOpen = false" @created="onCreated" />
  </div>
</template>

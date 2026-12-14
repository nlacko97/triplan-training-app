<script setup lang="ts">
import { errorText } from '~/components/friends/data'
import type { ApiInviteInfo } from '~~/shared/friends'

/**
 * /invite/<code>. Public when logged out: who invited you, then Sign up /
 * Log in (both come back here via `next`). Logged in: one button that makes
 * you friends, then /friends. Only the inviter's first name and avatar are
 * ever shown here.
 */
const route = useRoute()
const user = useCurrentUser()
const api = useApi()
const code = computed(() => String(route.params.code))
// Always the focused, nav-free card (visitors and signed-in users alike).
definePageMeta({ layout: 'auth' })
useHead({ title: 'Train together · TriPlan', meta: [{ name: 'robots', content: 'noindex' }] })

// lazy: an in-app visit shows the card at once; a shared link is still server-rendered with the data.
const { data: info, status } = await useAsyncData(
  `invite-${code.value}`,
  () => api<ApiInviteInfo>(`/api/friends/invites/${encodeURIComponent(code.value)}`),
  { lazy: true },
)
const next = computed(() => `/invite/${code.value}`)
const loggedIn = computed(() => !!user.value)

const busy = ref(false)
const error = ref<string | null>(null)
async function accept() {
  if (busy.value) return
  busy.value = true
  error.value = null
  try {
    await api(`/api/friends/invites/${encodeURIComponent(code.value)}/redeem`, { method: 'POST' })
    await navigateTo('/friends?tab=friends')
  } catch (e) {
    error.value = errorText(e, 'Couldn’t accept this invite.')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div>
    <div class="card-raised p-6 md:p-7 text-center">
      <div v-if="!info && status !== 'error'" class="space-y-4 py-2" role="status" aria-label="Loading invite">
        <UiSkeleton class="mx-auto h-[72px] w-[144px] !rounded-full" />
        <UiSkeleton class="mx-auto h-8 w-2/3" />
        <UiSkeleton :lines="2" />
      </div>
      <template v-else-if="status === 'error' || !info?.valid">
        <UiMonoLabel class="mb-2">Invite</UiMonoLabel>
        <h1 class="font-display font-extrabold text-[28px] leading-tight">This link isn't working.</h1>
        <p class="mt-2 text-[14px] text-mute leading-relaxed">
          It may have expired (links last 14 days) or been used already. Ask your friend for a fresh one.
        </p>
        <NuxtLink :to="loggedIn ? '/friends' : '/login'" class="mt-5 inline-block rounded-full bg-ink text-bg px-6 py-3 text-[14px] font-medium focus-coral">
          {{ loggedIn ? 'Go to Friends' : 'Log in' }}
        </NuxtLink>
      </template>

      <template v-else>
        <div class="flex items-center justify-center mb-5" aria-hidden="true">
          <UiUserAvatar :size="72" :name="info.inviter!.firstName" :image="info.inviter!.image" class="ring-4 ring-surface" />
          <UiUserAvatar v-if="loggedIn" :size="72" class="-ml-4 ring-4 ring-surface" />
          <span v-else class="-ml-4 w-[72px] h-[72px] rounded-full border-2 border-dashed border-line flex items-center justify-center text-mute-2">
            <svg viewBox="0 0 24 24" class="w-6 h-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14" /></svg>
          </span>
        </div>

        <template v-if="info.relation === 'self'">
          <h1 class="font-display font-extrabold text-[28px] leading-tight">This is your own invite link.</h1>
          <p class="mt-2 text-[14px] text-mute">Send it to a training partner. When they open it, you're friends.</p>
          <NuxtLink to="/friends" class="mt-5 inline-block rounded-full bg-ink text-bg px-6 py-3 text-[14px] font-medium">Back to Friends</NuxtLink>
        </template>

        <template v-else-if="info.relation === 'friends'">
          <h1 class="font-display font-extrabold text-[28px] leading-tight">You and {{ info.inviter!.firstName }} are already friends.</h1>
          <NuxtLink to="/friends" class="mt-5 inline-block rounded-full bg-ink text-bg px-6 py-3 text-[14px] font-medium">Open Friends</NuxtLink>
        </template>

        <template v-else>
          <UiMonoLabel class="mb-2">Invitation</UiMonoLabel>
          <h1 class="font-display font-extrabold text-[30px] md:text-[34px] leading-[1.02] tracking-tight">
            {{ info.inviter!.firstName }} invited you to train together on TriPlan
          </h1>
          <p class="mt-3 text-[14px] text-mute leading-relaxed max-w-[38ch] mx-auto">
            See each other's sessions, react to each other's training, and plan the same workout with
            <span class="text-ink font-medium">your own paces and power</span>.
          </p>

          <template v-if="loggedIn">
            <button
              type="button"
              class="mt-6 w-full rounded-full bg-accent text-white px-6 py-3.5 text-[15px] font-medium disabled:opacity-60 active:scale-[0.99] transition focus-coral"
              :disabled="busy"
              @click="accept"
            >
              {{ busy ? 'Adding…' : `Add ${info.inviter!.firstName} as a friend` }}
            </button>
            <p v-if="error" class="mt-3 text-[12.5px] font-mono text-warn" role="alert">{{ error }}</p>
          </template>
          <div v-else class="mt-6 grid gap-2.5">
            <NuxtLink
              :to="{ path: '/register', query: { next } }"
              class="rounded-full bg-accent text-white px-6 py-3.5 text-[15px] font-medium focus-coral"
            >
              Sign up
            </NuxtLink>
            <NuxtLink
              :to="{ path: '/login', query: { next } }"
              class="rounded-full border border-line px-6 py-3 text-[14px] font-medium hover:border-ink transition focus-coral"
            >
              I already have an account · Log in
            </NuxtLink>
          </div>

          <p class="mt-5 text-[11px] font-mono uppercase tracking-mono text-mute-2">
            Friends never see your health data, notes or plan
          </p>
        </template>
      </template>
    </div>
  </div>
</template>

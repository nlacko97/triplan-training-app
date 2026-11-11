<script setup lang="ts">
import { errorText } from './data'
import type { ApiInvite } from '~~/shared/friends'

/**
 * "Invite a training partner". `hero` is the empty state every new user lands
 * on (zero friends): one big copy-link button. `card` is the compact version
 * on the Friends tab. A link without an email works for anyone who already
 * has an account; with an email it also lets that address sign up.
 */
const props = withDefaults(defineProps<{ variant?: 'hero' | 'card' }>(), { variant: 'card' })
const emit = defineEmits<{ created: [] }>()

const api = useApi()
const user = useCurrentUser()
const invite = ref<ApiInvite | null>(null)
const busy = ref(false)
const copied = ref(false)
const error = ref<string | null>(null)
const showEmail = ref(false)
const email = ref('')
const emailInvite = ref<{ url: string; email: string } | null>(null)
let copiedTimer: ReturnType<typeof setTimeout> | undefined

async function ensureInvite(): Promise<ApiInvite> {
  if (invite.value) return invite.value
  invite.value = await api<ApiInvite>('/api/friends/invites', { method: 'POST', body: {} })
  emit('created')
  return invite.value
}

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

async function onCopy() {
  if (busy.value) return
  busy.value = true
  error.value = null
  try {
    const inv = await ensureInvite()
    const ok = await copy(inv.url)
    if (!ok) error.value = 'Couldn’t copy automatically. Select the link below and copy it.'
    copied.value = ok
    clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => (copied.value = false), 2400)
  } catch (e) {
    error.value = errorText(e, 'Couldn’t create the link. Try again.')
  } finally {
    busy.value = false
  }
}

const canShare = computed(() => import.meta.client && typeof navigator !== 'undefined' && 'share' in navigator)
async function onShare() {
  try {
    const inv = await ensureInvite()
    await navigator.share({
      title: 'Train with me on TriPlan',
      text: `${user.value?.name?.split(' ')[0] ?? 'A friend'} invited you to train together on TriPlan.`,
      url: inv.url,
    })
  } catch {
    /* dismissed */
  }
}

async function onEmail() {
  if (busy.value || !email.value.trim()) return
  busy.value = true
  error.value = null
  try {
    const inv = await api<ApiInvite>('/api/friends/invites', { method: 'POST', body: { email: email.value.trim() } })
    emailInvite.value = { url: inv.url, email: email.value.trim() }
    await copy(inv.url)
    email.value = ''
    emit('created')
  } catch (e) {
    error.value = errorText(e, 'Enter a valid email address.')
  } finally {
    busy.value = false
  }
}

onBeforeUnmount(() => clearTimeout(copiedTimer))
const hero = computed(() => props.variant === 'hero')
</script>

<template>
  <section
    :class="hero ? 'bg-ink text-bg rounded-card p-6 md:p-8 relative overflow-hidden' : 'card p-5'"
    aria-labelledby="invite-h"
  >
    <!-- hero: two overlapping discs, you and an empty seat -->
    <div v-if="hero" class="flex items-center mb-6" aria-hidden="true">
      <UiUserAvatar :size="56" class="ring-4 !ring-ink" />
      <span
        class="-ml-3 w-14 h-14 rounded-full border-2 border-dashed border-bg/50 flex items-center justify-center text-bg/80"
      >
        <svg viewBox="0 0 24 24" class="w-6 h-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14" /></svg>
      </span>
      <span class="-ml-3 w-14 h-14 rounded-full border border-dashed border-bg/25" />
    </div>

    <UiMonoLabel v-if="!hero" class="mb-2">Invite</UiMonoLabel>
    <h2
      id="invite-h"
      class="font-display font-extrabold tracking-tight leading-[0.95]"
      :class="hero ? 'text-[34px] md:text-[44px] max-w-[18ch]' : 'text-[22px]'"
    >
      {{ hero ? 'Train better with a partner.' : 'Invite a training partner' }}
    </h2>
    <p :class="hero ? 'text-bg/75 text-[15px] mt-3 max-w-[46ch]' : 'text-mute text-[13px] mt-1.5'" class="leading-relaxed">
      See each other's sessions, react to each other's training, and plan the same workout with
      <span class="font-medium">your own paces and power</span>. You decide what each friend sees.
    </p>

    <div class="mt-5 flex flex-wrap items-center gap-2.5">
      <button
        type="button"
        class="inline-flex items-center gap-2 rounded-full bg-accent text-white font-medium transition active:scale-[0.98] disabled:opacity-60 focus-coral"
        :class="hero ? 'px-6 py-3.5 text-[15px]' : 'px-4 py-2.5 text-[13px]'"
        :disabled="busy"
        @click="onCopy"
      >
        <svg v-if="!copied" viewBox="0 0 24 24" class="w-[18px] h-[18px]" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></svg>
        <svg v-else viewBox="0 0 24 24" class="w-[18px] h-[18px]" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
        {{ copied ? 'Link copied' : 'Copy invite link' }}
      </button>
      <button
        v-if="canShare"
        type="button"
        class="rounded-full border px-4 py-2.5 text-[13px] font-medium transition focus-coral"
        :class="hero ? 'border-bg/30 hover:border-bg' : 'border-line hover:border-ink'"
        @click="onShare"
      >
        Share…
      </button>
      <button
        type="button"
        class="rounded-full px-3 py-2.5 text-[12px] font-mono uppercase tracking-mono transition focus-coral"
        :class="hero ? 'text-bg/70 hover:text-bg' : 'text-mute hover:text-ink'"
        :aria-expanded="showEmail"
        @click="showEmail = !showEmail"
      >
        Or invite by email
      </button>
    </div>

    <p v-if="copied" class="sr-only" role="status">Invite link copied to the clipboard</p>

    <div v-if="invite" class="mt-3">
      <label class="sr-only" for="invite-url">Your invite link</label>
      <input
        id="invite-url"
        :value="invite.url"
        readonly
        class="w-full rounded-card-tight border px-3 py-2 text-[12px] font-mono bg-transparent focus:outline-none"
        :class="hero ? 'border-bg/25 text-bg/80 focus:border-bg' : 'border-line text-mute focus:border-ink'"
        @focus="($event.target as HTMLInputElement).select()"
      />
    </div>

    <form v-if="showEmail" class="mt-3 flex gap-2" @submit.prevent="onEmail">
      <label class="sr-only" for="invite-email">Friend's email</label>
      <input
        id="invite-email"
        v-model="email"
        type="email"
        placeholder="friend@example.com"
        autocomplete="off"
        class="min-w-0 flex-1 rounded-full border px-4 py-2.5 text-[13px] bg-transparent focus:outline-none"
        :class="hero ? 'border-bg/30 placeholder:text-bg/40 focus:border-bg' : 'border-line focus:border-ink'"
      />
      <button
        type="submit"
        class="rounded-full px-4 py-2.5 text-[13px] font-medium disabled:opacity-50 focus-coral"
        :class="hero ? 'bg-bg text-ink' : 'bg-ink text-bg'"
        :disabled="busy || !email.trim()"
      >
        Create link
      </button>
    </form>
    <p v-if="emailInvite" class="mt-2 text-[12.5px] leading-relaxed" :class="hero ? 'text-bg/80' : 'text-mute'" role="status">
      Link for <strong>{{ emailInvite.email }}</strong> copied. Send it to them: it also lets that address sign up, and it works once.
    </p>
    <p v-if="error" class="mt-2 text-[12.5px] font-mono" :class="hero ? 'text-bg' : 'text-warn'" role="alert">{{ error }}</p>

    <p class="mt-4 text-[11px] font-mono uppercase tracking-mono" :class="hero ? 'text-bg/55' : 'text-mute-2'">
      Link works for 14 days · friends never see your health data or notes
    </p>
  </section>
</template>

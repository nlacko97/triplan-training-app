<script setup lang="ts">
import { authClient } from '~/lib/auth-client'
import { refreshCurrentUser } from '~/composables/useCurrentUser'

definePageMeta({ layout: 'auth' })

// Where to go after sign-up (e.g. back to /invite/<code>). Same-site paths only.
const route = useRoute()
const next = computed(() => {
  const n = route.query.next
  return typeof n === 'string' && n.startsWith('/') && !n.startsWith('//') ? n : null
})

const name = ref('')
const email = ref('')
const password = ref('')
const error = ref<string | null>(null)
const loading = ref(false)

async function onSubmit() {
  if (loading.value) return
  error.value = null
  loading.value = true
  const { error: err } = await authClient.signUp.email({
    name: name.value,
    email: email.value,
    password: password.value,
  })
  loading.value = false
  if (err) {
    error.value = err.message ?? 'Sign-up failed.'
    return
  }
  await refreshCurrentUser()
  await navigateTo(next.value ?? '/')
}
const googleAuth = useRuntimeConfig().public.googleAuth

async function signUpWithGoogle() {
  error.value = null
  const { error: err } = await authClient.signIn.social({ provider: 'google', callbackURL: next.value ?? '/onboarding' })
  if (err) error.value = err.message ?? 'Google sign-up failed.'
}
</script>

<template>
  <div class="card p-6">
    <UiMonoLabel class="mb-2">Create account</UiMonoLabel>
    <h1 class="font-display font-extrabold text-3xl leading-tight mb-6">
      Let's build your plan.
    </h1>

    <form class="space-y-3" @submit.prevent="onSubmit">
      <label class="block">
        <UiMonoLabel class="mb-1.5">Name</UiMonoLabel>
        <input
          v-model="name"
          type="text"
          required
          autocomplete="name"
          class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm focus:outline-none focus:border-ink"
        />
      </label>
      <label class="block">
        <UiMonoLabel class="mb-1.5">Email</UiMonoLabel>
        <input
          v-model="email"
          type="email"
          required
          autocomplete="email"
          class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm focus:outline-none focus:border-ink"
        />
      </label>
      <label class="block">
        <UiMonoLabel class="mb-1.5">Password</UiMonoLabel>
        <input
          v-model="password"
          type="password"
          required
          minlength="8"
          autocomplete="new-password"
          class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm focus:outline-none focus:border-ink"
        />
        <p class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mt-1.5">
          Minimum 8 characters.
        </p>
      </label>

      <p v-if="error" class="text-[12.5px] text-warn font-mono">{{ error }}</p>

      <button
        type="submit"
        :disabled="loading"
        class="w-full py-3.5 rounded-card-tight font-medium text-sm bg-ink text-bg disabled:opacity-50"
      >
        {{ loading ? 'Creating…' : 'Create account' }}
      </button>
    </form>

    <template v-if="googleAuth">
      <div class="my-5 flex items-center gap-3 text-[11px] font-mono uppercase tracking-mono text-mute-2">
        <span class="flex-1 h-px bg-line" />
        or
        <span class="flex-1 h-px bg-line" />
      </div>
      <button
        type="button"
        class="w-full py-3 rounded-card-tight font-medium text-sm border border-line hover:bg-bg"
        @click="signUpWithGoogle"
      >
        Continue with Google
      </button>
    </template>

    <p class="mt-5 text-[11.5px] text-mute text-center leading-relaxed">
      By creating an account you agree to the
      <NuxtLink to="/terms" class="underline underline-offset-2">terms</NuxtLink>
      and the
      <NuxtLink to="/privacy" class="underline underline-offset-2">privacy policy</NuxtLink>.
    </p>

    <p class="mt-3 text-[12.5px] text-mute text-center">
      Already have one?
      <NuxtLink :to="next ? { path: '/login', query: { next } } : '/login'" class="text-ink font-medium underline-offset-2 hover:underline">
        Sign in
      </NuxtLink>
    </p>
  </div>
</template>

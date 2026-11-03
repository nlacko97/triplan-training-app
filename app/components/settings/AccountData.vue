<script setup lang="ts">
/**
 * "Your data": download everything as JSON, or delete the account. Deletion
 * needs the confirm dialog and then typing DELETE, and cannot be undone.
 */
import { refreshCurrentUser } from '~/composables/useCurrentUser'

const { confirm } = useConfirm()
const typed = ref('')
const asking = ref(false)
const deleting = ref(false)
const error = ref<string | null>(null)

async function startDelete() {
  const ok = await confirm({
    title: 'Delete your account?',
    message: 'Every activity, plan, note and coach conversation will be deleted. This cannot be undone.',
    confirmLabel: 'Continue',
    tone: 'danger',
  })
  if (ok) asking.value = true
}

async function reallyDelete() {
  if (typed.value !== 'DELETE' || deleting.value) return
  error.value = null
  deleting.value = true
  try {
    await $fetch('/api/account/delete', { method: 'POST', body: { confirm: 'DELETE' } })
    await refreshCurrentUser().catch(() => null)
    await navigateTo('/login')
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : 'Delete failed.'
    deleting.value = false
  }
}
</script>

<template>
  <section class="mt-10 pt-8 border-t border-line">
    <UiMonoLabel class="mb-2">Your data</UiMonoLabel>
    <p class="text-sm text-mute max-w-prose">
      Download a JSON file with everything TriPlan holds about you, or delete your account and all its data.
      <NuxtLink to="/privacy" class="underline underline-offset-2">Privacy policy</NuxtLink>
    </p>
    <div class="mt-4 flex flex-wrap gap-3">
      <a href="/api/account/export" download class="px-4 py-2.5 rounded-card-tight border border-line text-sm font-medium hover:border-ink">
        Download my data
      </a>
      <button
        v-if="!asking"
        type="button"
        class="px-4 py-2.5 rounded-card-tight border border-danger/40 text-danger text-sm font-medium hover:bg-danger-soft"
        @click="startDelete"
      >
        Delete account
      </button>
    </div>

    <form v-if="asking" class="mt-4 p-4 rounded-card-tight border border-danger/40 bg-danger-soft max-w-md" @submit.prevent="reallyDelete">
      <label class="block text-sm">
        Type <strong class="font-mono">DELETE</strong> to permanently delete your account.
        <input
          v-model="typed"
          type="text"
          autocomplete="off"
          class="mt-2 w-full bg-surface border border-line rounded-card-tight px-3 py-2.5 text-sm font-mono focus:outline-none focus:border-danger"
        />
      </label>
      <div class="mt-3 flex gap-3">
        <button
          type="submit"
          :disabled="typed !== 'DELETE' || deleting"
          class="px-4 py-2.5 rounded-card-tight bg-danger text-white text-sm font-medium disabled:opacity-40"
        >
          {{ deleting ? 'Deleting…' : 'Delete forever' }}
        </button>
        <button type="button" class="px-4 py-2.5 text-sm text-mute" @click="asking = false; typed = ''">Cancel</button>
      </div>
      <p v-if="error" class="mt-2 text-[12.5px] text-danger font-mono">{{ error }}</p>
    </form>
  </section>
</template>

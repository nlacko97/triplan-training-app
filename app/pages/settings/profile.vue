<script setup lang="ts">
import type { AthleteProfileInput } from '~~/shared/schemas/profile'

definePageMeta({ middleware: 'auth' })

// Cached across navigation: a return visit shows the form at once while it refreshes.
const initial = usePageCache<AthleteProfileInput>('profile:initial', () => ({}))
const saving = ref(false)
const error = ref<string | null>(null)
const saved = ref(false)
/** The form copies `initial` once, so it waits for the first load (skeleton until then)... */
const loaded = usePageCache('profile:loaded', () => false)
/** ...and is re-mounted when a refresh brings different values than the cached ones it showed. */
const formKey = ref(0)

const api = useApi()
// Never awaited: the page shows at once and the form fills in.
api<{ profile: AthleteProfileInput }>('/api/profile')
  .then(({ profile }) => {
    if (loaded.value && JSON.stringify(profile) !== JSON.stringify(initial.value)) formKey.value++
    initial.value = profile
    loaded.value = true
  })
  .catch((e: unknown) => (error.value = e instanceof Error ? e.message : 'Failed to load your profile.'))

async function save(data: AthleteProfileInput) {
  error.value = null
  saved.value = false
  saving.value = true
  try {
    await api('/api/profile', { method: 'PUT', body: data })
    initial.value = data
    saved.value = true
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : 'Save failed.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <SettingsHeader title="Profile" subtitle="Demographics + context — edit any time." />

  <SettingsAvatarUpload />

  <UiSkeleton v-if="!loaded && !error" class="h-[420px]" />
  <FormsProfileForm
    v-else-if="loaded"
    :key="formKey"
    :initial="initial"
    submit-label="Save"
    :saving="saving"
    @submit="save"
  />

  <p v-if="error" class="text-[12.5px] text-warn font-mono mt-3">{{ error }}</p>
  <p v-if="saved" class="text-[12.5px] text-positive font-mono mt-3">Saved.</p>

  <SettingsAccountData />
</template>

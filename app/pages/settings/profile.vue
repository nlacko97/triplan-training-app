<script setup lang="ts">
import type { AthleteProfileInput } from '~~/shared/schemas/profile'

definePageMeta({ middleware: 'auth' })

const initial = ref<AthleteProfileInput>({})
const saving = ref(false)
const error = ref<string | null>(null)
const saved = ref(false)

const api = useApi()
const { profile } = await api<{ profile: AthleteProfileInput }>('/api/profile')
initial.value = profile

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

  <FormsProfileForm
    :initial="initial"
    submit-label="Save"
    :saving="saving"
    @submit="save"
  />

  <p v-if="error" class="text-[12.5px] text-warn font-mono mt-3">{{ error }}</p>
  <p v-if="saved" class="text-[12.5px] text-positive font-mono mt-3">Saved.</p>

  <SettingsAccountData />
</template>

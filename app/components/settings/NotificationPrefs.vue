<script setup lang="ts">
/**
 * Settings → Notifications: the email switches (GET/PUT /api/notifications/prefs).
 * Loaded on the client after mount, so SSR and first client render match.
 */
type Prefs = { sundayReplan: boolean; friendEmail: boolean }

const api = useApi()
const prefs = ref<Prefs | null>(null)
const saving = ref<keyof Prefs | null>(null)
const error = ref<string | null>(null)

const rows: Array<{ key: keyof Prefs; label: string; hint: string }> = [
  {
    key: 'sundayReplan',
    label: 'Sunday re-plan',
    hint: 'Draft next week on Sunday evening and email me. Nothing changes until I accept it.',
  },
  {
    key: 'friendEmail',
    label: 'Friends',
    hint: 'Email me friend requests and training invites.',
  },
]

onMounted(async () => {
  try {
    prefs.value = await api<Prefs>('/api/notifications/prefs')
  } catch {
    error.value = 'Could not load your notification settings.'
  }
})

async function toggle(key: keyof Prefs) {
  if (!prefs.value || saving.value) return
  const next = !prefs.value[key]
  saving.value = key
  error.value = null
  try {
    prefs.value = await api<Prefs>('/api/notifications/prefs', { method: 'PUT', body: { [key]: next } })
  } catch {
    error.value = 'Could not save that change. Try again.'
  } finally {
    saving.value = null
  }
}
</script>

<template>
  <section class="mt-6 rounded-card-tight border border-line bg-card px-4 py-3.5" aria-labelledby="notifications-heading">
    <h2 id="notifications-heading" class="text-[14px] font-medium">Notifications</h2>
    <p class="text-[12px] text-mute mt-0.5">Email only</p>
    <ul class="mt-3 divide-y divide-line">
      <li v-for="r in rows" :key="r.key" class="flex items-center gap-4 py-3 first:pt-0 last:pb-0">
        <div class="min-w-0">
          <div :id="`pref-${r.key}`" class="text-[13px] font-medium">{{ r.label }}</div>
          <p class="text-[12px] text-mute leading-relaxed mt-0.5">{{ r.hint }}</p>
        </div>
        <button
          type="button"
          role="switch"
          :aria-checked="prefs ? prefs[r.key] : false"
          :aria-labelledby="`pref-${r.key}`"
          :disabled="!prefs || saving !== null"
          class="ml-auto shrink-0 w-11 h-6 rounded-full border transition relative disabled:opacity-40 focus-coral"
          :class="prefs?.[r.key] ? 'bg-positive border-positive' : 'bg-line border-line'"
          @click="toggle(r.key)"
        >
          <span
            class="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-card transition-transform"
            :class="prefs?.[r.key] ? 'translate-x-5' : ''"
          />
        </button>
      </li>
    </ul>
    <p v-if="error" class="mt-2 text-[12px] font-mono text-warn" role="alert">{{ error }}</p>
  </section>
</template>

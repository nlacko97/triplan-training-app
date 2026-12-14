<script setup lang="ts">
/**
 * "Let the AI coach read my Garmin data" (Garmin agreement §15.10: explicit
 * consent before AI processing, easy to withdraw). `switch` is the Settings row;
 * `prompt` is the notice an AI feature shows when it is off for this athlete.
 */
import { GARMIN_AI_CONSENT_DETAIL, GARMIN_AI_CONSENT_LABEL, type ApiAiConsent } from '~~/shared/consent'

const props = withDefaults(defineProps<{ variant?: 'switch' | 'prompt' }>(), { variant: 'switch' })
const emit = defineEmits<{ change: [ApiAiConsent] }>()

const api = useApi()
const { confirm } = useConfirm()
// Cached across navigation: a return visit shows the last copy at once while it refreshes.
const state = usePageCache<ApiAiConsent | null>('settings:aiConsent', () => null)
const saving = ref(false)
const error = ref<string | null>(null)

async function load() {
  try {
    state.value = await api<ApiAiConsent>('/api/account/ai-consent')
  } catch {
    error.value = 'Couldn’t load your AI setting.'
  }
}
// Never awaited: an awaited load here holds up navigation to the whole page.
load()

async function set(granted: boolean) {
  if (!granted) {
    const ok = await confirm({
      title: 'Turn off AI for Garmin data?',
      message:
        'From now on the coach, debriefs, week drafts and Wrapped stop reading your Garmin data. If Garmin is your only source, the AI coach turns off. Past answers stay.',
      confirmLabel: 'Turn off',
      tone: 'danger',
    })
    if (!ok) return
  }
  saving.value = true
  error.value = null
  try {
    state.value = await api<ApiAiConsent>('/api/account/ai-consent', {
      method: 'PUT',
      body: { garmin: granted, source: props.variant === 'prompt' ? 'prompt' : 'settings' },
    })
    emit('change', state.value)
  } catch {
    error.value = 'Couldn’t save that. Try again.'
  } finally {
    saving.value = false
  }
}

const granted = computed(() => !!state.value?.garmin.granted)
const since = computed(() => (state.value?.garmin.grantedAt ? new Date(state.value.garmin.grantedAt).toLocaleDateString() : null))
</script>

<template>
  <div v-if="variant === 'switch' && state?.garmin.required" class="flex items-start gap-4">
    <div class="min-w-0">
      <div id="garmin-ai-consent" class="text-[13px] font-medium">{{ GARMIN_AI_CONSENT_LABEL }}</div>
      <p class="text-[12px] text-mute leading-relaxed mt-0.5">
        {{ GARMIN_AI_CONSENT_DETAIL }}
        <NuxtLink to="/privacy#ai" class="text-accent hover:underline">How the AI uses it</NuxtLink>
      </p>
      <p v-if="granted && since" class="text-[11px] font-mono text-mute-2 mt-1">Allowed since {{ since }}</p>
      <p v-else-if="!state.aiAvailable" class="text-[12px] text-warn mt-1">Off: the AI coach can’t help until you allow it.</p>
      <p v-if="error" class="text-[12px] text-warn mt-1" role="alert">{{ error }}</p>
    </div>
    <button
      type="button"
      role="switch"
      :aria-checked="granted"
      aria-labelledby="garmin-ai-consent"
      :disabled="saving"
      class="ml-auto shrink-0 w-11 h-6 rounded-full border transition relative disabled:opacity-40 focus-coral"
      :class="granted ? 'bg-positive border-positive' : 'bg-line border-line'"
      @click="set(!granted)"
    >
      <span class="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-card transition-transform" :class="granted ? 'translate-x-5' : ''" />
    </button>
  </div>

  <div v-else-if="variant === 'prompt' && state && !state.aiAvailable" class="card-tight px-4 py-4">
    <div class="text-[13px] font-medium">The AI coach needs your OK to read your Garmin data</div>
    <p class="text-[12.5px] text-mute leading-relaxed mt-1">
      {{ GARMIN_AI_CONSENT_DETAIL }}
      <NuxtLink to="/privacy#ai" class="text-accent hover:underline">How the AI uses it</NuxtLink>
    </p>
    <p v-if="error" class="text-[12px] text-warn mt-2" role="alert">{{ error }}</p>
    <button
      type="button"
      :disabled="saving"
      class="mt-3 px-4 py-2.5 rounded-card-tight bg-ink text-bg text-[13px] font-medium disabled:opacity-50"
      @click="set(true)"
    >
      {{ saving ? 'Saving…' : GARMIN_AI_CONSENT_LABEL }}
    </button>
  </div>
</template>

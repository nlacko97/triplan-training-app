<script setup lang="ts">
import { GARMIN_AI_CONSENT_DETAIL, GARMIN_AI_CONSENT_LABEL } from '~~/shared/consent'

/**
 * Garmin Connect (Personal API key) — connect, status, manual sync.
 * The key comes from Garmin Connect web → Personal API Key; it is exchanged
 * for 24 h tokens server-side and stored encrypted.
 */
type GarminStatus = {
  connected: boolean
  keyExpiresAt: string | null
  lastSync: string | null
  syncStatus: string
  syncError: string | null
  backfilledFrom: string | null
  activities: number
  activitiesWithFile: number
  oldestActivity: string | null
}

const emit = defineEmits<{ connected: [] }>()

const api = useApi()
const { confirm } = useConfirm()
// Cached across navigation: a return visit shows the last copy at once while it refreshes.
const status = usePageCache<GarminStatus | null>('settings:garminStatus', () => null)
const busy = ref(false)
const syncing = ref(false)
const error = ref<string | null>(null)
const message = ref<string | null>(null)
const form = reactive({ apiKey: '', expiresAt: '', aiConsent: false })

function errMsg(e: unknown, fallback: string) {
  return (e as { data?: { statusMessage?: string } })?.data?.statusMessage ?? (e as Error)?.message ?? fallback
}

const consentKey = ref(0)

async function load() {
  try {
    status.value = await api<GarminStatus>('/api/sync/garmin/status')
    consentKey.value++
  } catch (e) {
    error.value = errMsg(e, 'Failed to load Garmin status.')
  }
}
// Never awaited: an awaited load here holds up navigation to the whole page.
load()

async function connect() {
  error.value = null
  message.value = null
  busy.value = true
  try {
    await api('/api/sync/garmin/connect', {
      method: 'POST',
      body: {
        apiKey: form.apiKey.trim(),
        expiresAt: form.expiresAt ? new Date(`${form.expiresAt}T00:00:00Z`).toISOString() : undefined,
        aiConsent: form.aiConsent,
      },
    })
    form.apiKey = ''
    form.expiresAt = ''
    form.aiConsent = false
    await load()
    emit('connected')
    await sync()
  } catch (e) {
    error.value = errMsg(e, 'Connection failed.')
  } finally {
    busy.value = false
  }
}

async function sync(fromDate?: string) {
  syncing.value = true
  error.value = null
  message.value = null
  try {
    const r = await api<{ result: { activities: number; days: number; fitDownloaded: number } }>('/api/sync/garmin/sync', {
      method: 'POST',
      body: fromDate ? { fromDate } : {},
    })
    message.value = `Synced ${r.result.activities} activities and ${r.result.days} days of wellness (${r.result.fitDownloaded} new files).`
    await load()
  } catch (e) {
    error.value = errMsg(e, 'Sync failed.')
  } finally {
    syncing.value = false
  }
}

async function disconnect() {
  const ok = await confirm({
    title: 'Disconnect Garmin?',
    message: 'The stored key is deleted. Synced data is kept.',
    confirmLabel: 'Disconnect',
    tone: 'danger',
  })
  if (!ok) return
  busy.value = true
  try {
    await api('/api/sync/garmin/disconnect', { method: 'POST' })
    await load()
  } finally {
    busy.value = false
  }
}

function yearsAgo(n: number) {
  const d = new Date()
  d.setFullYear(d.getFullYear() - n)
  return d.toISOString().slice(0, 10)
}

const expiresInDays = computed(() => {
  if (!status.value?.keyExpiresAt) return null
  return Math.ceil((new Date(status.value.keyExpiresAt).getTime() - Date.now()) / 86_400_000)
})

function fmtRelative(iso: string | null) {
  if (!iso) return '—'
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  return hrs < 24 ? `${hrs}h ago` : `${Math.floor(hrs / 24)}d ago`
}
</script>

<template>
  <section class="mb-8">
    <div class="flex items-center gap-3 mb-3">
      <SettingsSourceLogo source="garmin" :size="28" />
      <UiMonoLabel>Garmin Connect</UiMonoLabel>
    </div>

    <p v-if="error" class="card-tight px-4 py-3 mb-3 text-[12.5px] font-mono text-warn">{{ error }}</p>
    <p v-if="message" class="card-tight px-4 py-3 mb-3 text-[12.5px] font-mono text-positive">{{ message }}</p>

    <UiSkeleton v-if="!status && !error" class="h-[160px]" />
    <UiCard v-else-if="status?.connected">
      <div class="flex items-start justify-between gap-3 mb-5">
        <div class="min-w-0">
          <UiChipLabel :tone="status.syncStatus === 'key_invalid' || status.syncStatus === 'error' ? 'warn' : 'positive'" dot>
            {{ status.syncStatus === 'key_invalid' ? 'Key rejected' : status.syncStatus === 'error' ? 'Sync error' : 'Connected' }}
          </UiChipLabel>
          <div class="text-[12px] font-mono uppercase tracking-mono text-mute mt-3">
            Personal API key
            <template v-if="expiresInDays !== null">
              · <span :class="expiresInDays <= 14 ? 'text-warn' : ''">expires in {{ expiresInDays }} d</span>
            </template>
          </div>
        </div>
        <button
          type="button"
          class="text-[11px] font-mono uppercase tracking-mono text-mute hover:text-warn transition shrink-0"
          @click="disconnect"
        >
          Disconnect
        </button>
      </div>

      <div class="grid grid-cols-2 gap-3 mb-5">
        <div class="card-tight p-4">
          <div class="text-[11px] uppercase tracking-mono font-mono text-mute mb-1">Last sync</div>
          <div class="font-display font-bold text-[20px] leading-none">{{ fmtRelative(status.lastSync) }}</div>
          <div v-if="status.syncError" class="text-[11px] font-mono text-warn mt-2 truncate">{{ status.syncError }}</div>
          <div v-else class="text-[11px] font-mono text-mute-2 mt-2">every 30 min</div>
        </div>
        <div class="card-tight p-4">
          <div class="text-[11px] uppercase tracking-mono font-mono text-mute mb-1">Activities</div>
          <div class="font-display font-bold text-[20px] leading-none tabular-nums">{{ status.activities }}</div>
          <div class="text-[11px] font-mono text-mute-2 mt-2">
            {{ status.activitiesWithFile }} with file<template v-if="status.oldestActivity"> · since {{ status.oldestActivity }}</template>
          </div>
        </div>
      </div>

      <button
        type="button"
        :disabled="syncing"
        class="w-full py-3 rounded-card-tight bg-ink text-bg text-sm font-medium disabled:opacity-50 flex items-center justify-center gap-2"
        @click="sync()"
      >
        <span v-if="syncing" class="w-3.5 h-3.5 border-2 border-bg/30 border-t-bg rounded-full animate-spin" />
        {{ syncing ? 'Syncing…' : 'Sync now' }}
      </button>
      <div class="mt-4 pt-4 border-t border-line/50">
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute mb-2">Historical backfill</div>
        <div class="grid grid-cols-2 gap-2">
          <button
            type="button"
            :disabled="syncing"
            class="py-2.5 rounded-card-tight border border-line text-[11px] font-mono uppercase tracking-mono text-mute hover:border-ink hover:text-ink transition disabled:opacity-40"
            @click="sync(yearsAgo(1))"
          >
            1 year
          </button>
          <button
            type="button"
            :disabled="syncing"
            class="py-2.5 rounded-card-tight border border-line text-[11px] font-mono uppercase tracking-mono text-mute hover:border-ink hover:text-ink transition disabled:opacity-40"
            @click="sync(yearsAgo(3))"
          >
            3 years
          </button>
        </div>
        <p class="text-[11px] text-mute-2 mt-2 leading-relaxed">
          Activity files download 40 per sync; the rest follow on the next scheduled runs.
        </p>
      </div>
    </UiCard>

    <UiCard v-else>
      <UiChipLabel tone="mute" class="mb-4">Not connected</UiChipLabel>
      <form class="space-y-3" @submit.prevent="connect">
        <div>
          <label for="garmin-key" class="text-[11px] font-mono uppercase tracking-mono text-mute block mb-1.5">Personal API key</label>
          <input
            id="garmin-key"
            v-model="form.apiKey"
            type="password"
            required
            autocomplete="off"
            placeholder="••••••••••••••••"
            class="w-full rounded-card-tight border border-line bg-bg px-4 py-3 text-[14px] font-mono focus:outline-none focus:border-ink"
          />
        </div>
        <div>
          <label for="garmin-exp" class="text-[11px] font-mono uppercase tracking-mono text-mute block mb-1.5">
            Key expires (optional)
          </label>
          <input
            id="garmin-exp"
            v-model="form.expiresAt"
            type="date"
            class="w-full rounded-card-tight border border-line bg-bg px-4 py-3 text-[14px] font-mono focus:outline-none focus:border-ink"
          />
        </div>
        <p class="text-[11.5px] text-mute leading-relaxed pt-1">
          Create a key at
          <a
            href="https://connect.garmin.com/app/settings/personalApiToken"
            target="_blank"
            rel="noreferrer noopener"
            class="text-accent hover:underline"
            >Garmin Connect → Personal API Key</a
          >. It is shown once; paste it here. Stored encrypted (AES-256-GCM).
        </p>
        <!-- Athletes who already have Garmin data get the switch below instead. -->
        <label v-if="!status?.activities" class="flex items-start gap-3 rounded-card-tight border border-line px-4 py-3 cursor-pointer">
          <input v-model="form.aiConsent" type="checkbox" class="mt-0.5 w-4 h-4 shrink-0 accent-[var(--accent)]" />
          <span class="min-w-0">
            <span class="block text-[13px] font-medium">{{ GARMIN_AI_CONSENT_LABEL }}</span>
            <span class="block text-[12px] text-mute leading-relaxed mt-0.5">
              {{ GARMIN_AI_CONSENT_DETAIL }} Without it, Garmin data syncs and shows in the app, but the AI coach can’t use it.
              <NuxtLink to="/privacy#ai" class="text-accent hover:underline">How the AI uses it</NuxtLink>
            </span>
          </span>
        </label>
        <button type="submit" :disabled="busy" class="w-full py-3 rounded-card-tight bg-ink text-bg text-sm font-medium disabled:opacity-50">
          {{ busy ? 'Connecting…' : 'Connect & sync' }}
        </button>
      </form>
    </UiCard>

    <UiCard v-if="status?.connected || status?.activities" :key="consentKey" class="mt-3">
      <SettingsGarminAiConsent />
    </UiCard>
  </section>
</template>

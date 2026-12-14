<script setup lang="ts">
/**
 * Integrations: Garmin Connect (direct) and intervals.icu — connect/disconnect,
 * manual sync, recent runs.
 */
definePageMeta({ middleware: 'auth' })

type SyncJob = {
  id: number
  type: string
  status: 'queued' | 'running' | 'succeeded' | 'failed'
  startedAt: string | null
  finishedAt: string | null
  error: string | null
  stats: Record<string, unknown>
  createdAt: string
}

type SyncStatus = {
  connected: boolean
  athleteId: string | null
  lastSync: string | null
  syncStatus: string
  syncError: string | null
  athleteInfo: { name?: string; email?: string } | null
  recentJobs: SyncJob[]
}

const api = useApi()
const { confirm } = useConfirm()
// Cached across navigation: a return visit shows the last status at once while it refreshes.
const status = usePageCache<SyncStatus | null>('integrations:status', () => null)
const loading = ref(false)
const syncing = ref(false)
const error = ref<string | null>(null)
const successMessage = ref<string | null>(null)

const form = reactive({ athleteId: '', apiKey: '' })

async function loadStatus() {
  loading.value = true
  try {
    status.value = await api<SyncStatus>('/api/sync/intervals-icu/status')
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Failed to load sync status.'
  } finally {
    loading.value = false
  }
}
// Never awaited: the page shows at once and the status fills in.
loadStatus()

async function connect() {
  error.value = null
  successMessage.value = null
  loading.value = true
  try {
    await api('/api/sync/intervals-icu/connect', {
      method: 'POST',
      body: { athleteId: form.athleteId.trim(), apiKey: form.apiKey.trim() },
    })
    form.athleteId = ''
    form.apiKey = ''
    await loadStatus()
    // Kick off first sync immediately
    await runSync()
  } catch (e: unknown) {
    error.value =
      (e as { data?: { statusMessage?: string }; statusMessage?: string; message?: string })
        ?.data?.statusMessage ??
      (e as { statusMessage?: string }).statusMessage ??
      (e as Error).message ??
      'Connection failed.'
  } finally {
    loading.value = false
  }
}

async function disconnect() {
  const ok = await confirm({
    title: 'Disconnect intervals.icu?',
    message: 'Your synced activities are kept.',
    confirmLabel: 'Disconnect',
    tone: 'danger',
  })
  if (!ok) return
  loading.value = true
  try {
    await api('/api/sync/intervals-icu/disconnect', { method: 'POST' })
    await loadStatus()
  } finally {
    loading.value = false
  }
}

async function runSync(windowDays?: number) {
  syncing.value = true
  error.value = null
  successMessage.value = null
  try {
    const result = await api<{ result: { activitiesSynced: number; wellnessSynced: number } }>(
      '/api/sync/intervals-icu/sync',
      { method: 'POST', body: windowDays ? { windowDays } : {} },
    )
    successMessage.value = `Synced ${result.result.activitiesSynced} activities and ${result.result.wellnessSynced} wellness entries.`
    await loadStatus()
  } catch (e: unknown) {
    error.value =
      (e as { data?: { statusMessage?: string } })?.data?.statusMessage ??
      (e as Error).message ??
      'Sync failed.'
  } finally {
    syncing.value = false
  }
}

function fmtTime(iso: string | null) {
  if (!iso) return '—'
  const d = new Date(iso)
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function fmtRelative(iso: string | null) {
  if (!iso) return '—'
  const diff = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  const days = Math.floor(hrs / 24)
  return `${days}d ago`
}

function jobDuration(job: SyncJob) {
  if (!job.startedAt || !job.finishedAt) return '—'
  const ms = new Date(job.finishedAt).getTime() - new Date(job.startedAt).getTime()
  if (ms < 1000) return `${ms}ms`
  return `${(ms / 1000).toFixed(1)}s`
}
</script>

<template>
  <SettingsHeader
    title="Integrations"
    subtitle="Connect Garmin Connect and intervals.icu to pull in activities and daily wellness. Everything is mirrored locally, so the app keeps working when a source is down."
  />

  <SettingsGarminSyncCard />
  <SettingsGarminImportCard />

  <div class="flex items-center gap-3 mb-3">
    <SettingsSourceLogo source="intervals" :size="28" />
    <UiMonoLabel>intervals.icu</UiMonoLabel>
  </div>

  <p v-if="error" class="card-tight px-4 py-3 mb-4 text-[12.5px] font-mono text-warn">
    {{ error }}
  </p>
  <p v-if="successMessage" class="card-tight px-4 py-3 mb-4 text-[12.5px] font-mono text-positive">
    {{ successMessage }}
  </p>

  <!-- Connected state -->
  <UiCard v-if="status?.connected" class="mb-4">
    <div class="flex items-start justify-between mb-5 gap-3">
      <div class="min-w-0">
        <UiChipLabel tone="positive" dot>Connected</UiChipLabel>
        <div class="font-display font-bold text-[24px] mt-3 truncate">
          {{ status.athleteInfo?.name ?? 'intervals.icu athlete' }}
        </div>
        <div class="text-[12px] font-mono uppercase tracking-mono text-mute mt-1">
          ID {{ status.athleteId }}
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
        <div class="font-display font-bold text-[20px] leading-none">
          {{ fmtRelative(status.lastSync) }}
        </div>
        <div class="text-[11px] font-mono text-mute-2 mt-2">{{ fmtTime(status.lastSync) }}</div>
      </div>
      <div class="card-tight p-4">
        <div class="text-[11px] uppercase tracking-mono font-mono text-mute mb-1">Status</div>
        <div
          class="font-display font-bold text-[20px] leading-none capitalize"
          :class="{
            'text-positive': status.syncStatus === 'ok' || status.syncStatus === 'connected',
            'text-warn': status.syncStatus === 'error',
          }"
        >
          {{ status.syncStatus }}
        </div>
        <div v-if="status.syncError" class="text-[11px] font-mono text-warn mt-2 truncate">
          {{ status.syncError }}
        </div>
        <div v-else class="text-[11px] font-mono text-mute-2 mt-2">all clear</div>
      </div>
    </div>

    <button
      type="button"
      :disabled="syncing"
      class="w-full py-3 rounded-card-tight bg-ink text-bg text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
      @click="runSync()"
    >
      <span
        v-if="syncing"
        class="w-3.5 h-3.5 border-2 border-bg/30 border-t-bg rounded-full animate-spin"
      />
      {{ syncing ? 'Syncing…' : 'Sync now (last 30 days)' }}
    </button>

    <!-- Historical sync -->
    <div class="mt-4 pt-4 border-t border-line/50">
      <div class="text-[11px] font-mono uppercase tracking-mono text-mute mb-2">Historical backfill</div>
      <div class="grid grid-cols-2 gap-2">
        <button
          type="button"
          :disabled="syncing"
          class="py-2.5 rounded-card-tight border border-line text-[11px] font-mono uppercase tracking-mono text-mute hover:border-ink hover:text-ink transition disabled:opacity-40"
          @click="runSync(365)"
        >
          1 year
        </button>
        <button
          type="button"
          :disabled="syncing"
          class="py-2.5 rounded-card-tight border border-line text-[11px] font-mono uppercase tracking-mono text-mute hover:border-ink hover:text-ink transition disabled:opacity-40"
          @click="runSync(1095)"
        >
          3 years
        </button>
      </div>
      <p class="text-[11px] text-mute-2 mt-2 leading-relaxed">
        Deep backfill pulls all history. Takes longer — run it once.
      </p>
    </div>
  </UiCard>

  <UiSkeleton v-else-if="!status && loading" class="h-[200px] mb-4" />

  <!-- Connect form -->
  <UiCard v-else class="mb-4">
    <UiChipLabel tone="mute" class="mb-4">Not connected</UiChipLabel>

    <form class="space-y-3" @submit.prevent="connect">
      <div>
        <label class="text-[11px] font-mono uppercase tracking-mono text-mute block mb-1.5">
          Athlete ID
        </label>
        <input
          v-model="form.athleteId"
          type="text"
          placeholder="i12345"
          required
          autocomplete="off"
          class="w-full rounded-card-tight border border-line bg-bg px-4 py-3 text-[14px] font-mono focus:outline-none focus:border-ink"
        />
      </div>
      <div>
        <label class="text-[11px] font-mono uppercase tracking-mono text-mute block mb-1.5">
          API key
        </label>
        <input
          v-model="form.apiKey"
          type="password"
          placeholder="••••••••••••••••"
          required
          autocomplete="off"
          class="w-full rounded-card-tight border border-line bg-bg px-4 py-3 text-[14px] font-mono focus:outline-none focus:border-ink"
        />
      </div>
      <p class="text-[11.5px] text-mute leading-relaxed pt-1">
        Find both at
        <a
          href="https://intervals.icu/settings"
          target="_blank"
          rel="noreferrer noopener"
          class="text-accent hover:underline"
          >intervals.icu/settings</a
        >
        → developer section. Your key is encrypted at rest with AES-256-GCM.
      </p>
      <button
        type="submit"
        :disabled="loading"
        class="w-full py-3 rounded-card-tight bg-ink text-bg text-sm font-medium disabled:opacity-50"
      >
        {{ loading ? 'Connecting…' : 'Connect & sync' }}
      </button>
    </form>
  </UiCard>

  <!-- Recent runs -->
  <section v-if="status?.recentJobs.length" class="mt-6">
    <UiMonoLabel class="mb-3">Recent runs</UiMonoLabel>
    <ul class="space-y-2">
      <li v-for="job in status.recentJobs" :key="job.id">
        <div
          class="card-tight px-4 py-3 flex items-center justify-between gap-3"
        >
          <div class="min-w-0">
            <div class="flex items-center gap-2 text-[11px] font-mono uppercase tracking-mono">
              <span
                class="w-1.5 h-1.5 rounded-full"
                :class="{
                  'bg-positive': job.status === 'succeeded',
                  'bg-warn': job.status === 'failed',
                  'bg-mute pulse': job.status === 'running',
                  'bg-mute-2': job.status === 'queued',
                }"
              />
              <span class="text-mute">{{ job.status }}</span>
              <span class="text-mute-2">· {{ jobDuration(job) }}</span>
            </div>
            <div v-if="job.error" class="text-[12px] text-warn mt-1 truncate">{{ job.error }}</div>
            <div v-else class="text-[12px] text-mute mt-1">
              <template v-if="(job.stats as { activitiesSynced?: number })?.activitiesSynced != null">
                {{ (job.stats as { activitiesSynced: number }).activitiesSynced }} activities ·
                {{ (job.stats as { wellnessSynced?: number }).wellnessSynced ?? 0 }} wellness
              </template>
              <template v-else>—</template>
            </div>
          </div>
          <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2 shrink-0">
            {{ fmtRelative(job.createdAt) }}
          </span>
        </div>
      </li>
    </ul>
  </section>
</template>

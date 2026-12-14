<script setup lang="ts">
/**
 * Settings → Notifications: phone (web push) for this device, the email
 * switches (GET/PUT /api/notifications/prefs), plus the morning brief's time,
 * weather town, preview and "send me one now". The switches gate both
 * channels: a notification that's on goes by email and to every phone that
 * turned push on.
 * Loaded on the client after mount, so SSR and first client render match.
 */
type Prefs = {
  sundayReplan: boolean
  friendEmail: boolean
  morningBrief: boolean
  morningBriefHour: number
  pushFeelPrompt: boolean
  pushThresholds: boolean
  pushWatchCheck: boolean
  pushReadiness: boolean
}
type SwitchKey = 'morningBrief' | 'sundayReplan' | 'friendEmail' | PushKey
type PushKey = 'pushFeelPrompt' | 'pushThresholds' | 'pushWatchCheck' | 'pushReadiness'
type Place = { label: string; source: 'manual' | 'activity' }
type PlaceHit = { label: string; lat: number; lon: number }

const api = useApi()
const push = usePush()
onMounted(() => void push.load())
// Cached across navigation: the switches show their last state at once while they refresh.
const prefs = usePageCache<Prefs | null>('settings:notifPrefs', () => null)
const saving = ref<keyof Prefs | null>(null)
const error = ref<string | null>(null)

const rows: Array<{ key: SwitchKey; label: string; hint: string }> = [
  {
    key: 'morningBrief',
    label: 'Morning brief',
    hint: "Today's session, how recovered you are, the weather for it and one thing to watch. Arrives once your sleep syncs.",
  },
  {
    key: 'sundayReplan',
    label: 'Sunday re-plan',
    hint: 'Draft next week on Sunday evening and tell me. Nothing changes until I accept it.',
  },
  {
    key: 'friendEmail',
    label: 'Friends',
    hint: 'Friend requests and training invites.',
  },
]
/** Phone-only nudges (notifications v2). Nothing between 22:00 and 06:30, at most 3 a day. */
const pushRows: Array<{ key: PushKey; label: string; hint: string }> = [
  { key: 'pushFeelPrompt', label: 'How did it feel?', hint: 'Right after a session syncs, so you can rate it while it’s fresh.' },
  { key: 'pushWatchCheck', label: 'Tomorrow’s workout', hint: 'In the evening, if tomorrow’s session isn’t on your watch or changed since you sent it.' },
  { key: 'pushThresholds', label: 'New threshold', hint: 'When your training suggests a new FTP, CSS, threshold pace or HR.' },
  { key: 'pushReadiness', label: 'Recovery dropped', hint: 'When sleep or HRV syncs after the morning brief and today looks harder than it said.' },
]
const HOURS = [5, 6, 7, 8, 9, 10]

onMounted(async () => {
  // Fetch the town in parallel when the cached prefs already say the brief is on.
  const placeEarly = prefs.value?.morningBrief ? loadPlace() : null
  try {
    prefs.value = await api<Prefs>('/api/notifications/prefs')
    if (prefs.value.morningBrief && !placeEarly) void loadPlace()
  } catch {
    error.value = 'Could not load your notification settings.'
  }
})

async function save(patch: Partial<Prefs>, key: keyof Prefs) {
  if (!prefs.value || saving.value) return
  saving.value = key
  error.value = null
  try {
    prefs.value = await api<Prefs>('/api/notifications/prefs', { method: 'PUT', body: patch })
  } catch {
    error.value = 'Could not save that change. Try again.'
  } finally {
    saving.value = null
  }
}

async function toggle(key: SwitchKey) {
  if (!prefs.value) return
  await save({ [key]: !prefs.value[key] }, key)
  if (key === 'morningBrief' && prefs.value?.morningBrief && place.value === undefined) void loadPlace()
}

/* ── weather town ── */
const place = usePageCache<Place | null | undefined>('settings:weatherPlace', () => undefined)
const editingPlace = ref(false)
const q = ref('')
const hits = ref<PlaceHit[]>([])
const searching = ref(false)
let searchTimer: ReturnType<typeof setTimeout> | undefined

async function loadPlace() {
  try {
    place.value = (await api<{ place: Place | null }>('/api/notifications/weather-place')).place
  } catch {
    place.value = null
  }
}
watch(q, (v) => {
  clearTimeout(searchTimer)
  if (v.trim().length < 2) {
    hits.value = []
    return
  }
  searchTimer = setTimeout(async () => {
    searching.value = true
    try {
      hits.value = (await api<{ results: PlaceHit[] }>('/api/notifications/weather-place/search', { query: { q: v.trim() } })).results
    } catch {
      hits.value = []
    } finally {
      searching.value = false
    }
  }, 250)
})
async function pickPlace(p: PlaceHit | null) {
  error.value = null
  try {
    place.value = (await api<{ place: Place | null }>('/api/notifications/weather-place', { method: 'PUT', body: { place: p } })).place
    if (!p) await loadPlace()
    editingPlace.value = false
    q.value = ''
  } catch {
    error.value = 'Could not save the place. Try again.'
  }
}

/* ── preview + test send ── */
const preview = ref<{ subject: string; html: string } | null>(null)
const previewing = ref(false)
const sending = ref(false)
const sentNote = ref<string | null>(null)

async function openPreview() {
  previewing.value = true
  error.value = null
  try {
    preview.value = await api<{ subject: string; html: string }>('/api/notifications/morning-brief/preview')
  } catch {
    error.value = 'Could not build the preview. Try again.'
  } finally {
    previewing.value = false
  }
}
async function sendNow() {
  sending.value = true
  error.value = null
  sentNote.value = null
  try {
    const r = await api<{ subject: string | null }>('/api/notifications/morning-brief/test', { method: 'POST' })
    sentNote.value = `Sent: “${r.subject ?? 'Your morning brief'}”`
  } catch {
    error.value = 'Could not send the brief. Try again in a minute.'
  } finally {
    sending.value = false
  }
}
onMounted(() => {
  const onKey = (e: KeyboardEvent) => e.key === 'Escape' && preview.value && (preview.value = null)
  window.addEventListener('keydown', onKey)
  onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
})
</script>

<template>
  <section class="mt-6 rounded-card-tight border border-line bg-card px-4 py-3.5" aria-labelledby="notifications-heading">
    <h2 id="notifications-heading" class="text-[14px] font-medium">Notifications</h2>
    <p class="text-[12px] text-mute mt-0.5">By email, and on your phone once you turn it on below.</p>

    <!-- Phone (web push) for this device -->
    <div class="mt-3 rounded-[12px] border border-line bg-bg px-3 py-3" aria-labelledby="push-heading">
      <div class="flex items-start gap-3">
        <div class="min-w-0 flex-1">
          <div id="push-heading" class="text-[13px] font-medium">Phone notifications</div>
          <p class="mt-0.5 text-[12px] leading-relaxed text-mute">
            <template v-if="push.status.value === null">Checking…</template>
            <template v-else-if="!push.status.value.enabled">Not set up on this server yet.</template>
            <template v-else-if="push.needsHomeScreen.value">
              On iPhone, add TriPlan to your Home Screen first (Share → Add to Home Screen), open it from there, then turn this on.
            </template>
            <template v-else-if="!push.supported.value">This browser can't receive notifications.</template>
            <template v-else-if="push.thisDeviceOn.value">On for this device. Everything switched on below also arrives here.</template>
            <template v-else-if="push.permission.value === 'denied'">Blocked for TriPlan. Allow notifications in your phone's or browser's settings, then try again.</template>
            <template v-else>Get the morning brief and plan updates as a notification on this device.</template>
          </p>
        </div>
        <button
          v-if="push.status.value?.enabled && push.supported.value && !push.needsHomeScreen.value"
          type="button"
          class="shrink-0 rounded-full px-3.5 py-1.5 text-[12px] font-medium transition disabled:opacity-50 focus-coral"
          :class="push.thisDeviceOn.value ? 'border border-line hover:border-ink' : 'bg-ink text-bg hover:opacity-90'"
          :disabled="push.busy.value !== null"
          @click="push.thisDeviceOn.value ? push.turnOff() : push.turnOn()"
        >
          {{ push.busy.value === 'on' ? 'Turning on…' : push.busy.value === 'off' ? 'Turning off…' : push.thisDeviceOn.value ? 'Turn off' : 'Turn on' }}
        </button>
      </div>
      <div v-if="push.status.value?.devices.length" class="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          class="rounded-full border border-line px-3.5 py-1.5 text-[12px] font-medium hover:border-ink transition disabled:opacity-50 focus-coral"
          :disabled="push.busy.value !== null"
          @click="push.sendTest()"
        >
          {{ push.busy.value === 'test' ? 'Sending…' : 'Send a test notification' }}
        </button>
      </div>
      <ul v-if="push.otherDevices.value.length" class="mt-3 space-y-1">
        <li v-for="d in push.otherDevices.value" :key="d.id" class="flex items-center gap-2 text-[12px] text-mute">
          <span class="min-w-0 truncate">Also on: {{ d.label ?? 'another device' }}</span>
          <button type="button" class="text-[11px] font-mono uppercase tracking-mono hover:text-ink focus-coral rounded" :disabled="push.busy.value !== null" @click="push.turnOff(d.endpoint)">Remove</button>
        </li>
      </ul>
      <div v-if="push.status.value?.devices.length" class="mt-3 border-t border-line pt-3">
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2">Only on your phone</div>
        <ul class="mt-1 divide-y divide-line">
          <li v-for="r in pushRows" :key="r.key" class="flex items-center gap-4 py-2.5 last:pb-0">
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
              <span class="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-card transition-transform" :class="prefs?.[r.key] ? 'translate-x-5' : ''" />
            </button>
          </li>
        </ul>
        <p class="mt-2 text-[11.5px] text-mute-2">Quiet from 22:00 to 06:30, and no more than 3 of these a day.</p>
      </div>
      <p v-if="push.note.value" class="mt-2 text-[12px] text-positive" role="status">{{ push.note.value }}</p>
      <p v-if="push.error.value" class="mt-2 text-[12px] text-warn" role="alert">{{ push.error.value }}</p>
    </div>

    <ul class="mt-3 divide-y divide-line">
      <li v-for="r in rows" :key="r.key" class="py-3 first:pt-0 last:pb-0">
        <div class="flex items-center gap-4">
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
        </div>

        <!-- Morning brief details -->
        <div v-if="r.key === 'morningBrief' && prefs?.morningBrief" class="mt-3 rounded-[12px] border border-line bg-bg px-3 py-3 space-y-3">
          <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <label for="brief-hour" class="text-[12px] text-mute">Arrives by</label>
            <select
              id="brief-hour"
              class="rounded-full border border-line bg-card px-3 py-1 text-[12.5px] font-mono tnum focus-coral"
              :value="prefs.morningBriefHour"
              :disabled="saving !== null"
              @change="save({ morningBriefHour: Number(($event.target as HTMLSelectElement).value) }, 'morningBriefHour')"
            >
              <option v-for="h in HOURS" :key="h" :value="h">{{ String(h).padStart(2, '0') }}:00</option>
            </select>
            <span class="text-[11.5px] text-mute-2">or earlier, once last night's sleep has synced</span>
          </div>

          <div>
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span class="text-[12px] text-mute">Weather for</span>
              <span v-if="place === undefined" class="skeleton inline-block h-3 w-28 rounded-full" aria-label="Loading" />
              <span v-else class="text-[12.5px] font-medium text-ink">{{ place?.label ?? 'No place yet' }}</span>
              <button v-if="!editingPlace" type="button" class="text-[12px] text-accent hover:underline focus-coral rounded" @click="editingPlace = true">
                Change
              </button>
              <button
                v-if="!editingPlace && place?.source === 'manual'"
                type="button"
                class="text-[12px] text-mute hover:text-ink hover:underline focus-coral rounded"
                @click="pickPlace(null)"
              >
                Use my sessions
              </button>
            </div>
            <div v-if="editingPlace" class="mt-2">
              <div class="flex gap-2">
                <input
                  v-model="q"
                  type="search"
                  placeholder="Town or city"
                  aria-label="Search for a town"
                  class="min-w-0 flex-1 rounded-full border border-line bg-card px-3 py-1.5 text-[13px] focus-coral"
                  autofocus
                />
                <button type="button" class="text-[12px] text-mute hover:text-ink px-2 focus-coral rounded" @click="(editingPlace = false), (q = '')">Cancel</button>
              </div>
              <ul v-if="hits.length" class="mt-2 divide-y divide-line rounded-[10px] border border-line bg-card" role="listbox" aria-label="Places">
                <li v-for="h in hits" :key="`${h.lat},${h.lon}`">
                  <button type="button" class="w-full text-left px-3 py-2 text-[13px] hover:bg-bg focus-coral" @click="pickPlace(h)">{{ h.label }}</button>
                </li>
              </ul>
              <p v-else-if="q.trim().length >= 2 && !searching" class="mt-2 text-[12px] text-mute">No places found.</p>
              <p class="mt-1.5 text-[11.5px] text-mute-2">Only the town's rounded position is sent to the forecast service.</p>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2 pt-0.5">
            <button
              type="button"
              class="rounded-full border border-line px-3.5 py-1.5 text-[12px] font-medium hover:border-ink transition disabled:opacity-50 focus-coral"
              :disabled="previewing"
              @click="openPreview"
            >
              {{ previewing ? 'Building…' : 'Preview today’s' }}
            </button>
            <button
              type="button"
              class="rounded-full bg-ink text-bg px-3.5 py-1.5 text-[12px] font-medium hover:opacity-90 transition disabled:opacity-50 focus-coral"
              :disabled="sending"
              @click="sendNow"
            >
              {{ sending ? 'Sending…' : 'Send me one now' }}
            </button>
            <span v-if="sentNote" class="text-[12px] text-positive" role="status">{{ sentNote }}</span>
          </div>
        </div>
      </li>
    </ul>
    <p v-if="error" class="mt-2 text-[12px] font-mono text-warn" role="alert">{{ error }}</p>

    <!-- Preview: the real email HTML in a sandboxed frame (no scripts). -->
    <Teleport to="body">
      <div v-if="preview" class="fixed inset-0 z-[80] flex items-end md:items-center justify-center" role="dialog" aria-modal="true" aria-label="Morning brief preview">
        <button type="button" class="absolute inset-0 bg-ink/55 backdrop-blur-sm" aria-label="Close" @click="preview = null" />
        <div class="relative w-full md:w-[600px] h-[88dvh] flex flex-col bg-bg text-ink rounded-t-[24px] md:rounded-[24px] border border-line shadow-hero overflow-hidden">
          <div class="flex items-start justify-between gap-3 px-5 pt-4 pb-3 border-b border-line">
            <div class="min-w-0">
              <p class="text-[11px] font-mono uppercase tracking-mono text-mute-2">Preview · nothing sent</p>
              <p class="text-[14px] font-semibold mt-0.5 truncate">{{ preview.subject }}</p>
            </div>
            <button type="button" class="w-9 h-9 shrink-0 rounded-full border border-line flex items-center justify-center hover:border-ink focus-coral" aria-label="Close" @click="preview = null">
              <svg viewBox="0 0 24 24" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M6 18 18 6" /></svg>
            </button>
          </div>
          <iframe :srcdoc="preview.html" sandbox="" title="Morning brief email" class="flex-1 w-full" />
        </div>
      </div>
    </Teleport>
  </section>
</template>

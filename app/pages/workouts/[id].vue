<script setup lang="ts">
/**
 * Library workout editor. `/workouts/new?sport=run|bike` starts a blank one.
 * Saves to the library, then schedules it into the active plan on a date (as
 * a custom session) and optionally pushes it to intervals.icu → Garmin.
 */
import type { ApiLibraryPushes, ApiLibraryWorkout } from '~~/shared/schemas/workouts'
import type { WorkoutSport } from '~~/shared/workout/types'
import { localTodayIso } from '~/utils/date'

definePageMeta({ middleware: 'auth' })

const route = useRoute()
const router = useRouter()
const api = useApi()
const { confirm } = useConfirm()

const isNew = computed(() => route.params.id === 'new')
const id = ref<number | null>(isNew.value ? null : Number(route.params.id))

const name = ref('')
const sport = ref<WorkoutSport>(route.query.sport === 'bike' ? 'bike' : 'run')
const text = ref('')
const saved = ref({ name: '', sport: sport.value as WorkoutSport, text: '' })
const dirty = computed(
  () => name.value !== saved.value.name || sport.value !== saved.value.sport || text.value !== saved.value.text,
)

const loadError = ref<string | null>(null)
const loaded = ref(isNew.value)
onMounted(async () => {
  if (isNew.value) return
  try {
    const { workout } = await api<{ workout: ApiLibraryWorkout }>(`/api/workouts/${id.value}`)
    name.value = workout.name
    sport.value = workout.sport
    text.value = workout.text
    saved.value = { name: workout.name, sport: workout.sport, text: workout.text }
  } catch {
    loadError.value = 'Workout not found.'
  } finally {
    loaded.value = true
  }
})

useHead(() => ({ title: name.value || (isNew.value ? 'New workout' : 'Workout') }))

const saving = ref(false)
const error = ref<string | null>(null)

function extractError(e: unknown): string {
  const err = e as { data?: { statusMessage?: string }; statusMessage?: string; message?: string }
  return err?.data?.statusMessage || err?.statusMessage || err?.message || 'Something went wrong'
}

async function save(): Promise<boolean> {
  if (saving.value) return false
  error.value = null
  if (!name.value.trim()) {
    error.value = 'Give the workout a name.'
    return false
  }
  saving.value = true
  try {
    const body = { name: name.value.trim(), sport: sport.value, text: text.value }
    const res = id.value
      ? await api<{ workout: ApiLibraryWorkout }>(`/api/workouts/${id.value}`, { method: 'PUT', body })
      : await api<{ workout: ApiLibraryWorkout }>('/api/workouts', { method: 'POST', body })
    id.value = res.workout.id
    name.value = res.workout.name
    saved.value = { name: res.workout.name, sport: res.workout.sport, text: res.workout.text }
    if (isNew.value) await router.replace(`/workouts/${res.workout.id}`)
    await loadPushes()
    return true
  } catch (e) {
    error.value = extractError(e)
    return false
  } finally {
    saving.value = false
  }
}

/* ── schedule + push ── */
const date = ref(localTodayIso())
const scheduling = ref(false)
const scheduled = ref<{ sessionId: number; date: string } | null>(null)
const pushing = ref(false)
const pushResult = ref<{ date: string; diffs: number; load: number | null } | null>(null)
const calendar = ref<ApiLibraryPushes | null>(null)

async function loadPushes() {
  if (!id.value) return
  try {
    calendar.value = await api<ApiLibraryPushes>(`/api/workouts/${id.value}/pushes`)
  } catch {
    // Non-critical.
  }
}
onMounted(loadPushes)

/** Why "Add to plan" can't take this date, or null when it can. */
const planBlock = computed(() => {
  // Unknown until the workout is saved and its calendar loaded; the server checks anyway.
  if (!calendar.value) return null
  const plan = calendar.value.plan
  if (!plan) return 'No active plan. Push it straight to intervals.icu instead.'
  if (date.value < plan.startDate || date.value > plan.endDate) {
    return `Your plan runs ${dateLabel(plan.startDate)} – ${dateLabel(plan.endDate)}. Push it straight to intervals.icu instead.`
  }
  return null
})

async function ensureSaved(): Promise<boolean> {
  if (!dirty.value && id.value) return true
  return save()
}

async function schedule() {
  if (scheduling.value || !(await ensureSaved())) return
  scheduling.value = true
  error.value = null
  pushResult.value = null
  try {
    const res = await api<{ sessionId: number }>(`/api/workouts/${id.value}/schedule`, {
      method: 'POST',
      body: { date: date.value },
    })
    scheduled.value = { sessionId: res.sessionId, date: date.value }
  } catch (e) {
    error.value = extractError(e)
  } finally {
    scheduling.value = false
  }
}

/** Push the plan session we just created, or the library workout directly. */
async function push(target: { sessionId: number } | { date: string }) {
  if (pushing.value || !(await ensureSaved())) return
  pushing.value = true
  error.value = null
  try {
    const res =
      'sessionId' in target
        ? await api<PushResponse>('/api/sync/intervals-icu/push', { method: 'POST', body: { sessionId: target.sessionId } })
        : await api<PushResponse>(`/api/workouts/${id.value}/push`, { method: 'POST', body: { date: target.date } })
    pushResult.value = {
      date: 'date' in target ? target.date : (scheduled.value?.date ?? date.value),
      diffs: res.parseDiffs.length,
      load: res.intervals.load,
    }
    await loadPushes()
  } catch (e) {
    error.value = extractError(e)
  } finally {
    pushing.value = false
  }
}
type PushResponse = { parseDiffs: unknown[]; intervals: { load: number | null } }

async function unpush(d: string) {
  const ok = await confirm({
    title: `Remove from ${dateLabel(d)}?`,
    message: 'The workout is deleted from your intervals.icu calendar (and from your watch on its next sync).',
    confirmLabel: 'Remove',
    tone: 'danger',
  })
  if (!ok) return
  try {
    await api(`/api/workouts/${id.value}/pushes/${d}`, { method: 'DELETE' })
    if (pushResult.value?.date === d) pushResult.value = null
    await loadPushes()
  } catch (e) {
    error.value = extractError(e)
  }
}

const dateLabel = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(iso.slice(0, 4) !== localTodayIso().slice(0, 4) ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  })

onBeforeRouteLeave(async () => {
  if (!dirty.value || !text.value.trim()) return true
  return confirm({ title: 'Leave without saving?', message: 'Your changes to this workout will be lost.', confirmLabel: 'Leave', tone: 'danger' })
})
</script>

<template>
  <div class="max-w-[1280px] mx-auto">
    <NuxtLink to="/workouts" class="text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink">← Workouts</NuxtLink>

    <p v-if="loadError" class="text-danger text-[13px] mt-6">{{ loadError }}</p>
    <template v-else-if="loaded">
      <div class="flex flex-wrap items-end gap-3 mt-2 mb-4">
        <div class="flex-1 min-w-[220px]">
          <label for="wname" class="sr-only">Workout name</label>
          <input
            id="wname"
            v-model="name"
            type="text"
            maxlength="120"
            placeholder="Name this workout"
            class="w-full bg-transparent font-display font-extrabold tracking-tight text-[22px] md:text-[32px] leading-tight outline-none border-b border-transparent focus:border-line placeholder:text-mute-2"
          />
        </div>
        <div class="flex rounded-full border border-line p-0.5" role="radiogroup" aria-label="Sport">
          <button
            v-for="s in (['run', 'bike'] as const)"
            :key="s"
            type="button"
            role="radio"
            :aria-checked="sport === s"
            class="px-3.5 py-1.5 rounded-full text-[11px] font-mono uppercase tracking-mono transition"
            :class="sport === s ? 'text-bg' : 'text-mute hover:text-ink'"
            :style="sport === s ? { background: sportColor(s) } : undefined"
            @click="sport = s"
          >
            {{ s === 'run' ? 'Run' : 'Ride' }}
          </button>
        </div>
        <button
          type="button"
          class="px-4 py-2 rounded-full text-[12px] font-mono uppercase tracking-mono bg-ink text-bg hover:opacity-90 transition disabled:opacity-50"
          :disabled="saving || (!dirty && !!id)"
          @click="save"
        >
          {{ saving ? 'Saving…' : id && !dirty ? 'Saved' : 'Save' }}
        </button>
      </div>

      <p v-if="error" class="text-[12.5px] text-danger mb-3" role="alert">{{ error }}</p>

      <WorkoutBuilder v-model="text" :sport="sport">
        <template #actions="{ hasSteps }">
          <UiCard tight padding="p-4">
            <UiMonoLabel class="mb-2">Get it on your watch</UiMonoLabel>
            <div class="flex flex-wrap items-center gap-2">
              <label for="wdate" class="sr-only">Date</label>
              <input
                id="wdate"
                v-model="date"
                type="date"
                class="bg-bg border border-line rounded-full px-3 py-1.5 text-[12.5px] font-mono"
              />
              <button
                type="button"
                class="px-3.5 py-1.5 rounded-full text-[11px] font-mono uppercase tracking-mono bg-ink text-bg hover:opacity-90 transition disabled:opacity-50"
                :disabled="!hasSteps || pushing || !date"
                @click="push({ date })"
              >
                {{ pushing ? 'Pushing…' : 'Push to intervals.icu' }}
              </button>
              <button
                type="button"
                class="px-3.5 py-1.5 rounded-full text-[11px] font-mono uppercase tracking-mono border border-ink text-ink hover:bg-ink hover:text-bg transition disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-ink"
                :disabled="!hasSteps || scheduling || !date || !!planBlock"
                :title="planBlock ?? 'Add it to your training plan as a custom session'"
                @click="schedule"
              >
                {{ scheduling ? 'Adding…' : 'Add to plan' }}
              </button>
            </div>
            <p v-if="planBlock" class="text-[11px] text-mute mt-1.5">{{ planBlock }}</p>

            <p v-if="pushResult && !pushResult.diffs" class="text-[12px] text-positive font-semibold mt-2.5" role="status">
              ✓ On your intervals.icu calendar for {{ dateLabel(pushResult.date) }}, parsed exactly as previewed<span
                v-if="pushResult.load != null"
                class="font-normal text-mute"
              > · load {{ pushResult.load }}</span>
            </p>
            <p v-else-if="pushResult" class="text-[12px] text-warn font-semibold mt-2.5" role="status">
              Pushed, but intervals reads {{ pushResult.diffs }} thing{{ pushResult.diffs > 1 ? 's' : '' }} differently. Use
              “Check with intervals” to see what.
            </p>

            <div v-if="scheduled" class="mt-3 rounded-card-tight bg-positive/5 border border-positive/30 p-3">
              <p class="text-[12.5px] text-ink-2">
                Added to your plan on <span class="font-semibold">{{ dateLabel(scheduled.date) }}</span>.
                <NuxtLink to="/plan" class="text-accent hover:underline ml-1">Open plan →</NuxtLink>
              </p>
              <button
                type="button"
                class="mt-2 px-3.5 py-1.5 rounded-full text-[11px] font-mono uppercase tracking-mono bg-ink text-bg hover:opacity-90 transition disabled:opacity-50"
                :disabled="pushing"
                @click="push({ sessionId: scheduled.sessionId })"
              >
                {{ pushing ? 'Pushing…' : 'Push that session to intervals.icu' }}
              </button>
            </div>

            <div v-if="calendar?.pushes.length" class="mt-3 border-t border-line pt-2.5">
              <UiMonoLabel class="mb-1">On your intervals.icu calendar</UiMonoLabel>
              <ul class="divide-y divide-line">
                <li v-for="p in calendar.pushes" :key="p.date" class="flex items-center gap-2 py-1.5 text-[12px]">
                  <span class="font-semibold text-ink-2 w-[92px] shrink-0">{{ dateLabel(p.date) }}</span>
                  <span v-if="p.stale" class="text-warn">changed since push</span>
                  <span v-else-if="p.parseMismatch" class="text-warn">read differently by intervals</span>
                  <span v-else class="text-mute">up to date<template v-if="p.load != null"> · load {{ p.load }}</template></span>
                  <span class="flex-1" />
                  <button
                    v-if="p.stale"
                    type="button"
                    class="text-[11px] font-mono uppercase tracking-mono text-ink hover:underline"
                    :disabled="pushing"
                    @click="push({ date: p.date })"
                  >
                    Update
                  </button>
                  <button
                    type="button"
                    class="text-[11px] font-mono uppercase tracking-mono text-mute hover:text-danger"
                    @click="unpush(p.date)"
                  >
                    Remove
                  </button>
                </li>
              </ul>
            </div>
            <p class="text-[11px] text-mute mt-2.5 leading-snug">
              intervals.icu sends planned workouts to Garmin when “Upload planned workouts” is on (Settings → Connections).
            </p>
          </UiCard>
        </template>
      </WorkoutBuilder>
    </template>
    <div v-else class="mt-4 space-y-4" role="status" aria-label="Loading workout">
      <UiSkeleton class="h-11 max-w-[520px]" />
      <div class="grid lg:grid-cols-2 gap-4">
        <UiSkeleton class="h-[420px]" />
        <UiSkeleton class="h-[420px]" />
      </div>
    </div>
  </div>
</template>

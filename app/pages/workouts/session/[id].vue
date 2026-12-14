<script setup lang="ts">
/**
 * Edit a plan session's workout in the builder. AI sessions open with the
 * text the push converter would send. Saving makes the text the session's
 * source of truth. "Revert" drops it and returns to the AI version. Save &
 * push sends it to intervals.icu → Garmin in one go.
 */
import type { ApiSessionWorkout } from '~~/shared/schemas/workouts'

definePageMeta({ middleware: 'auth' })

const route = useRoute()
const api = useApi()
const { confirm } = useConfirm()
const sessionId = Number(route.params.id)

const data = ref<ApiSessionWorkout | null>(null)
const loadError = ref<string | null>(null)
const title = ref('')
const text = ref('')
const savedText = ref('')
const savedTitle = ref('')
const dirty = computed(() => text.value !== savedText.value || title.value !== savedTitle.value)

function extractError(e: unknown): string {
  const err = e as { data?: { statusMessage?: string }; statusMessage?: string; message?: string }
  return err?.data?.statusMessage || err?.statusMessage || err?.message || 'Something went wrong'
}

async function load() {
  try {
    data.value = await api<ApiSessionWorkout>(`/api/plan/sessions/${sessionId}/workout`)
    title.value = data.value.session.title
    savedTitle.value = title.value
    text.value = data.value.text
    // Generated text isn't saved yet: treat it as unsaved so "Save" is live.
    savedText.value = data.value.origin === 'text' ? data.value.text : ''
  } catch (e) {
    loadError.value = extractError(e)
  }
}
onMounted(load)

useHead(() => ({ title: title.value || 'Edit workout' }))

const busy = ref<null | 'save' | 'push' | 'revert' | 'library'>(null)
const error = ref<string | null>(null)
const notice = ref<{ tone: 'positive' | 'warn'; text: string } | null>(null)

async function save(): Promise<boolean> {
  error.value = null
  try {
    await api(`/api/plan/sessions/${sessionId}/workout`, {
      method: 'PUT',
      body: { text: text.value, title: title.value.trim() || undefined },
    })
    savedText.value = text.value
    savedTitle.value = title.value
    if (data.value) data.value = { ...data.value, origin: 'text' }
    return true
  } catch (e) {
    error.value = extractError(e)
    return false
  }
}

async function onSave() {
  busy.value = 'save'
  notice.value = null
  if (await save()) notice.value = { tone: 'positive', text: 'Saved to your plan.' }
  busy.value = null
  await refreshPush()
}

async function onSaveAndPush() {
  busy.value = 'push'
  notice.value = null
  try {
    if ((dirty.value || data.value?.origin !== 'text') && !(await save())) return
    const res = await api<{ parseDiffs: unknown[]; intervals: { load: number | null } }>('/api/sync/intervals-icu/push', {
      method: 'POST',
      body: { sessionId },
    })
    notice.value = res.parseDiffs.length
      ? { tone: 'warn', text: `Pushed, but intervals reads ${res.parseDiffs.length} thing(s) differently. Use “Check with intervals” to see what.` }
      : {
          tone: 'positive',
          text: `On your intervals.icu calendar, parsed exactly as previewed${res.intervals.load != null ? ` · load ${res.intervals.load}` : ''}. It reaches your watch through intervals' Garmin upload.`,
        }
  } catch (e) {
    error.value = extractError(e)
  } finally {
    busy.value = null
    await refreshPush()
  }
}

async function refreshPush() {
  try {
    const fresh = await api<ApiSessionWorkout>(`/api/plan/sessions/${sessionId}/workout`)
    if (data.value) data.value = { ...data.value, push: fresh.push, origin: fresh.origin }
  } catch {
    // Non-critical.
  }
}

async function onRevert() {
  const ok = await confirm({
    title: 'Go back to the AI version?',
    message: 'This removes your text from the session. The coach plan’s original workout comes back.',
    confirmLabel: 'Revert',
    tone: 'danger',
  })
  if (!ok) return
  busy.value = 'revert'
  try {
    await api(`/api/plan/sessions/${sessionId}/workout`, { method: 'DELETE' })
    await load()
    notice.value = { tone: 'positive', text: 'Back to the AI version.' }
  } catch (e) {
    error.value = extractError(e)
  } finally {
    busy.value = null
  }
}

async function onSaveToLibrary() {
  if (!data.value) return
  busy.value = 'library'
  try {
    await api('/api/workouts', {
      method: 'POST',
      body: { name: title.value.trim() || data.value.session.title, sport: data.value.sport, text: text.value },
    })
    notice.value = { tone: 'positive', text: 'Copied to your workout library.' }
  } catch (e) {
    error.value = extractError(e)
  } finally {
    busy.value = null
  }
}

const dateLabel = computed(() =>
  data.value
    ? new Date(`${data.value.session.scheduledDate}T00:00:00Z`).toLocaleDateString('en-GB', {
        weekday: 'long',
        day: 'numeric',
        month: 'short',
        timeZone: 'UTC',
      })
    : '',
)

onBeforeRouteLeave(async () => {
  if (!dirty.value || busy.value) return true
  return confirm({ title: 'Leave without saving?', message: 'Your changes to this workout will be lost.', confirmLabel: 'Leave', tone: 'danger' })
})
</script>

<template>
  <div class="max-w-[1280px] mx-auto">
    <NuxtLink to="/plan" class="text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink">← Plan</NuxtLink>

    <p v-if="loadError" class="text-danger text-[13px] mt-6">{{ loadError }}</p>
    <div v-else-if="!data" class="mt-4 space-y-4" role="status" aria-label="Loading workout">
      <UiSkeleton class="h-11 max-w-[520px]" />
      <div class="grid lg:grid-cols-2 gap-4">
        <UiSkeleton class="h-[420px]" />
        <UiSkeleton class="h-[420px]" />
      </div>
    </div>
    <template v-else>
      <div class="flex flex-wrap items-end gap-3 mt-2 mb-1">
        <div class="flex-1 min-w-[220px]">
          <div class="flex items-center gap-2 mb-0.5">
            <span class="text-[11px] font-mono uppercase tracking-mono font-semibold" :style="{ color: sportColor(data.session.type) }">
              {{ data.session.type }}
            </span>
            <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2">{{ dateLabel }}</span>
            <UiChipLabel v-if="data.origin === 'generated'" tone="accent" class="!text-[10.5px] !py-0.5 !px-1.5">From AI plan</UiChipLabel>
            <UiChipLabel v-if="data.push && !data.push.stale" tone="positive" dot class="!text-[10.5px] !py-0.5 !px-1.5">On intervals</UiChipLabel>
            <UiChipLabel v-else-if="data.push" tone="warn" class="!text-[10.5px] !py-0.5 !px-1.5">Changed since push</UiChipLabel>
            <NuxtLink v-if="data.activity" :to="`/activities/${data.activity.externalId}`" class="focus-coral rounded-full" :title="`Done: ${data.activity.title}`">
              <UiChipLabel tone="positive" class="!text-[10.5px] !py-0.5 !px-1.5">Done → activity</UiChipLabel>
            </NuxtLink>
          </div>
          <label for="stitle" class="sr-only">Session title</label>
          <input
            id="stitle"
            v-model="title"
            type="text"
            maxlength="120"
            class="w-full bg-transparent font-display font-extrabold tracking-tight text-[22px] md:text-[32px] leading-tight outline-none border-b border-transparent focus:border-line"
          />
        </div>
      </div>
      <p v-if="data.origin === 'generated'" class="text-[12.5px] text-mute mb-4 max-w-[720px]">
        This is the AI plan's workout written out in intervals.icu syntax, exactly what “Push” would send. Edit it and save to
        make your version the one in the plan.
      </p>
      <div v-else class="mb-4" />

      <p v-if="error" class="text-[12.5px] text-danger mb-3" role="alert">{{ error }}</p>

      <WorkoutBuilder v-model="text" :sport="data.sport">
        <template #actions="{ hasSteps }">
          <UiCard tight padding="p-4">
            <div class="flex flex-wrap items-center gap-2">
              <button
                type="button"
                class="px-4 py-2 rounded-full text-[11px] font-mono uppercase tracking-mono border border-ink text-ink hover:bg-ink hover:text-bg transition disabled:opacity-50"
                :disabled="!hasSteps || !!busy || (!dirty && data.origin === 'text')"
                @click="onSave"
              >
                {{ busy === 'save' ? 'Saving…' : !dirty && data.origin === 'text' ? 'Saved' : 'Save to plan' }}
              </button>
              <button
                type="button"
                class="px-4 py-2 rounded-full text-[11px] font-mono uppercase tracking-mono bg-ink text-bg hover:opacity-90 transition disabled:opacity-50"
                :disabled="!hasSteps || !!busy"
                @click="onSaveAndPush"
              >
                {{ busy === 'push' ? 'Pushing…' : dirty || data.origin !== 'text' ? 'Save & push to intervals' : 'Push to intervals' }}
              </button>
              <span class="flex-1" />
              <button
                type="button"
                class="text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink transition disabled:opacity-50"
                :disabled="!hasSteps || !!busy"
                @click="onSaveToLibrary"
              >
                Copy to library
              </button>
              <button
                v-if="data.origin === 'text' && data.session.source === 'plan'"
                type="button"
                class="text-[11px] font-mono uppercase tracking-mono text-mute hover:text-danger transition disabled:opacity-50"
                :disabled="!!busy"
                @click="onRevert"
              >
                Revert to AI
              </button>
            </div>
            <p
              v-if="notice"
              class="text-[12px] mt-2.5 leading-snug"
              :class="notice.tone === 'positive' ? 'text-positive' : 'text-warn'"
              role="status"
            >
              {{ notice.text }}
            </p>
            <p v-if="data.push" class="text-[11px] text-mute mt-2">
              Last pushed {{ new Date(data.push.pushedAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) }}
              <template v-if="data.push.stale"> · changed since, push again to update your watch</template>
              <template v-if="data.push.parseMismatch"> · intervals read that push differently from the preview</template>
            </p>
          </UiCard>
        </template>
      </WorkoutBuilder>
    </template>
  </div>
</template>

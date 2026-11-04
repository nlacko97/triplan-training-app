<script setup lang="ts">
import { SPORT_ICON, sportColor, sportLabel } from '~/utils/sport'
import { errorText, useFriendsList } from './data'
import { dateLabel } from './format'
import {
  RELATIVE_TARGET_HINT,
  SHARED_SPORTS,
  absoluteTargetWarnings,
  type ApiSharedSession,
  type SharedSessionCreateInput,
  type SharedSport,
} from '~~/shared/friends'
import type { ApiPlan } from '~~/shared/schemas/plan'
import type { ApiLibraryWorkout } from '~~/shared/schemas/workouts'

/**
 * "Train with…": sport, when, where, a workout (from my plan / my library /
 * none) and who to invite. Shows the absolute-target warning live: only
 * relative targets (% of threshold, zones) resolve to each friend's own numbers.
 */
export type SessionPrefill = {
  sport?: SharedSport
  title?: string
  date?: string
  durationMin?: number | null
  planSessionId?: number
}

const props = defineProps<{ open: boolean; prefill?: SessionPrefill | null }>()
const emit = defineEmits<{
  close: []
  created: [payload: { session: ApiSharedSession; warnings: string[] }]
}>()

const api = useApi()
const { data: friendList, refresh: refreshFriends } = useFriendsList()
const friends = computed(() => friendList.value?.friends ?? [])

type PlanChoice = { id: number; type: string; title: string; scheduledDate: string; durationMin: number | null; text: string | null }
const planChoices = ref<PlanChoice[]>([])
const library = ref<ApiLibraryWorkout[]>([])

const sport = ref<SharedSport>('run')
const title = ref('')
const date = ref('')
const startTime = ref('')
const location = ref('')
const note = ref('')
const durationMin = ref<number | null>(null)
const sourceKind = ref<'none' | 'plan' | 'library'>('none')
const planSessionId = ref<number | null>(null)
const libraryId = ref<number | null>(null)
const invitees = ref<string[]>([])
const submitting = ref(false)
const error = ref<string | null>(null)

watch(
  () => props.open,
  async (open) => {
    if (!open) return
    const p = props.prefill ?? {}
    sport.value = p.sport ?? 'run'
    title.value = p.title ?? ''
    date.value = p.date ?? localTodayIso()
    startTime.value = ''
    location.value = ''
    note.value = ''
    durationMin.value = p.durationMin ?? null
    sourceKind.value = p.planSessionId ? 'plan' : 'none'
    planSessionId.value = p.planSessionId ?? null
    libraryId.value = null
    invitees.value = []
    error.value = null
    refreshFriends()
    const [plan, lib] = await Promise.all([
      api<{ plan: ApiPlan | null }>('/api/plan/active').catch(() => ({ plan: null })),
      api<{ workouts: ApiLibraryWorkout[] }>('/api/workouts').catch(() => ({ workouts: [] })),
    ])
    const today = localTodayIso()
    planChoices.value = (plan.plan?.sessions ?? [])
      .filter((s) => (s.type === 'run' || s.type === 'bike' || s.type === 'swim') && (s.scheduledDate >= today || s.id === p.planSessionId))
      .map((s) => ({
        id: s.id,
        type: s.type,
        title: s.title,
        scheduledDate: s.scheduledDate,
        durationMin: s.durationMin,
        text: s.target?.workoutText?.trim() ? s.target.workoutText : null,
      }))
      .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate))
    library.value = lib.workouts
  },
  { immediate: true },
)

const planOptions = computed(() => planChoices.value.filter((s) => s.type === sport.value))
const libraryOptions = computed(() => library.value.filter((w) => w.sport === sport.value))
// Switching sport invalidates a workout chosen for the other one.
watch(sport, () => {
  if (!planOptions.value.some((s) => s.id === planSessionId.value)) planSessionId.value = null
  if (!libraryOptions.value.some((w) => w.id === libraryId.value)) libraryId.value = null
})

function pickPlan(id: number | null) {
  planSessionId.value = id
  const s = planChoices.value.find((x) => x.id === id)
  if (s) {
    if (!title.value) title.value = s.title
    date.value = s.scheduledDate
    durationMin.value = s.durationMin
  }
}
function pickLibrary(id: number | null) {
  libraryId.value = id
  const w = library.value.find((x) => x.id === id)
  if (w && !title.value) title.value = w.name
}

const chosenText = computed<string | null>(() => {
  if (sourceKind.value === 'plan') return planChoices.value.find((s) => s.id === planSessionId.value)?.text ?? null
  if (sourceKind.value === 'library') return library.value.find((w) => w.id === libraryId.value)?.text ?? null
  return null
})
const warnings = computed(() => (chosenText.value ? absoluteTargetWarnings(chosenText.value, sport.value) : []))
const sourceIncomplete = computed(
  () => (sourceKind.value === 'plan' && !planSessionId.value) || (sourceKind.value === 'library' && !libraryId.value),
)
const canSubmit = computed(
  () => title.value.trim().length >= 2 && !!date.value && invitees.value.length > 0 && !sourceIncomplete.value && !submitting.value,
)

async function submit() {
  if (!canSubmit.value) return
  submitting.value = true
  error.value = null
  const source =
    sourceKind.value === 'plan'
      ? { kind: 'plan_session' as const, planSessionId: planSessionId.value! }
      : sourceKind.value === 'library'
        ? { kind: 'library' as const, workoutId: libraryId.value! }
        : { kind: 'none' as const }
  const body: Partial<SharedSessionCreateInput> = {
    sport: sport.value,
    title: title.value.trim(),
    date: date.value,
    startTime: startTime.value || null,
    location: location.value.trim() || null,
    note: note.value.trim() || null,
    durationMin: durationMin.value || null,
    source,
    inviteeIds: invitees.value,
  }
  try {
    const res = await api<{ session: ApiSharedSession; warnings: string[] }>('/api/friends/sessions', { method: 'POST', body })
    emit('created', res)
  } catch (e) {
    error.value = errorText(e, 'Couldn’t create the session.')
  } finally {
    submitting.value = false
  }
}

const field =
  'w-full bg-bg border border-line rounded-card-tight px-3.5 py-2.5 text-[14px] focus:outline-none focus:border-ink'
</script>

<template>
  <PlanDialogShell :open="open" title="Train with a friend" subtitle="One workout, each athlete's own numbers." @close="emit('close')">
    <!-- No friends yet: the sheet becomes an invitation. -->
    <div v-if="!friends.length" class="space-y-3">
      <p class="text-[13.5px] text-mute leading-relaxed">You need a friend on TriPlan first. Send them your link; when they open it you're connected.</p>
      <FriendsInviteCard variant="card" />
    </div>

    <form v-else class="space-y-4" @submit.prevent="submit">
      <fieldset>
        <legend class="mb-1.5 text-[11px] font-mono uppercase tracking-mono text-mute">Sport</legend>
        <div class="flex gap-2" role="radiogroup" aria-label="Sport">
          <button
            v-for="s in SHARED_SPORTS"
            :key="s"
            type="button"
            role="radio"
            :aria-checked="sport === s"
            class="flex-1 inline-flex items-center justify-center gap-2 rounded-full border px-3 py-2 text-[13px] font-medium transition focus-coral"
            :class="sport === s ? 'text-white border-transparent' : 'border-line text-ink-2 hover:border-ink'"
            :style="sport === s ? { background: sportColor(s) } : undefined"
            @click="sport = s"
          >
            <svg viewBox="0 0 24 24" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="SPORT_ICON[s]" /></svg>
            {{ sportLabel(s) }}
          </button>
        </div>
      </fieldset>

      <label class="block">
        <span class="mb-1.5 block text-[11px] font-mono uppercase tracking-mono text-mute">Title</span>
        <input v-model="title" type="text" required minlength="2" maxlength="120" placeholder="Saturday track session" :class="field" />
      </label>

      <div class="grid grid-cols-2 gap-3">
        <label class="block">
          <span class="mb-1.5 block text-[11px] font-mono uppercase tracking-mono text-mute">Date</span>
          <input v-model="date" type="date" required :class="field" />
        </label>
        <label class="block">
          <span class="mb-1.5 block text-[11px] font-mono uppercase tracking-mono text-mute">Meet at</span>
          <input v-model="startTime" type="time" :class="field" />
        </label>
      </div>

      <label class="block">
        <span class="mb-1.5 block text-[11px] font-mono uppercase tracking-mono text-mute">Place</span>
        <input v-model="location" type="text" maxlength="160" placeholder="Stadium track, lane 3" :class="field" />
      </label>

      <label class="block">
        <span class="mb-1.5 block text-[11px] font-mono uppercase tracking-mono text-mute">Note</span>
        <textarea v-model="note" rows="2" maxlength="500" placeholder="Coffee after?" :class="field" />
      </label>

      <fieldset>
        <legend class="mb-1.5 text-[11px] font-mono uppercase tracking-mono text-mute">Workout</legend>
        <div class="flex gap-1.5 mb-2" role="radiogroup" aria-label="Workout source">
          <button
            v-for="o in ([['none', 'Just meet up'], ['plan', 'From my plan'], ['library', 'From my library']] as const)"
            :key="o[0]"
            type="button"
            role="radio"
            :aria-checked="sourceKind === o[0]"
            class="px-3 py-1.5 rounded-full text-[11px] font-mono uppercase tracking-mono border transition focus-coral"
            :class="sourceKind === o[0] ? 'bg-ink text-bg border-ink' : 'border-line text-mute hover:text-ink'"
            @click="sourceKind = o[0]"
          >
            {{ o[1] }}
          </button>
        </div>
        <select v-if="sourceKind === 'plan'" :value="planSessionId ?? ''" :class="field" aria-label="Plan session" @change="pickPlan(Number(($event.target as HTMLSelectElement).value) || null)">
          <option value="">{{ planOptions.length ? 'Choose a session…' : `No upcoming ${sport} sessions in your plan` }}</option>
          <option v-for="s in planOptions" :key="s.id" :value="s.id">{{ dateLabel(s.scheduledDate) }} · {{ s.title }}{{ s.text ? '' : ' (no steps)' }}</option>
        </select>
        <select v-else-if="sourceKind === 'library'" :value="libraryId ?? ''" :class="field" aria-label="Library workout" @change="pickLibrary(Number(($event.target as HTMLSelectElement).value) || null)">
          <option value="">{{ libraryOptions.length ? 'Choose a workout…' : `No ${sport} workouts saved yet` }}</option>
          <option v-for="w in libraryOptions" :key="w.id" :value="w.id">{{ w.name }}</option>
        </select>
        <p v-else class="text-[12.5px] text-mute leading-snug">An unstructured meet-up, like “easy long ride, coffee stop”.</p>

        <p v-for="w in warnings" :key="w" class="mt-2 rounded-card-tight bg-warn-soft text-warn px-3 py-2 text-[12.5px] leading-snug" role="status">
          {{ w }} Use % of threshold or zones instead if you want it to fit each of you.
        </p>
        <p v-if="chosenText && !warnings.length" class="mt-2 text-[12.5px] text-positive leading-snug">{{ RELATIVE_TARGET_HINT }}</p>
      </fieldset>

      <fieldset>
        <legend class="mb-1.5 text-[11px] font-mono uppercase tracking-mono text-mute">Invite</legend>
        <ul class="flex flex-wrap gap-2">
          <li v-for="f in friends" :key="f.id">
            <label
              class="inline-flex items-center gap-2 rounded-full border pl-1.5 pr-3.5 py-1.5 text-[13px] cursor-pointer transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent"
              :class="invitees.includes(f.id) ? 'border-ink bg-ink text-bg' : 'border-line hover:border-ink'"
            >
              <input v-model="invitees" type="checkbox" :value="f.id" class="sr-only" />
              <UiUserAvatar :size="24" :name="f.name" :image="f.image" />
              {{ f.name }}
            </label>
          </li>
        </ul>
      </fieldset>

      <p v-if="error" class="text-[12.5px] font-mono text-warn" role="alert">{{ error }}</p>

      <div class="flex justify-end gap-2 pt-1">
        <button type="button" class="rounded-full border border-line px-4 py-2.5 text-[13px] hover:border-ink focus-coral" @click="emit('close')">Cancel</button>
        <button type="submit" class="rounded-full bg-ink text-bg px-5 py-2.5 text-[13px] font-medium disabled:opacity-40 focus-coral" :disabled="!canSubmit">
          {{ submitting ? 'Sending…' : 'Send invite' }}
        </button>
      </div>
    </form>
  </PlanDialogShell>
</template>

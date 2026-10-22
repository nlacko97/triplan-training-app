<script setup lang="ts">
import type { ApiPlanSession, PlanSessionType, SessionTarget } from '~~/shared/schemas/plan'
import type {
  CustomSessionCreateInput,
  CustomSessionPayload,
} from '~~/shared/schemas/sessionLog'

/**
 * Add a brand-new custom session or edit an existing one. `existing === null`
 * means "create new"; in that case `weekNumber` is required so we know which
 * week to insert into.
 *
 * Edit mode emits `submit-override` with a partial CustomSessionPayload that
 * only contains fields the user actually changed (description and durationMin
 * can be explicitly cleared, so they're emitted on every save).
 *
 * Create mode emits `submit-create` with a full CustomSessionCreateInput.
 */
const props = defineProps<{
  open: boolean
  existing: ApiPlanSession | null
  /** Used in create mode only. */
  weekNumber: number | null
  /** Used in create mode to seed a default scheduled day. */
  defaultDayOfWeek?: number
}>()

const emit = defineEmits<{
  close: []
  'submit-create': [input: CustomSessionCreateInput]
  'submit-override': [input: CustomSessionPayload]
  'clear-override': []
}>()

const TYPE_OPTIONS: PlanSessionType[] = ['swim', 'bike', 'run', 'strength', 'brick', 'rest', 'test']
const DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

const dayOfWeek = ref<number>(1)
const type = ref<PlanSessionType>('run')
const title = ref('')
const description = ref('')
const durationMin = ref<number | null>(null)
const targetZone = ref('')
const targetRpe = ref<number | null>(null)
const targetPace = ref('')
const targetPower = ref('')
const targetHr = ref('')
const targetDistance = ref<number | null>(null)
const targetIntervals = ref('')
const targetNotes = ref('')
const submitting = ref(false)

watch(
  () => [props.open, props.existing?.id, props.weekNumber] as const,
  ([open]) => {
    if (!open) return
    if (props.existing) {
      const e = props.existing
      const t = e.target ?? {}
      dayOfWeek.value = e.dayOfWeek
      type.value = e.type
      title.value = e.title
      description.value = e.description ?? ''
      durationMin.value = e.durationMin
      targetZone.value = t.zone ?? ''
      targetRpe.value = typeof t.rpe === 'number' ? t.rpe : null
      targetPace.value = t.pacePerKm ?? ''
      targetPower.value = t.power ?? ''
      targetHr.value = t.heartRate ?? ''
      targetDistance.value = typeof t.distanceKm === 'number' ? t.distanceKm : null
      targetIntervals.value = t.intervals ?? ''
      targetNotes.value = t.notes ?? ''
    } else {
      dayOfWeek.value = props.defaultDayOfWeek ?? 1
      type.value = 'run'
      title.value = ''
      description.value = ''
      durationMin.value = null
      targetZone.value = ''
      targetRpe.value = null
      targetPace.value = ''
      targetPower.value = ''
      targetHr.value = ''
      targetDistance.value = null
      targetIntervals.value = ''
      targetNotes.value = ''
    }
  },
  { immediate: true },
)

const isEdit = computed(() => !!props.existing)

function buildTarget(): SessionTarget {
  // The form only edits the summary fields. Keep the workout itself (blocks
  // and builder text), which is edited in the workout builder.
  const prev = props.existing?.target
  const t: SessionTarget = {
    ...(prev?.structure ? { structure: prev.structure } : {}),
    ...(prev?.workoutText ? { workoutText: prev.workoutText } : {}),
  }
  if (targetZone.value.trim()) t.zone = targetZone.value.trim()
  if (typeof targetRpe.value === 'number') t.rpe = targetRpe.value
  if (targetPace.value.trim()) t.pacePerKm = targetPace.value.trim()
  if (targetPower.value.trim()) t.power = targetPower.value.trim()
  if (targetHr.value.trim()) t.heartRate = targetHr.value.trim()
  if (typeof targetDistance.value === 'number') t.distanceKm = targetDistance.value
  if (targetIntervals.value.trim()) t.intervals = targetIntervals.value.trim()
  if (targetNotes.value.trim()) t.notes = targetNotes.value.trim()
  return t
}

async function onSubmit() {
  if (submitting.value) return
  if (!title.value.trim()) return
  submitting.value = true
  try {
    if (isEdit.value) {
      emit('submit-override', {
        type: type.value,
        title: title.value.trim(),
        description: description.value.trim() ? description.value.trim() : null,
        durationMin: durationMin.value ?? null,
        target: buildTarget(),
      })
    } else {
      if (props.weekNumber == null) return
      emit('submit-create', {
        weekNumber: props.weekNumber,
        dayOfWeek: dayOfWeek.value,
        type: type.value,
        title: title.value.trim(),
        description: description.value.trim() ? description.value.trim() : null,
        durationMin: durationMin.value ?? null,
        target: buildTarget(),
      })
    }
  } finally {
    submitting.value = false
  }
}

const subtitle = computed(() => {
  if (props.existing) return `${props.existing.title} · Week ${props.existing.weekNumber}`
  if (props.weekNumber != null) return `Week ${props.weekNumber}`
  return null
})

const canRemoveOverride = computed(() => props.existing?.overridden === true)
</script>

<template>
  <PlanDialogShell
    :open="open"
    :title="isEdit ? 'Edit session' : 'Add custom session'"
    :subtitle="subtitle"
    @close="emit('close')"
  >
    <form class="space-y-5" @submit.prevent="onSubmit">
      <!-- Day picker (create mode only) -->
      <div v-if="!isEdit">
        <UiMonoLabel class="mb-2">Day</UiMonoLabel>
        <div class="grid grid-cols-7 gap-1">
          <button
            v-for="(label, i) in DAY_LABELS"
            :key="i"
            type="button"
            class="py-2 text-[11px] font-mono uppercase tracking-mono rounded border transition"
            :class="dayOfWeek === i + 1 ? 'bg-ink text-bg border-ink' : 'bg-bg border-line text-mute hover:border-ink'"
            @click="dayOfWeek = i + 1"
          >
            {{ label }}
          </button>
        </div>
      </div>

      <!-- Type -->
      <div>
        <UiMonoLabel class="mb-2">Type</UiMonoLabel>
        <div class="grid grid-cols-4 gap-1.5">
          <button
            v-for="t in TYPE_OPTIONS"
            :key="t"
            type="button"
            class="py-2 text-[11px] font-mono uppercase tracking-mono rounded border transition capitalize"
            :class="type === t ? 'bg-ink text-bg border-ink' : 'bg-bg border-line text-mute hover:border-ink'"
            @click="type = t"
          >
            {{ t }}
          </button>
        </div>
      </div>

      <!-- Title / description / duration -->
      <div class="space-y-3">
        <div>
          <UiMonoLabel class="mb-2">Title</UiMonoLabel>
          <input
            v-model="title"
            type="text"
            maxlength="120"
            required
            class="w-full bg-bg border border-line rounded-card-tight px-3 py-2.5 text-[14px] font-medium focus:outline-none focus:border-ink"
            placeholder="e.g., Long run with progression"
          />
        </div>
        <div>
          <UiMonoLabel class="mb-2">Description</UiMonoLabel>
          <textarea
            v-model="description"
            rows="3"
            maxlength="800"
            placeholder="Optional context — pacing, route, fuelling, etc."
            class="w-full bg-bg border border-line rounded-card-tight px-3 py-2.5 text-[13px] leading-relaxed focus:outline-none focus:border-ink resize-none"
          />
        </div>
        <div>
          <UiMonoLabel class="mb-2">Duration (min)</UiMonoLabel>
          <input
            v-model.number="durationMin"
            type="number"
            min="0"
            max="600"
            inputmode="numeric"
            class="w-full bg-bg border border-line rounded-card-tight px-3 py-2.5 font-mono text-[14px] focus:outline-none focus:border-ink"
            placeholder="optional"
          />
        </div>
      </div>

      <!-- Targets -->
      <details class="bg-bg rounded-card-tight border border-line">
        <summary class="px-4 py-3 cursor-pointer text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink">
          Targets &amp; pacing
        </summary>
        <div class="px-4 pb-4 pt-1 grid grid-cols-2 gap-3">
          <label class="block">
            <span class="block text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-1">Zone</span>
            <input v-model="targetZone" type="text" maxlength="40" class="w-full bg-card border border-line rounded px-2.5 py-2 text-[13px] font-mono focus:outline-none focus:border-ink" placeholder="Z2" />
          </label>
          <label class="block">
            <span class="block text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-1">RPE</span>
            <input v-model.number="targetRpe" type="number" min="1" max="10" class="w-full bg-card border border-line rounded px-2.5 py-2 text-[13px] font-mono focus:outline-none focus:border-ink" />
          </label>
          <label class="block">
            <span class="block text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-1">Pace /km</span>
            <input v-model="targetPace" type="text" maxlength="20" class="w-full bg-card border border-line rounded px-2.5 py-2 text-[13px] font-mono focus:outline-none focus:border-ink" placeholder="5:10" />
          </label>
          <label class="block">
            <span class="block text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-1">Power</span>
            <input v-model="targetPower" type="text" maxlength="40" class="w-full bg-card border border-line rounded px-2.5 py-2 text-[13px] font-mono focus:outline-none focus:border-ink" placeholder="180-210W" />
          </label>
          <label class="block">
            <span class="block text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-1">HR</span>
            <input v-model="targetHr" type="text" maxlength="40" class="w-full bg-card border border-line rounded px-2.5 py-2 text-[13px] font-mono focus:outline-none focus:border-ink" placeholder="140-155" />
          </label>
          <label class="block">
            <span class="block text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-1">Distance km</span>
            <input v-model.number="targetDistance" type="number" min="0" max="400" step="0.1" class="w-full bg-card border border-line rounded px-2.5 py-2 text-[13px] font-mono focus:outline-none focus:border-ink" />
          </label>
          <label class="block col-span-2">
            <span class="block text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-1">Intervals</span>
            <input v-model="targetIntervals" type="text" maxlength="200" class="w-full bg-card border border-line rounded px-2.5 py-2 text-[13px] font-mono focus:outline-none focus:border-ink" placeholder="5×4min @ Z4, 2min easy" />
          </label>
          <label class="block col-span-2">
            <span class="block text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-1">Notes</span>
            <input v-model="targetNotes" type="text" maxlength="600" class="w-full bg-card border border-line rounded px-2.5 py-2 text-[13px] font-mono focus:outline-none focus:border-ink" />
          </label>
        </div>
      </details>

      <div class="flex items-center justify-between pt-1">
        <button
          v-if="canRemoveOverride"
          type="button"
          class="text-[11px] font-mono uppercase tracking-mono text-mute hover:text-warn transition"
          @click="emit('clear-override')"
        >
          Restore AI version
        </button>
        <div class="flex items-center gap-2 ml-auto">
          <button
            type="button"
            class="px-4 py-2.5 rounded-card-tight text-[13px] text-mute hover:text-ink transition"
            @click="emit('close')"
          >
            Cancel
          </button>
          <button
            type="submit"
            :disabled="submitting || !title.trim()"
            class="px-5 py-2.5 rounded-card-tight bg-ink text-bg text-[13px] font-medium hover:bg-ink-2 transition disabled:opacity-50"
          >
            {{ isEdit ? 'Save changes' : 'Add session' }}
          </button>
        </div>
      </div>
    </form>
  </PlanDialogShell>
</template>

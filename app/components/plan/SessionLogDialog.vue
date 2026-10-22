<script setup lang="ts">
import type { ApiPlanSession, ApiSessionLogEntry } from '~~/shared/schemas/plan'
import type { SessionLogInput, SessionLogStatus } from '~~/shared/schemas/sessionLog'

/**
 * Log completion / skip detail for one session. The parent decides what
 * happens to local state when `submit` fires — this dialog only knows how to
 * collect a SessionLogInput.
 */
const props = defineProps<{
  open: boolean
  session: ApiPlanSession | null
  existing: ApiSessionLogEntry | null
}>()

const emit = defineEmits<{
  close: []
  submit: [input: SessionLogInput]
  clear: []
}>()

const status = ref<SessionLogStatus>('completed')
const actualDurationMin = ref<number | null>(null)
const rpe = ref<number | null>(null)
const notes = ref('')
const submitting = ref(false)

// Seed from `existing` whenever the dialog opens or switches sessions.
watch(
  () => [props.open, props.session?.id] as const,
  ([open]) => {
    if (!open) return
    if (props.existing) {
      status.value = props.existing.status
      actualDurationMin.value = props.existing.actualDurationMin
      rpe.value = props.existing.rpe
      notes.value = props.existing.notes ?? ''
    } else {
      status.value = 'completed'
      actualDurationMin.value = props.session?.durationMin ?? null
      rpe.value = null
      notes.value = ''
    }
  },
  { immediate: true },
)

const rpeOptions = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const

async function onSubmit() {
  if (submitting.value) return
  submitting.value = true
  try {
    emit('submit', {
      status: status.value,
      actualDurationMin: actualDurationMin.value,
      rpe: status.value === 'completed' ? rpe.value : null,
      notes: notes.value.trim() ? notes.value.trim() : null,
    })
  } finally {
    submitting.value = false
  }
}

const subtitle = computed(() => {
  if (!props.session) return null
  const day = new Date(`${props.session.scheduledDate}T00:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
  })
  return `${day} · ${props.session.title}`
})
</script>

<template>
  <PlanDialogShell
    :open="open"
    :title="existing ? 'Edit completion' : 'Log session'"
    :subtitle="subtitle"
    @close="emit('close')"
  >
    <form class="space-y-5" @submit.prevent="onSubmit">
      <!-- Status toggle -->
      <div>
        <UiMonoLabel class="mb-2">Status</UiMonoLabel>
        <div class="grid grid-cols-2 gap-2">
          <button
            type="button"
            class="px-4 py-3 rounded-card-tight text-[13px] font-medium border transition"
            :class="status === 'completed' ? 'bg-positive text-bg border-positive' : 'bg-bg border-line text-mute hover:border-ink'"
            @click="status = 'completed'"
          >
            ✓ Completed
          </button>
          <button
            type="button"
            class="px-4 py-3 rounded-card-tight text-[13px] font-medium border transition"
            :class="status === 'skipped' ? 'bg-warn text-bg border-warn' : 'bg-bg border-line text-mute hover:border-ink'"
            @click="status = 'skipped'"
          >
            ✕ Skipped
          </button>
        </div>
      </div>

      <!-- Actual duration -->
      <div>
        <UiMonoLabel class="mb-2">Actual duration (min)</UiMonoLabel>
        <input
          v-model.number="actualDurationMin"
          type="number"
          min="0"
          max="900"
          inputmode="numeric"
          class="w-full bg-bg border border-line rounded-card-tight px-3 py-2.5 font-mono text-[14px] focus:outline-none focus:border-ink"
          :placeholder="session?.durationMin ? String(session.durationMin) : 'optional'"
        />
      </div>

      <!-- RPE (completed only) -->
      <div v-if="status === 'completed'">
        <div class="flex items-center justify-between mb-2">
          <UiMonoLabel>RPE</UiMonoLabel>
          <span class="text-[11px] font-mono text-mute-2">1 easy · 10 max</span>
        </div>
        <div class="grid grid-cols-10 gap-1">
          <button
            v-for="n in rpeOptions"
            :key="n"
            type="button"
            class="aspect-square rounded text-[11px] font-mono font-semibold border transition"
            :class="rpe === n ? 'bg-ink text-bg border-ink' : 'bg-bg border-line text-mute hover:border-ink'"
            @click="rpe = rpe === n ? null : n"
          >
            {{ n }}
          </button>
        </div>
      </div>

      <!-- Notes -->
      <div>
        <UiMonoLabel class="mb-2">Notes</UiMonoLabel>
        <textarea
          v-model="notes"
          rows="3"
          maxlength="2000"
          placeholder="How did it feel? Anything to flag for next time?"
          class="w-full bg-bg border border-line rounded-card-tight px-3 py-2.5 text-[13px] leading-relaxed focus:outline-none focus:border-ink resize-none"
        />
      </div>

      <!-- Actions -->
      <div class="flex items-center justify-between pt-1">
        <button
          v-if="existing"
          type="button"
          class="text-[11px] font-mono uppercase tracking-mono text-mute hover:text-warn transition"
          @click="emit('clear')"
        >
          Remove log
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
            :disabled="submitting"
            class="px-5 py-2.5 rounded-card-tight bg-ink text-bg text-[13px] font-medium hover:bg-ink-2 transition disabled:opacity-50"
          >
            {{ existing ? 'Update' : 'Save' }}
          </button>
        </div>
      </div>
    </form>
  </PlanDialogShell>
</template>

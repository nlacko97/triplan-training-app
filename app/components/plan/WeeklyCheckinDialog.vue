<script setup lang="ts">
import type { ApiWeeklyCheckinEntry } from '~~/shared/schemas/plan'
import type { WeeklyCheckinInput } from '~~/shared/schemas/sessionLog'

const props = defineProps<{
  open: boolean
  weekNumber: number | null
  weekFocus?: string | null
  weekStartDate?: string | null
  existing: ApiWeeklyCheckinEntry | null
}>()

const emit = defineEmits<{
  close: []
  submit: [input: WeeklyCheckinInput]
}>()

const sleep = ref<number | null>(null)
const soreness = ref<number | null>(null)
const motivation = ref<number | null>(null)
const comments = ref('')
const submitting = ref(false)

watch(
  () => [props.open, props.weekNumber] as const,
  ([open]) => {
    if (!open) return
    sleep.value = props.existing?.sleep ?? null
    soreness.value = props.existing?.soreness ?? null
    motivation.value = props.existing?.motivation ?? null
    comments.value = props.existing?.comments ?? ''
  },
  { immediate: true },
)

const scaleOptions = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const

const subtitle = computed(() => {
  if (props.weekNumber == null) return null
  const dateLabel = props.weekStartDate
    ? new Date(`${props.weekStartDate}T00:00:00Z`).toLocaleDateString('en-US', {
        day: '2-digit',
        month: 'short',
      })
    : null
  return [`Week ${props.weekNumber}`, dateLabel, props.weekFocus].filter(Boolean).join(' · ')
})

async function onSubmit() {
  if (submitting.value) return
  submitting.value = true
  try {
    emit('submit', {
      sleep: sleep.value,
      soreness: soreness.value,
      motivation: motivation.value,
      comments: comments.value.trim() ? comments.value.trim() : null,
    })
  } finally {
    submitting.value = false
  }
}

type Scale = {
  label: string
  ref: { value: number | null }
  low: string
  high: string
}

const scales = computed<Scale[]>(() => [
  { label: 'Sleep quality', ref: sleep, low: 'Poor', high: 'Great' },
  { label: 'Soreness', ref: soreness, low: 'Fresh', high: 'Wrecked' },
  { label: 'Motivation', ref: motivation, low: 'Flat', high: 'Fired up' },
])
</script>

<template>
  <PlanDialogShell
    :open="open"
    :title="existing ? 'Edit weekly check-in' : 'Weekly check-in'"
    :subtitle="subtitle"
    @close="emit('close')"
  >
    <form class="space-y-5" @submit.prevent="onSubmit">
      <div v-for="(scale, i) in scales" :key="i">
        <div class="flex items-center justify-between mb-2">
          <UiMonoLabel>{{ scale.label }}</UiMonoLabel>
          <span class="text-[11px] font-mono text-mute-2">
            {{ scale.low }} · {{ scale.high }}
          </span>
        </div>
        <div class="grid grid-cols-10 gap-1">
          <button
            v-for="n in scaleOptions"
            :key="n"
            type="button"
            class="aspect-square rounded text-[11px] font-mono font-semibold border transition"
            :class="scale.ref.value === n ? 'bg-ink text-bg border-ink' : 'bg-bg border-line text-mute hover:border-ink'"
            @click="scale.ref.value = scale.ref.value === n ? null : n"
          >
            {{ n }}
          </button>
        </div>
      </div>

      <div>
        <UiMonoLabel class="mb-2">Comments</UiMonoLabel>
        <textarea
          v-model="comments"
          rows="4"
          maxlength="2000"
          placeholder="What stood out this week? Any niggles, wins, or context for next week?"
          class="w-full bg-bg border border-line rounded-card-tight px-3 py-2.5 text-[13px] leading-relaxed focus:outline-none focus:border-ink resize-none"
        />
      </div>

      <div class="flex items-center justify-end gap-2 pt-1">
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
          {{ existing ? 'Update' : 'Save check-in' }}
        </button>
      </div>
    </form>
  </PlanDialogShell>
</template>

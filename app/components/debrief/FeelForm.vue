<script setup lang="ts">
import type { ApiDebrief, DebriefFeelInput } from '~~/shared/schemas/debrief'
import { NOTE_KINDS, NOTE_KIND_LABELS, type NoteKind } from '~~/shared/schemas/notes'

/**
 * "How did it feel?": RPE 1-10 plus one line, saved on the activity
 * (activity_debriefs) where the coach reads it. Optionally the line also goes
 * into the coach's notebook (e.g. a niggle that should outlive this session).
 */
const props = defineProps<{ externalId: string; initial?: ApiDebrief['feel'] | null; compact?: boolean }>()
const emit = defineEmits<{ saved: [debrief: ApiDebrief] }>()

const api = useApi()
const rpe = ref<number | null>(props.initial?.rpe ?? null)
const note = ref(props.initial?.note ?? '')
const toNotebook = ref(false)
const kind = ref<NoteKind>('injury')
const busy = ref(false)
const error = ref<string | null>(null)

const RPE_HINT: Record<number, string> = {
  1: 'very easy',
  3: 'easy',
  5: 'steady',
  7: 'hard',
  9: 'very hard',
  10: 'max',
}
const hint = computed(() => {
  if (rpe.value === null) return 'Effort, 1 (very easy) to 10 (max)'
  const keys = Object.keys(RPE_HINT).map(Number)
  const k = keys.filter((x) => x <= rpe.value!).at(-1) ?? 1
  return `RPE ${rpe.value}: ${RPE_HINT[k]}`
})
const canSave = computed(() => !busy.value && (rpe.value !== null || note.value.trim().length > 0))

async function save() {
  if (!canSave.value) return
  busy.value = true
  error.value = null
  try {
    const body: DebriefFeelInput = {
      rpe: rpe.value,
      note: note.value.trim() || null,
      saveAs: toNotebook.value && note.value.trim() ? kind.value : null,
    }
    const res = await api<{ debrief: ApiDebrief }>(`/api/activities/${props.externalId}/debrief/feel`, { method: 'POST', body })
    emit('saved', res.debrief)
  } catch (e) {
    const d = (e as { data?: { statusMessage?: string } }).data
    error.value = d?.statusMessage ?? 'Could not save.'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <form class="space-y-2.5" @submit.prevent="save">
    <div>
      <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 mb-1.5">
        <span class="text-[11px] font-mono uppercase tracking-mono text-mute whitespace-nowrap">How did it feel?</span>
        <span class="text-[11px] font-mono text-mute-2 whitespace-nowrap">{{ hint }}</span>
      </div>
      <div :class="compact ? 'grid grid-cols-10 gap-1 sm:flex sm:gap-1.5' : 'grid grid-cols-10 gap-1'" role="radiogroup" aria-label="RPE">
        <button
          v-for="n in 10"
          :key="n"
          type="button"
          role="radio"
          :aria-checked="rpe === n"
          class="border text-[12px] font-mono tabular-nums transition"
          :class="[
            compact ? 'h-8 rounded-full sm:w-8' : 'h-8 rounded-[8px]',
            rpe === n ? 'bg-ink text-bg border-ink' : 'border-line text-ink-2 hover:border-accent',
          ]"
          @click="rpe = rpe === n ? null : n"
        >
          {{ n }}
        </button>
      </div>
    </div>
    <input
      v-model="note"
      type="text"
      maxlength="280"
      placeholder="One line: legs heavy, knee fine, felt easy…"
      aria-label="How it felt"
      class="w-full border text-[13px] text-ink-2 placeholder:text-mute-2 focus:outline-none focus:border-accent"
      :class="compact ? 'bg-transparent border-transparent border-b-line rounded-none px-0 py-1.5' : 'bg-bg border-line rounded-card-tight px-3 py-2'"
    >
    <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
      <label class="inline-flex items-center gap-2 text-[12px] text-mute cursor-pointer select-none">
        <input v-model="toNotebook" type="checkbox" class="accent-[var(--accent)]" :disabled="!note.trim()">
        Save to my coach's notebook
      </label>
      <select
        v-if="toNotebook"
        v-model="kind"
        aria-label="Notebook section"
        class="bg-bg border border-line rounded-[8px] px-2 py-1 text-[12px] text-ink-2"
      >
        <option v-for="k in NOTE_KINDS" :key="k" :value="k">{{ NOTE_KIND_LABELS[k] }}</option>
      </select>
      <button
        type="submit"
        class="ml-auto px-4 py-1.5 rounded-card-tight text-[12.5px] font-medium bg-ink text-bg hover:bg-ink-2 transition disabled:bg-line disabled:text-mute disabled:cursor-not-allowed"
        :disabled="!canSave"
      >
        {{ busy ? 'Saving…' : 'Save' }}
      </button>
    </div>
    <p v-if="error" class="text-[12px] text-warn">{{ error }}</p>
  </form>
</template>

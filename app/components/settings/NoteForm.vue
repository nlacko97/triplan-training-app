<script setup lang="ts">
import { NOTE_KINDS, NOTE_KIND_LABELS, type NoteCreateInput, type NoteKind } from '~~/shared/schemas/notes'

/** Add / edit one notebook note. Emits the full create payload. */
const props = defineProps<{
  initial?: Partial<NoteCreateInput>
  submitLabel: string
  saving?: boolean
}>()
const emit = defineEmits<{ submit: [NoteCreateInput]; cancel: [] }>()

const form = reactive({
  kind: (props.initial?.kind ?? 'test_result') as NoteKind,
  title: props.initial?.title ?? '',
  body: props.initial?.body ?? '',
  effectiveDate: props.initial?.effectiveDate ?? '',
  expiresAt: props.initial?.expiresAt ?? '',
})

const kindOptions = NOTE_KINDS.map((k) => ({ value: k, label: NOTE_KIND_LABELS[k] }))
const field =
  'w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm focus:outline-none focus:border-ink'

function onSubmit() {
  if (!form.title.trim()) return
  emit('submit', {
    kind: form.kind,
    title: form.title.trim(),
    body: form.body,
    effectiveDate: form.effectiveDate || null,
    expiresAt: form.expiresAt || null,
  })
}
</script>

<template>
  <form class="space-y-3" @submit.prevent="onSubmit">
    <div class="grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-3">
      <label class="block">
        <UiMonoLabel class="mb-1.5">Kind</UiMonoLabel>
        <select v-model="form.kind" :class="field">
          <option v-for="o in kindOptions" :key="o.value" :value="o.value">{{ o.label }}</option>
        </select>
      </label>
      <label class="block">
        <UiMonoLabel class="mb-1.5">Title</UiMonoLabel>
        <input v-model="form.title" type="text" maxlength="160" required :class="field" placeholder="CSS test: 400 7:06 / 100 1:27 → 1:53/100m" />
      </label>
    </div>
    <label class="block">
      <UiMonoLabel class="mb-1.5">Details</UiMonoLabel>
      <textarea v-model="form.body" rows="5" maxlength="8000" :class="[field, 'resize-y']" />
    </label>
    <div class="grid grid-cols-2 gap-3">
      <label class="block">
        <UiMonoLabel class="mb-1.5">Since</UiMonoLabel>
        <input v-model="form.effectiveDate" type="date" :class="[field, 'font-mono']" />
      </label>
      <label class="block">
        <UiMonoLabel class="mb-1.5">Until (optional)</UiMonoLabel>
        <input v-model="form.expiresAt" type="date" :class="[field, 'font-mono']" />
      </label>
    </div>
    <div class="flex items-center justify-end gap-3 pt-1">
      <button
        type="button"
        class="text-[12px] font-mono uppercase tracking-mono text-mute hover:text-ink transition"
        @click="emit('cancel')"
      >
        Cancel
      </button>
      <button
        type="submit"
        class="px-5 py-2.5 rounded-card-tight font-medium text-sm bg-ink text-bg disabled:opacity-50"
        :disabled="saving || !form.title.trim()"
      >
        {{ saving ? 'Saving…' : submitLabel }}
      </button>
    </div>
  </form>
</template>

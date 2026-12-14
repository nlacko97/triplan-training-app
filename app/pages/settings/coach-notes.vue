<script setup lang="ts">
import { NOTE_KIND_LABELS, type ApiNote, type NoteCreateInput, type NoteKind } from '~~/shared/schemas/notes'

definePageMeta({ middleware: 'auth' })

const api = useApi()
const showArchived = ref(false)
const adding = ref(false)
const editingId = ref<number | null>(null)
const busy = ref(false)
const error = ref<string | null>(null)

const { data, refresh, status: notesStatus } = useCachedAsyncData(
  'coach-notes',
  () => api<{ notes: ApiNote[]; today: string }>('/api/notes', { query: { status: showArchived.value ? 'all' : 'active' } }),
  { watch: [showArchived] },
)

const KIND_ORDER = Object.keys(NOTE_KIND_LABELS) as NoteKind[]
const groups = computed(() => {
  const notes = data.value?.notes ?? []
  return KIND_ORDER.map((kind) => ({
    kind,
    label: NOTE_KIND_LABELS[kind],
    notes: notes
      .filter((n) => n.kind === kind)
      .sort((a, b) => (b.effectiveDate ?? '').localeCompare(a.effectiveDate ?? '') || b.id - a.id),
  })).filter((g) => g.notes.length)
})
const activeCount = computed(() => (data.value?.notes ?? []).filter((n) => n.status === 'active' && !n.expired).length)

const SOURCE_LABEL: Record<ApiNote['source'], string> = { user: 'you', coach: 'coach', import: 'imported' }

function dateLine(n: ApiNote): string | null {
  if (n.effectiveDate && n.expiresAt) return `${n.effectiveDate} → ${n.expiresAt}`
  if (n.effectiveDate) return `since ${n.effectiveDate}`
  if (n.expiresAt) return `until ${n.expiresAt}`
  return null
}

async function run(fn: () => Promise<unknown>) {
  error.value = null
  busy.value = true
  try {
    await fn()
    await refresh()
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : 'Something went wrong.'
  } finally {
    busy.value = false
  }
}

function create(input: NoteCreateInput) {
  return run(async () => {
    await api('/api/notes', { method: 'POST', body: input })
    adding.value = false
  })
}

function update(id: number, input: NoteCreateInput) {
  return run(async () => {
    await api(`/api/notes/${id}`, { method: 'PATCH', body: input })
    editingId.value = null
  })
}

const archive = (n: ApiNote) => run(() => api(`/api/notes/${n.id}/archive`, { method: 'POST' }))
const restore = (n: ApiNote) => run(() => api(`/api/notes/${n.id}`, { method: 'PATCH', body: { status: 'active' } }))
</script>

<template>
  <SettingsHeader
    title="What my coach knows"
    subtitle="Tests, calibrations, injuries, constraints and agreed plans your coach reads before answering. Edit or archive anything that's wrong or out of date."
  />

  <div class="flex items-center justify-between gap-3 mb-4 flex-wrap">
    <UiMonoLabel>{{ activeCount }} active note{{ activeCount === 1 ? '' : 's' }}</UiMonoLabel>
    <div class="flex items-center gap-4">
      <label class="flex items-center gap-2 text-[12px] font-mono uppercase tracking-mono text-mute cursor-pointer">
        <input v-model="showArchived" type="checkbox" class="accent-[var(--ink)]" />
        Show archived
      </label>
      <button
        v-if="!adding"
        type="button"
        class="px-4 py-2 rounded-card-tight font-medium text-sm bg-ink text-bg"
        @click="adding = true; editingId = null"
      >
        Add note
      </button>
    </div>
  </div>

  <UiCard v-if="adding" tight class="mb-6">
    <SettingsNoteForm submit-label="Add" :saving="busy" @submit="create" @cancel="adding = false" />
  </UiCard>

  <p v-if="error" class="text-[12.5px] text-warn font-mono mb-4">{{ error }}</p>

  <div v-if="!data && notesStatus !== 'error'" class="space-y-2.5" role="status" aria-label="Loading notes">
    <UiSkeleton v-for="i in 3" :key="i" class="h-[84px]" />
  </div>
  <p v-else-if="!groups.length" class="text-[13px] text-mute leading-relaxed">
    Nothing yet. Add test results, injuries, preferences or the plan you agreed, and your coach will use them.
  </p>

  <section v-for="g in groups" :key="g.kind" class="mb-8">
    <UiMonoLabel class="mb-2.5">{{ g.label }}</UiMonoLabel>
    <ul class="space-y-2.5">
      <li v-for="n in g.notes" :key="n.id">
        <UiCard tight :class="n.status === 'archived' || n.expired ? 'opacity-60' : ''">
          <SettingsNoteForm
            v-if="editingId === n.id"
            :initial="n"
            submit-label="Save"
            :saving="busy"
            @submit="(input) => update(n.id, input)"
            @cancel="editingId = null"
          />
          <template v-else>
            <div class="flex items-start justify-between gap-3">
              <h3 class="text-[14px] font-medium leading-snug min-w-0 break-words">{{ n.title }}</h3>
              <div class="flex items-center gap-1.5 shrink-0">
                <UiChipLabel v-if="n.status === 'archived'" tone="mute">archived</UiChipLabel>
                <UiChipLabel v-else-if="n.expired" tone="warn">expired</UiChipLabel>
                <UiChipLabel :tone="n.source === 'coach' ? 'accent' : 'mute'">{{ SOURCE_LABEL[n.source] }}</UiChipLabel>
              </div>
            </div>
            <div v-if="dateLine(n)" class="text-[11px] font-mono text-mute-2 mt-1">{{ dateLine(n) }}</div>
            <p v-if="n.body" class="text-[12.5px] text-mute mt-2.5 leading-relaxed whitespace-pre-line break-words">{{ n.body }}</p>
            <div class="flex items-center justify-end gap-4 mt-3">
              <button
                type="button"
                class="text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink transition"
                @click="editingId = n.id; adding = false"
              >
                Edit
              </button>
              <button
                v-if="n.status === 'active'"
                type="button"
                class="text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink transition disabled:opacity-50"
                :disabled="busy"
                @click="archive(n)"
              >
                Archive
              </button>
              <button
                v-else
                type="button"
                class="text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink transition disabled:opacity-50"
                :disabled="busy"
                @click="restore(n)"
              >
                Restore
              </button>
            </div>
          </template>
        </UiCard>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import {
  FEATURE_CATEGORIES,
  FEATURE_CATEGORY_LABELS,
  FEATURE_EFFORTS,
  type ApiFeatureDetail,
  type FeatureCategory,
  type FeatureEffort,
} from '~~/shared/schemas/features'
import { categoryColor, categoryTint } from '~/utils/features'

/** "Pitch an idea" modal. Emits `created` with the new card. */
const emit = defineEmits<{ close: []; created: [f: ApiFeatureDetail] }>()
const api = useApi()

const title = ref('')
const pitch = ref('')
const body = ref('')
const category = ref<FeatureCategory>('coaching')
const effort = ref<FeatureEffort | null>(null)
const saving = ref(false)
const error = ref<string | null>(null)

const valid = computed(() => title.value.trim().length >= 3 && pitch.value.trim().length >= 3)

async function submit() {
  if (!valid.value || saving.value) return
  saving.value = true
  error.value = null
  try {
    const res = await api<{ feature: ApiFeatureDetail }>('/api/admin/features', {
      method: 'POST',
      body: { title: title.value, pitch: pitch.value, body: body.value, category: category.value, effort: effort.value },
    })
    emit('created', res.feature)
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not save the idea.'
  } finally {
    saving.value = false
  }
}

const panel = ref<HTMLElement | null>(null)
const titleInput = ref<HTMLInputElement | null>(null)
onMounted(() => titleInput.value?.focus())
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') emit('close')
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit()
}
</script>

<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-50 flex items-end sm:items-center justify-center" @keydown="onKey">
      <div class="absolute inset-0 bg-ink/40" @click="emit('close')" />
      <div
        ref="panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="composer-title"
        class="relative w-full sm:max-w-xl max-h-[92dvh] overflow-y-auto bg-card border border-line rounded-t-card sm:rounded-card p-5 sm:p-6 space-y-5"
      >
        <div class="flex items-start justify-between gap-4">
          <div>
            <UiMonoLabel>New card</UiMonoLabel>
            <h2 id="composer-title" class="font-display font-bold text-2xl">Pitch an idea</h2>
          </div>
          <button type="button" class="text-mute hover:text-ink p-1 -m-1" aria-label="Close" @click="emit('close')">
            <svg viewBox="0 0 24 24" class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>

        <label class="block space-y-1.5">
          <span class="text-[11px] font-mono uppercase tracking-mono text-mute">Title</span>
          <input
            ref="titleInput"
            v-model="title"
            maxlength="120"
            placeholder="Short and concrete: what would exist?"
            class="w-full rounded-card-tight border border-line bg-bg px-3 py-2.5 text-[15px] focus:outline-none focus:border-ink"
          >
        </label>

        <label class="block space-y-1.5">
          <span class="flex justify-between text-[11px] font-mono uppercase tracking-mono text-mute">
            <span>One-line pitch</span><span class="tabular-nums">{{ pitch.length }}/280</span>
          </span>
          <textarea
            v-model="pitch"
            rows="3"
            maxlength="280"
            placeholder="Who is it for and why would they care?"
            class="w-full rounded-card-tight border border-line bg-bg px-3 py-2.5 text-[14px] leading-relaxed focus:outline-none focus:border-ink resize-none"
          />
        </label>

        <div class="space-y-1.5">
          <span class="text-[11px] font-mono uppercase tracking-mono text-mute">Category</span>
          <div class="flex flex-wrap gap-2">
            <button
              v-for="c in FEATURE_CATEGORIES"
              :key="c"
              type="button"
              class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-[12px] font-mono uppercase tracking-chip transition"
              :class="category === c ? 'border-transparent text-ink' : 'border-line text-mute hover:text-ink'"
              :style="category === c ? { background: categoryTint(c, 0.18) } : undefined"
              :aria-pressed="category === c"
              @click="category = c"
            >
              <span class="w-1.5 h-1.5 rounded-full" :style="{ background: categoryColor(c) }" />
              {{ FEATURE_CATEGORY_LABELS[c] }}
            </button>
          </div>
        </div>

        <div class="space-y-1.5">
          <span class="text-[11px] font-mono uppercase tracking-mono text-mute">Rough effort (optional)</span>
          <div class="flex gap-2">
            <button
              v-for="e in FEATURE_EFFORTS"
              :key="e"
              type="button"
              class="w-11 py-1.5 rounded-full border text-[12px] font-mono transition"
              :class="effort === e ? 'bg-ink text-bg border-ink' : 'border-line text-mute hover:text-ink'"
              :aria-pressed="effort === e"
              @click="effort = effort === e ? null : e"
            >
              {{ e }}
            </button>
          </div>
        </div>

        <label class="block space-y-1.5">
          <span class="text-[11px] font-mono uppercase tracking-mono text-mute">Details (markdown, optional)</span>
          <textarea
            v-model="body"
            rows="6"
            placeholder="Sketch, open questions, links…"
            class="w-full rounded-card-tight border border-line bg-bg px-3 py-2.5 text-[14px] leading-relaxed font-mono focus:outline-none focus:border-ink"
          />
        </label>

        <p v-if="error" class="text-warn text-sm">{{ error }}</p>

        <div class="flex items-center justify-end gap-3">
          <span class="text-[11px] font-mono text-mute-2 hidden sm:inline">⌘↵ to post</span>
          <button type="button" class="px-4 py-2 text-[13px] text-mute hover:text-ink" @click="emit('close')">Cancel</button>
          <button
            type="button"
            class="px-5 py-2 rounded-full bg-accent text-white text-[13px] font-medium disabled:opacity-40"
            :disabled="!valid || saving"
            @click="submit"
          >
            {{ saving ? 'Posting…' : 'Post idea' }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import {
  COMMENT_KINDS,
  COMMENT_KIND_LABELS,
  EVIDENCE_LABELS,
  FEATURE_CATEGORY_LABELS,
  FEATURE_STATUSES,
  FEATURE_STATUS_LABELS,
  type ApiFeature,
  type ApiFeatureDetail,
  type CommentKind,
  type FeatureStatus,
} from '~~/shared/schemas/features'
import { categoryColor, categoryTint, STRENGTH_TONE, timeAgo } from '~/utils/features'

/**
 * Detail drawer for one card: full write-up, the research behind it, status and
 * visibility controls, and the comment thread. Loads the thread itself and
 * emits `updated` with the refreshed card whenever something changes, so the
 * wall behind it stays in sync.
 */
const props = defineProps<{ feature: ApiFeature }>()
const emit = defineEmits<{ close: []; updated: [f: ApiFeature]; vote: [f: ApiFeature] }>()

const api = useApi()
const me = useCurrentUser()
const isAdmin = computed(() => me.value?.role === 'admin')
const { confirm } = useConfirm()

const detail = ref<ApiFeatureDetail | null>(null)
const loadError = ref<string | null>(null)
// Show the card straight away; the thread arrives a moment later.
const view = computed<ApiFeature>(() => detail.value ?? props.feature)

async function load() {
  loadError.value = null
  try {
    detail.value = (await api<{ feature: ApiFeatureDetail }>(`/api/features/${props.feature.id}`)).feature
  } catch (e) {
    loadError.value = e instanceof Error ? e.message : 'Could not load this idea.'
  }
}
onMounted(load)

function adopt(f: ApiFeatureDetail) {
  detail.value = f
  emit('updated', f)
}

// Votes live on the wall (optimistic); mirror them here so the button reacts.
watch(
  () => [props.feature.votes, props.feature.voted] as const,
  ([votes, voted]) => {
    if (detail.value) detail.value = { ...detail.value, votes, voted }
  },
)

// ── Status + visibility ──────────────────────────────────────────────────────
const saving = ref(false)
async function patch(body: { status?: FeatureStatus; visibility?: 'admin' | 'public' }) {
  saving.value = true
  try {
    adopt((await api<{ feature: ApiFeatureDetail }>(`/api/features/${props.feature.id}`, { method: 'PATCH', body })).feature)
  } finally {
    saving.value = false
  }
}
async function toggleVisibility() {
  const toPublic = view.value.visibility === 'admin'
  if (toPublic) {
    const ok = await confirm({
      title: 'Mark ready for the public wall?',
      message: 'Nothing is visible to athletes yet. This only flags the card for the athlete-facing wall we will open later.',
      confirmLabel: 'Mark ready',
    })
    if (!ok) return
  }
  await patch({ visibility: toPublic ? 'public' : 'admin' })
}

// ── Comments ─────────────────────────────────────────────────────────────────
const kind = ref<CommentKind>('comment')
const text = ref('')
const posting = ref(false)
const postError = ref<string | null>(null)
const PLACEHOLDER: Record<CommentKind, string> = {
  comment: 'Add a thought…',
  addition: 'What else should this feature do? What would make it better?',
  concern: 'What could go wrong, or what are we missing?',
}

async function post() {
  const body = text.value.trim()
  if (!body || posting.value) return
  posting.value = true
  postError.value = null
  try {
    adopt(
      (await api<{ feature: ApiFeatureDetail }>(`/api/features/${props.feature.id}/comments`, {
        method: 'POST',
        body: { kind: kind.value, body },
      })).feature,
    )
    text.value = ''
  } catch (e) {
    postError.value = e instanceof Error ? e.message : 'Could not post.'
  } finally {
    posting.value = false
  }
}

async function removeComment(id: number) {
  if (!(await confirm({ title: 'Delete this comment?', tone: 'danger', confirmLabel: 'Delete' }))) return
  adopt((await api<{ feature: ApiFeatureDetail }>(`/api/features/${props.feature.id}/comments/${id}`, { method: 'DELETE' })).feature)
}

const additions = computed(() => detail.value?.comments.filter((c) => c.kind === 'addition') ?? [])

// ── Dialog plumbing ──────────────────────────────────────────────────────────
const panel = ref<HTMLElement | null>(null)
let opener: Element | null = null
onMounted(() => {
  opener = document.activeElement
  document.body.style.overflow = 'hidden'
  panel.value?.focus()
})
onBeforeUnmount(() => {
  document.body.style.overflow = ''
  if (opener instanceof HTMLElement) opener.focus()
})
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && !(e.target instanceof HTMLTextAreaElement && text.value)) emit('close')
}
</script>

<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-40 flex justify-end items-end sm:items-stretch" @keydown="onKey">
      <div class="absolute inset-0 bg-ink/40" @click="emit('close')" />
      <aside
        ref="panel"
        role="dialog"
        aria-modal="true"
        :aria-label="view.title"
        tabindex="-1"
        class="relative w-full sm:w-[640px] h-[94dvh] sm:h-full overflow-y-auto bg-bg border-l border-line rounded-t-card sm:rounded-none focus:outline-none"
      >
        <!-- Sticky header -->
        <header
          class="sticky top-0 z-10 bg-bg/95 backdrop-blur border-b border-line px-5 sm:px-7 py-3 flex items-center gap-3"
        >
          <span
            class="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-chip px-2 py-0.5 rounded-full text-ink-2"
            :style="{ background: categoryTint(view.category, 0.14) }"
          >
            <span class="w-1.5 h-1.5 rounded-full" :style="{ background: categoryColor(view.category) }" />
            {{ FEATURE_CATEGORY_LABELS[view.category] }}
          </span>
          <span v-if="view.effort" class="text-[11px] font-mono text-mute px-1.5 py-0.5 rounded border border-line">Effort {{ view.effort }}</span>
          <button type="button" class="ml-auto text-mute hover:text-ink p-1 -m-1" aria-label="Close" @click="emit('close')">
            <svg viewBox="0 0 24 24" class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </header>

        <div class="px-5 sm:px-7 py-6 space-y-8">
          <!-- Title block -->
          <section class="space-y-4">
            <h2 class="font-display font-bold text-3xl leading-tight">{{ view.title }}</h2>
            <p class="text-[15px] leading-relaxed text-ink-2">{{ view.pitch }}</p>

            <div class="flex flex-wrap items-center gap-3">
              <button
                type="button"
                class="inline-flex items-center gap-2 px-4 py-2 rounded-full border text-[14px] font-mono tabular-nums transition"
                :class="view.voted ? 'bg-accent text-white border-accent' : 'bg-card border-line hover:border-ink'"
                :aria-pressed="view.voted"
                @click="emit('vote', view)"
              >
                <svg viewBox="0 0 16 16" class="w-4 h-4" fill="currentColor" aria-hidden="true"><path d="M8 3 14 12H2z" /></svg>
                {{ view.voted ? 'Upvoted' : 'Upvote' }} · {{ view.votes }}
              </button>

              <span v-if="!isAdmin" class="text-[12px] font-mono text-mute">
                Status: {{ FEATURE_STATUS_LABELS[view.status] }}
              </span>
              <label v-else class="inline-flex items-center gap-2 text-[12px] font-mono text-mute">
                Status
                <select
                  :value="view.status"
                  :disabled="saving || !detail"
                  class="rounded-full border border-line bg-card px-3 py-1.5 text-[12px] text-ink focus:outline-none focus:border-ink"
                  @change="patch({ status: ($event.target as HTMLSelectElement).value as FeatureStatus })"
                >
                  <option v-for="s in FEATURE_STATUSES" :key="s" :value="s">{{ FEATURE_STATUS_LABELS[s] }}</option>
                </select>
              </label>
            </div>

            <p v-if="view.author" class="text-[11px] font-mono text-mute-2">
              Pitched by {{ view.author.name }} · {{ timeAgo(view.createdAt) }}
            </p>
          </section>

          <p v-if="loadError" class="text-warn text-sm">{{ loadError }}</p>

          <!-- Write-up -->
          <section v-if="view.body">
            <UiMarkdown :source="view.body" />
          </section>

          <!-- Research -->
          <section v-if="view.evidence.length" class="space-y-3">
            <UiSectionHeader title="Research" size="sm" :eyebrow="`${view.evidence.length} sources`" />
            <ul class="space-y-2.5">
              <li v-for="(ev, i) in view.evidence" :key="i" class="card-tight p-3.5 space-y-2">
                <div class="flex items-center gap-2 flex-wrap">
                  <UiChipLabel :tone="STRENGTH_TONE[ev.strength]">{{ EVIDENCE_LABELS[ev.strength] }}</UiChipLabel>
                  <a
                    v-if="ev.url"
                    :href="ev.url"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="text-[12px] text-mute hover:text-accent underline underline-offset-2 decoration-line min-w-0 break-words"
                  >{{ ev.source }} ↗</a>
                  <span v-else class="text-[12px] text-mute">{{ ev.source }}</span>
                </div>
                <p class="text-[13.5px] leading-relaxed text-ink-2">{{ ev.finding }}</p>
              </li>
            </ul>
          </section>

          <!-- Built-on ideas -->
          <section v-if="additions.length" class="space-y-3">
            <UiSectionHeader title="Added on top" size="sm" :eyebrow="`${additions.length} ${additions.length === 1 ? 'idea' : 'ideas'}`" />
            <ul class="space-y-2">
              <li v-for="a in additions" :key="a.id" class="rounded-card-tight bg-accent-soft/60 border border-accent/20 px-4 py-3 text-[13.5px] leading-relaxed">
                {{ a.body }}
                <span class="block mt-1 text-[11px] font-mono text-mute">{{ a.author.name }}</span>
              </li>
            </ul>
          </section>

          <!-- Discussion -->
          <section class="space-y-4">
            <UiSectionHeader title="Discussion" size="sm" :eyebrow="detail ? `${detail.comments.length} ${detail.comments.length === 1 ? 'comment' : 'comments'}` : undefined" />

            <ul v-if="detail?.comments.length" class="space-y-3">
              <li
                v-for="c in detail.comments"
                :key="c.id"
                class="card-tight p-3.5"
                :class="c.kind === 'addition' ? 'border-l-[3px] border-l-accent' : c.kind === 'concern' ? 'border-l-[3px] border-l-warn' : ''"
              >
                <div class="flex items-center gap-2 text-[11px] font-mono text-mute mb-1.5">
                  <span class="text-ink font-medium">{{ c.author.name }}</span>
                  <UiChipLabel v-if="c.kind !== 'comment'" :tone="c.kind === 'addition' ? 'accent' : 'warn'">{{ COMMENT_KIND_LABELS[c.kind] }}</UiChipLabel>
                  <span>{{ timeAgo(c.createdAt) }}</span>
                  <button type="button" class="ml-auto hover:text-danger" :aria-label="'Delete comment'" @click="removeComment(c.id)">Delete</button>
                </div>
                <p class="text-[13.5px] leading-relaxed whitespace-pre-wrap break-words">{{ c.body }}</p>
              </li>
            </ul>
            <p v-else-if="detail" class="text-[13px] text-mute">Nobody has weighed in yet. Be the first.</p>

            <!-- Composer -->
            <div class="card p-4 space-y-3">
              <div class="flex flex-wrap gap-2" role="group" aria-label="Type of contribution">
                <button
                  v-for="k in COMMENT_KINDS"
                  :key="k"
                  type="button"
                  class="px-3 py-1.5 rounded-full border text-[12px] font-mono transition"
                  :class="kind === k ? 'bg-ink text-bg border-ink' : 'border-line text-mute hover:text-ink'"
                  :aria-pressed="kind === k"
                  @click="kind = k"
                >
                  {{ k === 'addition' ? '+ ' : '' }}{{ COMMENT_KIND_LABELS[k] }}
                </button>
              </div>
              <textarea
                v-model="text"
                rows="3"
                maxlength="4000"
                :placeholder="PLACEHOLDER[kind]"
                class="w-full rounded-card-tight border border-line bg-bg px-3 py-2.5 text-[14px] leading-relaxed focus:outline-none focus:border-ink resize-y"
                @keydown.meta.enter="post"
                @keydown.ctrl.enter="post"
              />
              <p v-if="postError" class="text-warn text-sm">{{ postError }}</p>
              <div class="flex items-center justify-end gap-3">
                <span class="text-[11px] font-mono text-mute-2 hidden sm:inline">⌘↵ to post</span>
                <button
                  type="button"
                  class="px-5 py-2 rounded-full bg-accent text-white text-[13px] font-medium disabled:opacity-40"
                  :disabled="!text.trim() || posting"
                  @click="post"
                >
                  {{ posting ? 'Posting…' : kind === 'addition' ? 'Add to idea' : 'Post' }}
                </button>
              </div>
            </div>
          </section>

          <!-- Public switch -->
          <section v-if="isAdmin" class="card-tight p-4 flex items-start gap-4">
            <div class="min-w-0">
              <div class="text-[13px] font-medium">Public wall</div>
              <p class="text-[12px] text-mute leading-relaxed mt-0.5">
                {{ view.visibility === 'public'
                  ? 'Visible to every athlete, who can upvote and comment.'
                  : 'Admins only. Flag this card when it is ready for athletes to see, vote on and comment.' }}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              :aria-checked="view.visibility === 'public'"
              aria-label="Flag for public wall"
              :disabled="saving || !detail"
              class="ml-auto shrink-0 w-11 h-6 rounded-full border transition relative disabled:opacity-40"
              :class="view.visibility === 'public' ? 'bg-positive border-positive' : 'bg-line border-line'"
              @click="toggleVisibility"
            >
              <span
                class="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-card transition-transform"
                :class="view.visibility === 'public' ? 'translate-x-5' : ''"
              />
            </button>
          </section>
        </div>
      </aside>
    </div>
  </Teleport>
</template>

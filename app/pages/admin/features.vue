<script setup lang="ts">
import {
  FEATURE_CATEGORIES,
  FEATURE_CATEGORY_LABELS,
  FEATURE_STATUSES,
  FEATURE_STATUS_LABELS,
  type ApiFeature,
  type ApiFeatureDetail,
  type FeatureCategory,
  type FeatureStatus,
} from '~~/shared/schemas/features'
import { categoryColor } from '~/utils/features'

definePageMeta({ middleware: ['auth', 'admin'] })

/**
 * Feature wall: ideas we may build, as upvotable cards with a comment thread
 * and "build on this" additions. Admin-only today; cards carry a visibility
 * flag for opening the wall to athletes later. ?idea=<slug> deep-links a card.
 */
const api = useApi()
const route = useRoute()
const router = useRouter()

const { data, error, status } = await useAsyncData('feature-wall', () =>
  api<{ features: ApiFeature[] }>('/api/admin/features'),
)
const features = ref<ApiFeature[]>(data.value?.features ?? [])
watch(data, (d) => {
  if (d) features.value = d.features
})

// ── Filters + sort ───────────────────────────────────────────────────────────
type Sort = 'recent' | 'top' | 'new' | 'discussed'
const SORTS: { id: Sort; label: string }[] = [
  { id: 'recent', label: 'Recent' },
  { id: 'top', label: 'Top' },
  { id: 'discussed', label: 'Discussed' },
  { id: 'new', label: 'New' },
]
const sort = ref<Sort>('recent')
const statusFilter = ref<FeatureStatus | 'all'>('all')
const categoryFilter = ref<FeatureCategory | 'all'>('all')
const query = ref('')

const visible = computed(() => {
  const q = query.value.trim().toLowerCase()
  const list = features.value.filter(
    (f) =>
      (statusFilter.value === 'all' || f.status === statusFilter.value) &&
      (categoryFilter.value === 'all' || f.category === categoryFilter.value) &&
      (!q || f.title.toLowerCase().includes(q) || f.pitch.toLowerCase().includes(q)),
  )
  const byNew = (a: ApiFeature, b: ApiFeature) => b.createdAt.localeCompare(a.createdAt)
  const byRecent = (a: ApiFeature, b: ApiFeature) => b.updatedAt.localeCompare(a.updatedAt) || byNew(a, b)
  return list.sort((a, b) =>
    sort.value === 'recent'
      ? byRecent(a, b)
      : sort.value === 'new'
        ? byNew(a, b)
        : sort.value === 'discussed'
          ? b.commentCount - a.commentCount || b.votes - a.votes || byNew(a, b)
          : b.votes - a.votes || b.commentCount - a.commentCount || byNew(a, b),
  )
})

const totals = computed(() => ({
  ideas: features.value.length,
  votes: features.value.reduce((n, f) => n + f.votes, 0),
  comments: features.value.reduce((n, f) => n + f.commentCount, 0),
  moving: features.value.filter((f) => ['planned', 'building'].includes(f.status)).length,
}))
const statusCounts = computed(() => {
  const m = new Map<string, number>()
  for (const f of features.value) m.set(f.status, (m.get(f.status) ?? 0) + 1)
  return m
})

// ── Card actions ─────────────────────────────────────────────────────────────
function replace(f: ApiFeature) {
  const i = features.value.findIndex((x) => x.id === f.id)
  if (i >= 0) features.value[i] = f
}

const voteError = ref<string | null>(null)
async function vote(f: ApiFeature) {
  const current = features.value.find((x) => x.id === f.id)
  if (!current) return
  voteError.value = null
  // Optimistic: flip locally, then reconcile with the server's answer.
  replace({
    ...current,
    voted: !current.voted,
    votes: current.votes + (current.voted ? -1 : 1),
    updatedAt: new Date().toISOString(),
  })
  try {
    const res = await api<{ voted: boolean }>(`/api/admin/features/${f.id}/vote`, { method: 'POST' })
    const now = features.value.find((x) => x.id === f.id)!
    if (now.voted !== res.voted) replace({ ...now, voted: res.voted, votes: now.votes + (res.voted ? 1 : -1) })
  } catch (e) {
    replace(current)
    voteError.value = e instanceof Error ? e.message : 'Could not save your vote.'
  }
}

// ── Detail drawer (deep-linkable) ────────────────────────────────────────────
const openId = ref<number | null>(features.value.find((f) => f.slug === route.query.idea)?.id ?? null)
const openFeature = computed(() => features.value.find((f) => f.id === openId.value) ?? null)

function open(f: ApiFeature) {
  openId.value = f.id
  router.replace({ query: { ...route.query, idea: f.slug } })
}
function close() {
  openId.value = null
  const query = { ...route.query }
  delete query.idea
  router.replace({ query })
}

// ── New idea ─────────────────────────────────────────────────────────────────
const composing = ref(false)
function created(f: ApiFeatureDetail) {
  features.value.unshift(f)
  composing.value = false
  open(f)
}

const clientReady = ref(false)
onMounted(() => (clientReady.value = true))
</script>

<template>
  <div class="pt-6 pb-16 space-y-7">
    <!-- Header -->
    <div class="flex items-start justify-between gap-4 flex-wrap">
      <div>
        <UiMonoLabel class="mb-1">Admin</UiMonoLabel>
        <h1 class="font-display font-bold text-3xl">Feature wall</h1>
        <p class="text-[14px] text-mute mt-1.5 max-w-xl leading-relaxed">
          Ideas we may build. Upvote what matters, challenge what doesn't, and build on each other's thinking.
        </p>
      </div>
      <button
        type="button"
        class="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-accent text-white text-[13px] font-medium hover:opacity-90 transition"
        @click="composing = true"
      >
        <svg viewBox="0 0 24 24" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
        Pitch an idea
      </button>
    </div>

    <!-- Totals -->
    <div class="grid grid-cols-2 md:grid-cols-4 gap-3">
      <UiStatTile label="Ideas" :value="String(totals.ideas)" />
      <UiStatTile label="Upvotes" :value="String(totals.votes)" />
      <UiStatTile label="Comments" :value="String(totals.comments)" />
      <UiStatTile label="Planned / building" :value="String(totals.moving)" />
    </div>

    <!-- Toolbar -->
    <div class="space-y-3">
      <div class="flex flex-wrap items-center gap-3">
        <div class="relative flex-1 min-w-[200px] max-w-sm">
          <svg viewBox="0 0 24 24" class="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-mute" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input
            v-model="query"
            type="search"
            aria-label="Search ideas"
            placeholder="Search ideas"
            class="w-full rounded-full border border-line bg-card pl-9 pr-3 py-2 text-[13px] focus:outline-none focus:border-ink"
          >
        </div>

        <div class="flex items-center gap-1 p-1 rounded-card-tight border border-line bg-card" role="group" aria-label="Sort">
          <button
            v-for="s in SORTS"
            :key="s.id"
            type="button"
            class="px-3 py-1.5 text-[12px] font-mono rounded-[10px] transition"
            :class="sort === s.id ? 'bg-ink text-card' : 'text-mute hover:text-ink'"
            :aria-pressed="sort === s.id"
            @click="sort = s.id"
          >
            {{ s.label }}
          </button>
        </div>
      </div>

      <div class="flex flex-wrap gap-2" role="group" aria-label="Filter by status">
        <button
          type="button"
          class="px-3 py-1.5 rounded-full border text-[12px] font-mono transition"
          :class="statusFilter === 'all' ? 'bg-ink text-bg border-ink' : 'border-line text-mute hover:text-ink'"
          :aria-pressed="statusFilter === 'all'"
          @click="statusFilter = 'all'"
        >
          All {{ features.length }}
        </button>
        <button
          v-for="s in FEATURE_STATUSES.filter((x) => statusCounts.get(x))"
          :key="s"
          type="button"
          class="px-3 py-1.5 rounded-full border text-[12px] font-mono transition"
          :class="statusFilter === s ? 'bg-ink text-bg border-ink' : 'border-line text-mute hover:text-ink'"
          :aria-pressed="statusFilter === s"
          @click="statusFilter = statusFilter === s ? 'all' : s"
        >
          {{ FEATURE_STATUS_LABELS[s] }} {{ statusCounts.get(s) }}
        </button>
      </div>

      <div class="flex flex-wrap gap-x-4 gap-y-1.5" role="group" aria-label="Filter by category">
        <button
          v-for="c in FEATURE_CATEGORIES"
          :key="c"
          type="button"
          class="inline-flex items-center gap-1.5 text-[12px] font-mono transition"
          :class="categoryFilter === c ? 'text-ink' : 'text-mute hover:text-ink'"
          :aria-pressed="categoryFilter === c"
          @click="categoryFilter = categoryFilter === c ? 'all' : c"
        >
          <span class="w-2 h-2 rounded-full" :style="{ background: categoryColor(c) }" />
          <span :class="categoryFilter === c ? 'underline underline-offset-4' : ''">{{ FEATURE_CATEGORY_LABELS[c] }}</span>
        </button>
      </div>
    </div>

    <p v-if="error" class="card-tight p-4 text-warn text-sm">Could not load the wall: {{ error.message }}</p>
    <p v-if="voteError" class="text-warn text-sm" role="alert">{{ voteError }}</p>

    <!-- Wall -->
    <div v-if="status === 'pending' && !features.length" class="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
      <div v-for="i in 6" :key="i" class="card-tight h-52 animate-pulse bg-line" />
    </div>

    <TransitionGroup
      v-else-if="visible.length"
      tag="div"
      name="wall"
      class="grid md:grid-cols-2 xl:grid-cols-3 gap-4 items-stretch"
    >
      <FeaturesCard v-for="f in visible" :key="f.id" :feature="f" @open="open" @vote="vote" />
    </TransitionGroup>

    <div v-else class="card p-10 text-center space-y-2">
      <div class="font-display font-bold text-xl">{{ features.length ? 'No ideas match' : 'The wall is empty' }}</div>
      <p class="text-[13px] text-mute">
        {{ features.length ? 'Try clearing a filter.' : 'Pitch the first idea and start the conversation.' }}
      </p>
    </div>

    <FeaturesDetail
      v-if="clientReady && openFeature"
      :key="openFeature.id"
      :feature="openFeature"
      @close="close"
      @updated="replace"
      @vote="vote"
    />
    <FeaturesComposer v-if="composing" @close="composing = false" @created="created" />
  </div>
</template>

<style scoped>
.wall-move,
.wall-enter-active,
.wall-leave-active {
  transition: all 0.3s cubic-bezier(0.16, 1, 0.3, 1);
}
.wall-enter-from,
.wall-leave-to {
  opacity: 0;
  transform: translateY(8px) scale(0.98);
}
.wall-leave-active {
  position: absolute;
}
@media (prefers-reduced-motion: reduce) {
  .wall-move,
  .wall-enter-active,
  .wall-leave-active {
    transition: none;
  }
}
</style>

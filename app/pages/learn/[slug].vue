<script setup lang="ts">
/**
 * A Learn article. Public: readable without signing in (layout switches to the
 * public shell), server-rendered for search engines. The "In your data" block
 * is owner-only and loads client-side for the signed-in reader.
 */
import type { ApiLearnArticle, ApiLearnIndex } from '~~/shared/learn/schema'
import { LEARN_SECTIONS, PENDING_REVIEW } from '~~/shared/learn/schema'
import { upNext } from '~~/shared/learn/topics'

definePageMeta({ layout: false })

const route = useRoute()
const user = useCurrentUser()
const slug = computed(() => String(route.params.slug))
// lazy: client navigation shows the page at once; the server still renders it with the data.
const { data: article, error } = await useAsyncData(`learn-article-${slug.value}`, () => $fetch<ApiLearnArticle>(`/api/learn/articles/${encodeURIComponent(slug.value)}`), { watch: [slug], lazy: true })

if (import.meta.server && error.value) {
  const event = useRequestEvent()
  if (event) setResponseStatus(event, 404)
}

// Reading position (Start-here path or the topic's order) for "Up next".
const state = useLearnIndexState()
// lazy: client navigation shows the page at once; the server still renders it with the data.
const { data: index } = await useAsyncData('learn-index', () => $fetch<ApiLearnIndex>('/api/learn'), { lazy: true })
watchEffect(() => {
  if (index.value) state.value = index.value
})
const position = computed(() => (index.value ? upNext(index.value.articles, slug.value) : null))
const relatedRest = computed(() => (article.value?.related ?? []).filter((r) => r.slug !== position.value?.next?.slug).slice(0, 3))

// Remember this article as read (the composable's own onMounted loads storage first).
const { ready: readReady, markRead } = useLearnRead()
onMounted(() => {
  if (article.value) {
    markRead(article.value.slug)
    learnTrack('article_view', article.value.slug)
  }
})
watch(() => article.value?.slug, (s) => {
  if (s && readReady.value) markRead(s)
  if (s) learnTrack('article_view', s)
})

const sectionTitle = computed(() => LEARN_SECTIONS.find((s) => s.id === article.value?.section)?.title ?? 'Learn')
const reviewed = computed(() => {
  const d = article.value?.lastReviewed
  return d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' }) : ''
})
const pendingReview = computed(() => article.value?.pendingReview ?? article.value?.reviewer === PENDING_REVIEW)
const citeKey = ref<string | null>(null)
function onCite(k: string) {
  citeKey.value = null
  nextTick(() => (citeKey.value = k))
}

const title = computed(() => (article.value ? `${article.value.title} · Learn · TriPlan` : 'Learn · TriPlan'))
useSeoMeta({
  title,
  ogTitle: title,
  description: () => article.value?.tldr ?? '',
  ogDescription: () => article.value?.tldr ?? '',
})
usePublicSeo({
  path: () => `/learn/${slug.value}`,
  type: 'article',
  article: () => (article.value ? { title: article.value.title, description: article.value.tldr, dateModified: article.value.lastReviewed } : null),
})
</script>

<template>
  <NuxtLayout :name="user ? 'default' : 'public'">
    <article v-if="article" class="mx-auto max-w-[680px] pb-10 pt-3 md:pt-6">
      <nav aria-label="Breadcrumb" class="mb-4 text-[11px] font-mono uppercase tracking-mono text-mute">
        <NuxtLink to="/learn" class="hover:text-ink">Learn</NuxtLink>
        <span aria-hidden="true" class="mx-1.5 text-mute-2">/</span>
        <NuxtLink :to="`/learn/topic/${article.section}`" class="hover:text-ink">{{ sectionTitle }}</NuxtLink>
        <span v-if="position" class="ml-2 text-mute-2 tnum">· <template v-if="position.kind === 'path' && article.section !== 'start-here'">Start here, </template>{{ position.kind === 'path' ? 'step ' : '' }}{{ position.position }} of {{ position.total }}</span>
      </nav>

      <h1 class="font-display text-[34px] font-extrabold leading-[0.98] tracking-tight text-ink md:text-[46px]">{{ article.title }}</h1>

      <div class="mt-4 flex flex-wrap items-center gap-2 text-[11px] font-mono uppercase tracking-mono text-mute">
        <LearnEvidenceBadge :grade="article.evidence" :scale="article.gradeScale" />
        <span>{{ article.readMinutes }} min read</span>
        <span aria-hidden="true" class="text-mute-2">·</span>
        <span>{{ article.level === 'starter' ? 'Starter' : 'Going deeper' }}</span>
      </div>

      <LearnReviewPending v-if="pendingReview" class="mt-4" :by="article.reviewBy" :why="article.reviewWhy" />

      <aside class="mt-5 rounded-card border border-line bg-card p-5" aria-label="In one sentence">
        <p class="text-[11px] font-mono uppercase tracking-mono text-accent">TL;DR</p>
        <p class="mt-1.5 font-display text-[20px] font-bold leading-snug tracking-tight text-ink md:text-[22px]">{{ article.tldr }}</p>
      </aside>

      <div class="mt-9">
        <LearnArticleBody :sections="article.sections" @cite="onCite" />
      </div>

      <!-- Up next: continue the path or the topic -->
      <nav v-if="position && (position.next || position.prev)" class="mt-10 mb-8 overflow-hidden rounded-card border border-line bg-card" aria-label="Keep reading">
        <NuxtLink
          v-if="position.next"
          :to="`/learn/${position.next.slug}`"
          class="group block p-5 transition hover:bg-line/40 focus-coral"
        >
          <span class="block text-[11px] font-mono uppercase tracking-mono text-accent">
            Up next<template v-if="position.kind === 'path'"> · Start here {{ position.position + 1 }} of {{ position.total }}</template><template v-else> in {{ position.label }}</template>
          </span>
          <span class="mt-1.5 flex items-baseline justify-between gap-3">
            <span class="font-display text-[20px] font-bold leading-tight tracking-tight text-ink group-hover:underline group-hover:underline-offset-4">{{ position.next.title }}</span>
            <span class="shrink-0 font-mono text-[11px] text-mute tnum">{{ position.next.readMinutes }} min →</span>
          </span>
          <span class="mt-1 line-clamp-2 text-[13.5px] leading-snug text-mute">{{ position.next.tldr }}</span>
        </NuxtLink>
        <div v-else class="p-5">
          <span class="block text-[11px] font-mono uppercase tracking-mono text-positive">
            <template v-if="position.kind === 'path'">You finished Start here</template><template v-else>Last one in {{ position.label }}</template>
          </span>
          <NuxtLink to="/learn" class="mt-1.5 inline-block font-display text-[18px] font-bold tracking-tight text-ink underline-offset-4 hover:underline focus-coral">Pick another topic →</NuxtLink>
        </div>
        <div class="flex items-center justify-between gap-3 border-t border-line px-5 py-3 text-[12.5px] text-mute">
          <NuxtLink v-if="position.prev" :to="`/learn/${position.prev.slug}`" class="min-w-0 truncate hover:text-ink focus-coral">← {{ position.prev.title }}</NuxtLink>
          <span v-else />
          <NuxtLink :to="position.kind === 'path' ? '/learn' : `/learn/topic/${article.section}`" class="shrink-0 hover:text-ink focus-coral">
            All of {{ position.kind === 'path' ? 'Start here' : position.label }}
          </NuxtLink>
        </div>
      </nav>

      <LearnSources :sources="article.sources" :open-key="citeKey" />

      <p class="mt-4 text-[12px] text-mute">
        Last reviewed {{ reviewed }}<template v-if="pendingReview">; expert review pending</template><template v-else-if="article.reviewer">, reviewed by {{ article.reviewer }}</template>.
        Grades: <NuxtLink :to="article.gradeScale === 'explainer' ? '/learn?grades=explainer' : '/learn#evidence-grades'" class="underline underline-offset-2 hover:text-ink">what they mean</NuxtLink>.
      </p>

      <LearnUseful :slug="article.slug" />

      <section v-if="relatedRest.length" class="mt-8" aria-labelledby="related-h">
        <h2 id="related-h" class="mb-2 text-[11px] font-mono uppercase tracking-mono text-mute">Related</h2>
        <div class="divide-y divide-line overflow-hidden rounded-card-tight border border-line bg-card">
          <LearnArticleRow v-for="r in relatedRest" :key="r.slug" :article="r" show-topic />
        </div>
      </section>
    </article>

    <div v-else-if="error" class="mx-auto max-w-[520px] py-20 text-center">
      <p class="font-display text-[30px] font-extrabold tracking-tight">This article isn't here.</p>
      <p class="mt-2 text-[14px] text-mute">It may not be written yet.</p>
      <NuxtLink to="/learn" class="mt-6 inline-block rounded-full bg-ink px-5 py-2.5 text-[11px] font-mono uppercase tracking-mono text-bg focus-coral">All articles</NuxtLink>
    </div>
    <div v-else class="mx-auto max-w-[680px] pb-10 pt-3 md:pt-6 space-y-4" role="status" aria-label="Loading article">
      <UiSkeleton class="h-3 w-32 rounded-full" />
      <UiSkeleton class="h-12 w-5/6" />
      <UiSkeleton :lines="8" />
    </div>
  </NuxtLayout>
</template>

<script setup lang="ts">
/**
 * Learn hub. Deliberately short: one "Start here" path with progress, the
 * topics as tiles (each opens its own page), and a compact strip of the
 * numbers the signed-in athlete actually has. Search replaces the page with a
 * plain list of results. Public page; personal bits load client-side.
 */
import type { ApiLearnArticleCard, ApiLearnIndex, ApiLearnMine, LearnSectionId } from '~~/shared/learn/schema'
import { EVIDENCE_GRADES, EXPLAINER_GRADES, LEARN_SECTIONS, type EvidenceGrade } from '~~/shared/learn/schema'
import { GLOSSARY } from '~~/shared/learn/glossary'
import { startPath, topicView } from '~~/shared/learn/topics'

definePageMeta({ layout: false })

const user = useCurrentUser()
const route = useRoute()
const router = useRouter()

// Old links (/learn?section=x) now have their own topic page.
const legacySection = route.query.section
if (typeof legacySection === 'string' && LEARN_SECTIONS.some((s) => s.id === legacySection)) {
  await navigateTo(`/learn/topic/${legacySection}`, { replace: true })
}

const state = useLearnIndexState()
// lazy: client navigation shows the page at once; the server still renders it with the data.
const { data: index } = await useAsyncData('learn-index', () => $fetch<ApiLearnIndex>('/api/learn'), { lazy: true })
watchEffect(() => {
  if (index.value) state.value = index.value
})
// The index from an earlier Learn page (app state) shows at once while this one loads.
const articles = computed(() => (index.value ?? state.value)?.articles ?? [])
const { ready, isRead } = useLearnRead()

// ── Start here ──────────────────────────────────────────────────────────────
const path = computed(() => startPath(articles.value))
const pathMinutes = computed(() => path.value.reduce((s, p) => s + (p.article?.readMinutes ?? 0), 0))
const pathDone = computed(() => (ready.value ? path.value.filter((p) => p.article && isRead(p.article.slug)).length : 0))
const nextStep = computed(() => path.value.find((p) => p.article && !(ready.value && isRead(p.article.slug))) ?? null)
const pathComplete = computed(() => ready.value && !nextStep.value)
/** Start-here articles that aren't on the five-step path (e.g. "a normal week"). */
const beginnerExtras = computed(() => {
  const onPath = new Set(path.value.map((p) => p.article?.slug))
  return articles.value.filter((a) => a.section === 'start-here' && !onPath.has(a.slug))
})
const extraBeginner = computed(() => beginnerExtras.value.length)
const extraBeginnerTitle = computed(() => beginnerExtras.value[0]?.title ?? '')

// ── Topics ──────────────────────────────────────────────────────────────────
const topics = computed(() =>
  LEARN_SECTIONS.filter((s) => s.id !== 'start-here')
    .map((s) => topicView(articles.value, s.id))
    .filter((t) => t.count > 0),
)
const comingSoon = computed(() => LEARN_SECTIONS.filter((s) => !articles.value.some((a) => a.section === s.id)).map((s) => s.title))
const topicRead = (id: LearnSectionId) => (ready.value ? articles.value.filter((a) => a.section === id && isRead(a.slug)).length : 0)

// ── Search ──────────────────────────────────────────────────────────────────
const query = ref(typeof route.query.q === 'string' ? route.query.q : '')
watch(query, (q) => void router.replace({ query: { ...route.query, q: q.trim() || undefined } }))
const haystack = (a: ApiLearnArticleCard) =>
  [a.title, a.tldr, ...a.metrics, ...a.metrics.map((m) => GLOSSARY[m]?.term ?? '')].join(' ').toLowerCase()
const results = computed(() => {
  const terms = query.value.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return terms.length ? articles.value.filter((a) => terms.every((t) => haystack(a).includes(t))) : []
})
const searching = computed(() => !!query.value.trim())

// ── Behind your numbers (owner only, client-side) ──────────────────────────
const mine = ref<string[] | null>(null)
onMounted(async () => {
  if (!user.value) return
  try {
    mine.value = (await $fetch<ApiLearnMine>('/api/learn/mine')).metrics
  } catch {
    mine.value = null
  }
})
const NUMBERS_SHOWN = 10
const yourNumbers = computed(() => {
  const published = new Set(articles.value.map((a) => a.slug))
  const seen = new Set<string>()
  const out: Array<{ key: string; term: string; slug: string }> = []
  for (const k of mine.value ?? []) {
    const g = GLOSSARY[k]
    if (!g?.article || !published.has(g.article)) continue
    const term = g.term.replace(/ \(.+\)$/, '')
    if (seen.has(term)) continue
    seen.add(term)
    out.push({ key: k, term, slug: g.article })
  }
  return out
})

// ── Evidence grades (collapsed; opened by /learn#evidence-grades) ───────────
// Two scales: research articles grade the evidence, metric explainers grade the number.
type GradeRow = { means: string; basis: string }
const grades = Object.entries(EVIDENCE_GRADES) as Array<[EvidenceGrade, GradeRow]>
const explainerGrades = Object.entries(EXPLAINER_GRADES) as Array<[EvidenceGrade, GradeRow]>
// `?grades=explainer` opens the panel on the server too (a hash inside a closed
// <details> makes the browser open it before hydration: a mismatch).
const gradesOpen = ref(route.query.grades === 'explainer')
onMounted(() => {
  if (window.location.hash === '#evidence-grades') gradesOpen.value = true
  if (route.query.grades === 'explainer') document.getElementById('explainer-grades')?.scrollIntoView({ block: 'start' })
})

useSeoMeta({
  title: 'Learn · TriPlan',
  ogTitle: 'Learn · TriPlan',
  description: 'Short, evidence-graded articles on triathlon training, recovery and fuelling, wired into your own data.',
  ogDescription: 'Short, evidence-graded articles on triathlon training, recovery and fuelling, wired into your own data.',
})
usePublicSeo({ path: '/learn' })
</script>

<template>
  <NuxtLayout :name="user ? 'default' : 'public'">
    <div class="mx-auto max-w-[920px] pb-14 pt-3 md:pt-6">
      <header>
        <UiMonoLabel class="mb-1.5">Learn</UiMonoLabel>
        <h1 class="font-display text-[34px] font-extrabold leading-[0.95] tracking-tight md:text-[46px]">Understand your training.</h1>
        <p class="mt-3 max-w-[560px] text-[15px] leading-relaxed text-ink-2">Short reads, 2–4 minutes each. Pick a topic, or start at the beginning.</p>
      </header>

      <div class="relative mt-6">
        <label for="learn-search" class="sr-only">Search articles</label>
        <svg viewBox="0 0 24 24" class="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-mute" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
        <input
          id="learn-search"
          v-model="query"
          type="search"
          autocomplete="off"
          placeholder="Search a word: HRV, form, carbs…"
          class="w-full rounded-full border border-line bg-card py-3 pl-11 pr-4 text-[15px] text-ink placeholder:text-mute-2 focus:border-ink/40 focus:outline-none focus-coral"
        />
      </div>

      <!-- Search results replace the page -->
      <section v-if="searching" class="mt-6" aria-live="polite" aria-labelledby="results-h">
        <h2 id="results-h" class="mb-2 text-[11px] font-mono uppercase tracking-mono text-mute">
          {{ results.length }} {{ results.length === 1 ? 'article' : 'articles' }}
        </h2>
        <div v-if="results.length" class="divide-y divide-line overflow-hidden rounded-card-tight border border-line bg-card">
          <LearnArticleRow v-for="a in results" :key="a.slug" :article="a" show-topic />
        </div>
        <p v-else class="rounded-card-tight border border-dashed border-line px-4 py-6 text-center text-[14px] text-mute">
          Nothing matches. Try one word, or look it up in the <NuxtLink to="/learn/glossary" class="text-accent underline underline-offset-2">glossary</NuxtLink>.
        </p>
      </section>

      <template v-else-if="articles.length">
        <!-- Start here: one card, one next step -->
        <section class="mt-8 overflow-hidden rounded-card border border-line bg-card" aria-labelledby="start-h">
          <div class="grid md:grid-cols-[1fr_1.15fr]">
            <div class="flex flex-col gap-5 border-b border-line p-5 md:border-b-0 md:border-r md:p-6">
              <div>
                <p class="text-[11px] font-mono uppercase tracking-mono text-accent">New to this?</p>
                <h2 id="start-h" class="mt-1.5 font-display text-[24px] font-extrabold leading-tight tracking-tight text-ink">Start here</h2>
                <p class="mt-1.5 text-[14px] leading-snug text-ink-2">
                  Five short reads, about {{ pathMinutes }} minutes. Enough to make sense of every chart in TriPlan.
                </p>
              </div>
              <div>
                <div class="flex items-center gap-1.5" :aria-label="`${pathDone} of ${path.length} read`">
                  <span
                    v-for="p in path"
                    :key="p.n"
                    class="h-1.5 flex-1 rounded-full"
                    :class="ready && p.article && isRead(p.article.slug) ? 'bg-positive' : 'bg-line'"
                  />
                </div>
                <p class="mt-2 font-mono text-[11px] uppercase tracking-mono text-mute tnum">
                  <ClientOnly fallback="5 reads">{{ pathComplete ? 'All five read' : `${pathDone} of ${path.length} read` }}</ClientOnly>
                </p>
                <ClientOnly>
                  <NuxtLink
                    v-if="nextStep?.article"
                    :to="`/learn/${nextStep.article.slug}`"
                    class="mt-3 inline-flex items-center gap-2 rounded-full bg-ink px-5 py-2.5 text-[13px] font-semibold text-bg transition hover:opacity-90 focus-coral"
                  >
                    {{ pathDone ? 'Continue' : 'Start reading' }} <span aria-hidden="true">→</span>
                  </NuxtLink>
                  <p v-else class="mt-3 text-[13px] text-positive">Path done. Pick any topic below.</p>
                  <template #fallback>
                    <NuxtLink
                      v-if="path[0]?.article"
                      :to="`/learn/${path[0].article.slug}`"
                      class="mt-3 inline-flex items-center gap-2 rounded-full bg-ink px-5 py-2.5 text-[13px] font-semibold text-bg focus-coral"
                    >Start reading <span aria-hidden="true">→</span></NuxtLink>
                  </template>
                </ClientOnly>
              </div>
            </div>
            <ol class="divide-y divide-line">
              <li v-for="p in path" :key="p.n">
                <LearnArticleRow v-if="p.article" :article="p.article" :n="p.n" compact />
                <div v-else class="flex items-center gap-3 px-4 py-3.5 text-[14px] text-mute">
                  <span class="flex h-6 w-6 items-center justify-center rounded-full border border-dashed border-line font-mono text-[11px]">{{ p.n }}</span>
                  {{ p.title }} <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2">soon</span>
                </div>
              </li>
              <li v-if="extraBeginner" class="px-4 py-3">
                <NuxtLink to="/learn/topic/start-here" class="text-[13px] text-mute underline-offset-2 hover:text-ink hover:underline focus-coral">
                  {{ extraBeginner }} more for beginners, like “{{ extraBeginnerTitle }}” →
                </NuxtLink>
              </li>
            </ol>
          </div>
        </section>

        <!-- Topics -->
        <section class="mt-10" aria-labelledby="topics-h">
          <h2 id="topics-h" class="font-display text-[20px] font-bold tracking-tight text-ink">Browse by topic</h2>
          <ul class="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <li v-for="t in topics" :key="t.id">
              <NuxtLink
                :to="`/learn/topic/${t.id}`"
                class="group flex h-full items-start gap-3.5 rounded-card-tight border border-line bg-card p-4 transition hover:border-ink/30 hover:shadow-soft focus-coral"
              >
                <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
                  <LearnTopicIcon :id="t.id" />
                </span>
                <span class="min-w-0 flex-1">
                  <span class="block font-display text-[16.5px] font-bold leading-tight tracking-tight text-ink group-hover:underline group-hover:underline-offset-4">{{ t.title }}</span>
                  <span class="mt-1 block text-[13px] leading-snug text-mute">{{ t.blurb }}</span>
                  <span class="mt-2 block font-mono text-[11px] text-mute tnum">
                    {{ t.count }} {{ t.count === 1 ? 'read' : 'reads' }} · {{ t.minutes }} min<ClientOnly><template v-if="topicRead(t.id)"> · <span class="text-positive">{{ topicRead(t.id) }} done</span></template></ClientOnly>
                  </span>
                </span>
              </NuxtLink>
            </li>
          </ul>
          <p v-if="comingSoon.length" class="mt-3 text-[12.5px] text-mute">Coming soon: {{ comingSoon.join(', ') }}.</p>
        </section>

        <!-- The athlete's own numbers -->
        <ClientOnly>
          <section v-if="user && yourNumbers.length" class="mt-10" aria-labelledby="yours-h">
            <h2 id="yours-h" class="font-display text-[20px] font-bold tracking-tight text-ink">Behind your numbers</h2>
            <p class="mt-1 text-[13.5px] text-mute">Numbers TriPlan shows you. Tap one to see what it means.</p>
            <div class="mt-3 flex flex-wrap gap-2">
              <NuxtLink
                v-for="y in yourNumbers.slice(0, NUMBERS_SHOWN)"
                :key="y.key"
                :to="`/learn/${y.slug}`"
                class="rounded-full border border-line bg-card px-3.5 py-1.5 text-[13px] font-medium text-ink transition hover:border-ink/40 focus-coral"
              >{{ y.term }}</NuxtLink>
              <NuxtLink
                v-if="yourNumbers.length > NUMBERS_SHOWN"
                to="/learn/topic/your-data"
                class="rounded-full px-3 py-1.5 text-[13px] text-mute underline-offset-2 hover:text-ink hover:underline focus-coral"
              >+ {{ yourNumbers.length - NUMBERS_SHOWN }} more</NuxtLink>
            </div>
          </section>
        </ClientOnly>
      </template>
      <div v-else class="mt-8 space-y-4" role="status" aria-label="Loading">
        <UiSkeleton :tight="false" class="h-[220px]" />
        <div class="grid gap-3 sm:grid-cols-2">
          <UiSkeleton v-for="i in 4" :key="i" class="h-[110px]" />
        </div>
      </div>

      <!-- Footer: glossary + how we grade -->
      <footer class="mt-12 border-t border-line pt-6">
        <p class="text-[14px] text-ink-2">
          Looking for one term? The <NuxtLink to="/learn/glossary" class="text-accent underline underline-offset-2">glossary</NuxtLink> defines every number TriPlan shows.
        </p>
        <details id="evidence-grades" class="mt-4 scroll-mt-6" :open="gradesOpen">
          <summary class="cursor-pointer text-[14px] text-ink-2 hover:text-ink focus-coral">How sure are we? Every article carries a grade.</summary>
          <p class="mt-3 max-w-[680px] text-[13.5px] leading-snug text-ink-2">Articles about training, recovery and fuelling grade the science behind their advice.</p>
          <dl class="mt-2 max-w-[680px] divide-y divide-line border-y border-line">
            <div v-for="[k, g] in grades" :key="k" class="flex flex-col items-start gap-1.5 py-3 sm:grid sm:grid-cols-[13rem_1fr] sm:gap-3">
              <dt><LearnEvidenceBadge :grade="k" plain /></dt>
              <dd class="text-[13.5px] leading-snug text-ink-2">{{ g.means }} <span class="text-mute">{{ g.basis }}</span></dd>
            </div>
          </dl>
          <p id="explainer-grades" class="mt-5 max-w-[680px] scroll-mt-6 text-[13.5px] leading-snug text-ink-2">
            Articles that explain a number TriPlan shows grade the number instead: how solid it is as a measure. Single research claims inside them keep the evidence grade.
          </p>
          <dl class="mt-2 max-w-[680px] divide-y divide-line border-y border-line">
            <div v-for="[k, g] in explainerGrades" :key="k" class="flex flex-col items-start gap-1.5 py-3 sm:grid sm:grid-cols-[13rem_1fr] sm:gap-3">
              <dt><LearnEvidenceBadge :grade="k" scale="explainer" plain /></dt>
              <dd class="text-[13.5px] leading-snug text-ink-2">{{ g.means }} <span class="text-mute">{{ g.basis }}</span></dd>
            </div>
          </dl>
        </details>
      </footer>
    </div>
  </NuxtLayout>
</template>

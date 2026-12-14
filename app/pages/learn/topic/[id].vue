<script setup lang="ts">
/**
 * One Learn topic: its articles in reading order, split into small named
 * groups for the big topics, with this browser's progress. Public page.
 */
import type { ApiLearnIndex, LearnSectionId } from '~~/shared/learn/schema'
import { LEARN_SECTIONS } from '~~/shared/learn/schema'
import { topicView } from '~~/shared/learn/topics'

definePageMeta({ layout: false })

const route = useRoute()
const user = useCurrentUser()
const id = computed(() => String(route.params.id))
const known = computed(() => LEARN_SECTIONS.some((s) => s.id === id.value))

if (import.meta.server && !known.value) {
  const event = useRequestEvent()
  if (event) setResponseStatus(event, 404)
}

const state = useLearnIndexState()
// lazy: client navigation shows the page at once; the server still renders it with the data.
const { data: index } = await useAsyncData('learn-index', () => $fetch<ApiLearnIndex>('/api/learn'), { lazy: true })
watchEffect(() => {
  if (index.value) state.value = index.value
})
// The index from an earlier Learn page (app state) shows at once while this one loads.
const articles = computed(() => (index.value ?? state.value)?.articles ?? [])
const topic = computed(() => (known.value ? topicView(articles.value, id.value as LearnSectionId) : null))
const others = computed(() => LEARN_SECTIONS.filter((s) => s.id !== id.value && articles.value.some((a) => a.section === s.id)))

const groupId = (t: string) => `g-${t.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
const namedGroups = computed(() => (topic.value?.groups ?? []).filter((g) => g.title).map((g) => ({ id: groupId(g.title!), title: g.title!, n: g.articles.length })))

const { ready, isRead } = useLearnRead()
const doneCount = computed(() => (ready.value && topic.value ? topic.value.groups.flatMap((g) => g.articles).filter((a) => isRead(a.slug)).length : 0))
const nextUnread = computed(() => topic.value?.groups.flatMap((g) => g.articles).find((a) => !(ready.value && isRead(a.slug))) ?? null)

const title = computed(() => (topic.value ? `${topic.value.title} · Learn · TriPlan` : 'Learn · TriPlan'))
useSeoMeta({ title, ogTitle: title, description: () => topic.value?.blurb ?? '', ogDescription: () => topic.value?.blurb ?? '' })
usePublicSeo({ path: () => `/learn/topic/${String(route.params.id)}` })
</script>

<template>
  <NuxtLayout :name="user ? 'default' : 'public'">
    <div v-if="topic" class="mx-auto max-w-[720px] pb-14 pt-3 md:pt-6">
      <nav aria-label="Breadcrumb" class="mb-4 text-[11px] font-mono uppercase tracking-mono text-mute">
        <NuxtLink to="/learn" class="hover:text-ink">← Learn</NuxtLink>
      </nav>

      <header class="flex items-start gap-4">
        <span class="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
          <LearnTopicIcon :id="topic.id" :size="24" />
        </span>
        <div class="min-w-0">
          <h1 class="font-display text-[30px] font-extrabold leading-[0.98] tracking-tight text-ink md:text-[40px]">{{ topic.title }}</h1>
          <p class="mt-2 text-[15px] leading-snug text-ink-2">{{ topic.blurb }}</p>
          <p class="mt-2 font-mono text-[11px] uppercase tracking-mono text-mute tnum">
            {{ topic.count }} {{ topic.count === 1 ? 'read' : 'reads' }} · about {{ topic.minutes }} min<ClientOnly><template v-if="doneCount"> · <span class="text-positive">{{ doneCount }} of {{ topic.count }} done</span></template></ClientOnly>
          </p>
        </div>
      </header>

      <ClientOnly>
        <NuxtLink
          v-if="nextUnread && topic.count > 1"
          :to="`/learn/${nextUnread.slug}`"
          class="mt-5 inline-flex items-center gap-2 rounded-full bg-ink px-5 py-2.5 text-[13px] font-semibold text-bg transition hover:opacity-90 focus-coral"
        >
          {{ doneCount ? 'Continue reading' : 'Start with the first one' }} <span aria-hidden="true">→</span>
        </NuxtLink>
      </ClientOnly>

      <nav v-if="namedGroups.length > 1" class="mt-6 flex flex-wrap gap-2" aria-label="Jump to a group">
        <a
          v-for="g in namedGroups"
          :key="g.id"
          :href="`#${g.id}`"
          class="rounded-full border border-line bg-card px-3 py-1.5 text-[12.5px] font-medium text-ink-2 transition hover:border-ink/40 hover:text-ink focus-coral"
        >{{ g.title }} <span class="font-mono text-[11px] text-mute tnum">{{ g.n }}</span></a>
      </nav>

      <p v-if="topic.count === 0" class="mt-8 rounded-card-tight border border-dashed border-line px-4 py-6 text-center text-[14px] text-mute">
        Nothing here yet. These articles are coming soon.
      </p>

      <section v-for="(g, gi) in topic.groups" :id="g.title ? groupId(g.title) : undefined" :key="g.title ?? gi" class="mt-8 scroll-mt-6" :aria-label="g.title ?? topic.title">
        <h2 v-if="g.title" class="mb-2 text-[11px] font-mono uppercase tracking-mono text-mute">{{ g.title }}</h2>
        <div class="divide-y divide-line overflow-hidden rounded-card-tight border border-line bg-card">
          <LearnArticleRow v-for="a in g.articles" :key="a.slug" :article="a" :clamp="1" />
        </div>
      </section>

      <section v-if="others.length" class="mt-12 border-t border-line pt-6" aria-labelledby="other-topics-h">
        <h2 id="other-topics-h" class="text-[11px] font-mono uppercase tracking-mono text-mute">Other topics</h2>
        <div class="mt-3 flex flex-wrap gap-2">
          <NuxtLink
            v-for="s in others"
            :key="s.id"
            :to="`/learn/topic/${s.id}`"
            class="inline-flex items-center gap-2 rounded-full border border-line bg-card px-3.5 py-1.5 text-[13px] font-medium text-ink transition hover:border-ink/40 focus-coral"
          >
            <span class="text-accent"><LearnTopicIcon :id="s.id" :size="15" /></span>{{ s.title }}
          </NuxtLink>
        </div>
      </section>
    </div>

    <div v-else-if="!articles.length" class="mx-auto max-w-[720px] pt-3 md:pt-6 space-y-4" role="status" aria-label="Loading">
      <UiSkeleton class="h-10 w-2/3" />
      <UiSkeleton v-for="i in 4" :key="i" class="h-[72px]" />
    </div>
    <div v-else class="mx-auto max-w-[520px] py-20 text-center">
      <p class="font-display text-[30px] font-extrabold tracking-tight">No such topic.</p>
      <NuxtLink to="/learn" class="mt-6 inline-block rounded-full bg-ink px-5 py-2.5 text-[11px] font-mono uppercase tracking-mono text-bg focus-coral">All topics</NuxtLink>
    </div>
  </NuxtLayout>
</template>

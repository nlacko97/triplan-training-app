<script setup lang="ts">
/**
 * Glossary: every metric TriPlan shows, generated from shared/learn/glossary.ts
 * (the same definitions as the <MetricTerm> popovers), grouped and sorted, with
 * a link to the article that explains it. Public.
 */
import { GLOSSARY, GLOSSARY_GROUPS, type GlossaryGroup } from '~~/shared/learn/glossary'

definePageMeta({ layout: false })
const user = useCurrentUser()
const query = ref('')

const groups = computed(() => {
  const q = query.value.trim().toLowerCase()
  return (Object.keys(GLOSSARY_GROUPS) as GlossaryGroup[])
    .map((g) => ({
      id: g,
      title: GLOSSARY_GROUPS[g],
      terms: Object.entries(GLOSSARY)
        .filter(([k, e]) => e.group === g && (!q || `${e.term} ${e.short} ${k}`.toLowerCase().includes(q)))
        .map(([k, e]) => ({ key: k, ...e }))
        .sort((a, b) => a.term.localeCompare(b.term)),
    }))
    .filter((g) => g.terms.length)
})
const count = Object.keys(GLOSSARY).length

useSeoMeta({
  title: 'Glossary · Learn · TriPlan',
  ogTitle: 'Glossary · Learn · TriPlan',
  description: 'Every training metric TriPlan shows, defined in one line, with a link to the full explanation.',
  ogDescription: 'Every training metric TriPlan shows, defined in one line, with a link to the full explanation.',
})
usePublicSeo({ path: '/learn/glossary' })
</script>

<template>
  <NuxtLayout :name="user ? 'default' : 'public'">
    <div class="mx-auto max-w-[760px] pb-12 pt-3 md:pt-6">
      <nav aria-label="Breadcrumb" class="mb-4 text-[11px] font-mono uppercase tracking-mono text-mute">
        <NuxtLink to="/learn" class="hover:text-ink">Learn</NuxtLink>
        <span aria-hidden="true" class="mx-1.5 text-mute-2">/</span>
        <span>Glossary</span>
      </nav>
      <h1 class="font-display text-[34px] font-extrabold leading-[0.95] tracking-tight md:text-[46px]">Glossary</h1>
      <p class="mt-3 text-[15px] leading-relaxed text-ink-2">Every number TriPlan shows you, in one line each. The same definitions appear when you tap an underlined label in the app.</p>

      <div class="relative mt-6">
        <label for="glossary-search" class="sr-only">Filter terms</label>
        <input
          id="glossary-search"
          v-model="query"
          type="search"
          autocomplete="off"
          :placeholder="`Filter ${count} terms…`"
          class="w-full rounded-full border border-line bg-card px-4 py-3 text-[15px] text-ink placeholder:text-mute-2 focus:border-ink/40 focus:outline-none focus-coral"
        />
      </div>

      <section v-for="g in groups" :key="g.id" class="mt-9" :aria-labelledby="`g-${g.id}`">
        <h2 :id="`g-${g.id}`" class="mb-2 text-[11px] font-mono uppercase tracking-mono text-mute">{{ g.title }}</h2>
        <dl class="divide-y divide-line border-y border-line">
          <div v-for="t in g.terms" :id="`term-${t.key}`" :key="t.key" class="grid gap-1 py-3 sm:grid-cols-[13rem_1fr] sm:gap-4">
            <dt class="text-[14px] font-semibold text-ink">{{ t.term }}</dt>
            <dd class="text-[13.5px] leading-snug text-ink-2">
              {{ t.short }}
              <NuxtLink v-if="t.article" :to="`/learn/${t.article}`" class="ml-1 whitespace-nowrap font-mono text-[11px] font-semibold uppercase tracking-mono text-accent hover:underline">Read more →</NuxtLink>
              <span v-else class="ml-1 whitespace-nowrap font-mono text-[11px] uppercase tracking-mono text-mute-2">Article coming soon</span>
            </dd>
          </div>
        </dl>
      </section>
      <p v-if="!groups.length" class="mt-8 text-center text-[14px] text-mute">No term matches "{{ query }}".</p>
    </div>
  </NuxtLayout>
</template>

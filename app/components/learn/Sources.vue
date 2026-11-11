<script setup lang="ts">
/**
 * Sources accordion: every cited source in citation order, with what it
 * actually found. `openKey` opens the list and scrolls to one source (a
 * citation number was clicked).
 */
import type { ApiLearnSourceRef } from '~~/shared/learn/schema'

const props = defineProps<{ sources: ApiLearnSourceRef[]; openKey: string | null }>()
const open = ref(false)
const focused = ref<string | null>(null)

const KIND: Record<ApiLearnSourceRef['kind'], string> = {
  consensus: 'Consensus / position stand',
  'meta-analysis': 'Meta-analysis',
  'systematic-review': 'Systematic review',
  review: 'Review',
  trial: 'Controlled trial',
  study: 'Study',
  'case-study': 'Case study',
  model: 'Model',
  book: 'Book',
  docs: 'Documentation',
  app: 'TriPlan code',
}

watch(
  () => props.openKey,
  async (k) => {
    if (!k) return
    open.value = true
    focused.value = k
    await nextTick()
    const el = document.getElementById(`src-${k}`)
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    el?.focus({ preventScroll: true })
  },
)
</script>

<template>
  <section class="mt-10" aria-labelledby="sources-h">
    <details :open="open" class="group rounded-card-tight border border-line bg-card" @toggle="open = ($event.target as HTMLDetailsElement).open">
      <summary class="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5 focus-coral rounded-card-tight">
        <h2 id="sources-h" class="text-[13.5px] font-semibold text-ink">Sources <span class="font-mono text-[12px] font-normal text-mute">({{ sources.length }})</span></h2>
        <svg viewBox="0 0 24 24" class="h-4 w-4 text-mute transition group-open:rotate-180" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </summary>
      <ol class="border-t border-line">
        <li
          v-for="s in sources"
          :id="`src-${s.key}`"
          :key="s.key"
          tabindex="-1"
          class="flex gap-3 border-b border-line px-4 py-3.5 last:border-b-0 focus:outline-none"
          :class="focused === s.key ? 'bg-accent-soft/50' : ''"
        >
          <span class="w-5 shrink-0 pt-0.5 text-right font-mono text-[12px] font-semibold text-accent tnum">{{ s.n }}</span>
          <div class="min-w-0">
            <p class="text-[13px] leading-snug text-ink">{{ s.citation }}</p>
            <p class="mt-1 text-[11px] font-mono uppercase tracking-mono text-mute">
              {{ KIND[s.kind] }}
              <template v-if="s.href">
                · <a :href="s.href" target="_blank" rel="noopener noreferrer" class="normal-case tracking-normal text-accent underline underline-offset-2">{{ s.doi ? `doi:${s.doi}` : 'link' }}</a>
              </template>
              <template v-else-if="s.path"> · <code class="normal-case tracking-normal">{{ s.path }}</code></template>
            </p>
            <p class="mt-2 text-[13px] leading-relaxed text-ink-2"><span class="font-semibold text-ink">What it found.</span> {{ s.note }}</p>
          </div>
        </li>
      </ol>
    </details>
  </section>
</template>

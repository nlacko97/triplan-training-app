<script setup lang="ts">
import type { ApiDebrief } from '~~/shared/schemas/debrief'

/**
 * Activity page: the coach's take on the session (when sync made a debrief)
 * and the athlete's "how did it feel?". Part of the document flow rather than
 * a boxed widget: a short editorial block under the hero, with the plan /
 * similar-session context as quiet footnotes and the feel answer as one line.
 * The headline numbers aren't repeated here (the hero already shows them).
 * Client-only: it reads a small per-activity endpoint after the page renders.
 */
const props = defineProps<{ externalId: string }>()
const api = useApi()
const route = useRoute()
const debrief = ref<ApiDebrief | null>(null)
const loaded = ref(false)
const editing = ref(false)

onMounted(async () => {
  try {
    debrief.value = (await api<{ debrief: ApiDebrief | null }>(`/api/activities/${props.externalId}/debrief`)).debrief
  } catch {
    debrief.value = null
  } finally {
    loaded.value = true
  }
  // "How did it feel?" notifications open /activities/:id#feel: scroll to the
  // form once it exists (the page and this block load after navigation).
  if (route.hash === '#feel') {
    await nextTick()
    document.getElementById('feel')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }
})

const summary = computed(() => debrief.value?.summary ?? null)
const thinking = computed(() => !summary.value && debrief.value?.status === 'queued')
const context = computed(() => {
  const h = debrief.value?.headline
  const out: { label: string; text: string }[] = []
  if (h?.planned) out.push({ label: 'Plan', text: h.planned })
  if (h?.vsSimilar) out.push({ label: 'Similar', text: h.vsSimilar })
  return out
})
const feel = computed(() => debrief.value?.feel ?? null)

function onSaved(d: ApiDebrief) {
  debrief.value = d
  editing.value = false
}
</script>

<template>
  <section v-if="loaded" aria-labelledby="debrief-h" class="max-w-3xl">
    <div class="flex items-baseline justify-between gap-3">
      <h2 id="debrief-h" class="flex items-center gap-2 text-[11px] font-mono uppercase tracking-mono text-mute">
        <span class="grid h-5 w-5 place-items-center rounded-full bg-ink text-bg" aria-hidden="true">
          <svg viewBox="0 0 24 24" class="h-3 w-3" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" /></svg>
        </span>
        Coach's take
      </h2>
      <NuxtLink
        :to="{ path: '/coach', query: { prompt: `How did my session ${externalId} go?` } }"
        class="shrink-0 text-[11px] font-mono uppercase tracking-mono text-mute transition hover:text-accent focus-coral rounded"
      >
        Ask a follow-up →
      </NuxtLink>
    </div>

    <p v-if="summary" class="mt-3 text-[15px] leading-[1.65] text-ink-2">{{ summary }}</p>
    <p v-else-if="thinking" class="mt-3 text-[13px] font-mono text-mute">Coach is looking at it…</p>

    <dl v-if="context.length" class="mt-3 space-y-1">
      <div v-for="c in context" :key="c.label" class="flex gap-2 text-[12.5px] leading-snug">
        <dt class="w-[74px] shrink-0 pt-px text-[11px] font-mono uppercase tracking-mono text-mute-2">{{ c.label }}</dt>
        <dd class="min-w-0 text-mute">{{ c.text }}</dd>
      </div>
    </dl>

    <!-- The athlete's side: one quiet line once answered, the form otherwise. -->
    <div id="feel" class="mt-5 scroll-mt-24 border-t border-line pt-4">
      <div v-if="feel && !editing" class="flex items-start justify-between gap-3">
        <p class="min-w-0 text-[13px] leading-relaxed text-ink-2">
          <span class="mr-2 text-[11px] font-mono uppercase tracking-mono text-mute">You</span>
          <span v-if="feel.rpe" class="mr-1.5 inline-flex items-center rounded-full border border-line px-2 py-px font-mono text-[11.5px] tnum">RPE {{ feel.rpe }}</span>
          <span v-if="feel.note">{{ feel.note }}</span>
          <span v-if="debrief?.noteId" class="ml-1.5 text-[11px] font-mono text-positive">· in notebook</span>
        </p>
        <button type="button" class="shrink-0 text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink focus-coral rounded" @click="editing = true">
          Edit
        </button>
      </div>
      <DebriefFeelForm v-else :external-id="externalId" :initial="feel" compact @saved="onSaved" />
    </div>
  </section>
</template>

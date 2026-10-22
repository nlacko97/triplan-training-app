<script setup lang="ts">
import type { ApiDebrief } from '~~/shared/schemas/debrief'

/**
 * Activity page: the post-session debrief (when sync made one) and the
 * "how did it feel?" answer, which any activity can take. Client-only: it
 * reads a small per-activity endpoint after the page renders.
 */
const props = defineProps<{ externalId: string }>()
const api = useApi()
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
})

const hasBody = computed(() => !!debrief.value && (debrief.value.summary || debrief.value.headline || debrief.value.status === 'queued'))
const feel = computed(() => debrief.value?.feel ?? null)

function onSaved(d: ApiDebrief) {
  debrief.value = d
  editing.value = false
}
</script>

<template>
  <section v-if="loaded" aria-labelledby="debrief-h" class="max-w-3xl">
    <UiCard padding="p-5">
      <div class="flex items-center justify-between gap-3 mb-3">
        <UiMonoLabel id="debrief-h">Coach debrief</UiMonoLabel>
        <NuxtLink
          :to="{ path: '/coach', query: { prompt: `How did my session ${externalId} go?` } }"
          class="text-[11px] font-mono uppercase tracking-mono text-mute hover:text-accent"
        >
          Ask the coach →
        </NuxtLink>
      </div>
      <DebriefBody v-if="debrief && hasBody" :debrief="debrief" class="mb-4" />

      <div v-if="feel && !editing" class="flex items-start justify-between gap-3 border-t border-line pt-3">
        <p class="text-[13px] text-ink-2 leading-relaxed min-w-0">
          <span class="text-[11px] font-mono uppercase tracking-mono text-mute mr-1.5">You said</span>
          <span v-if="feel.rpe" class="font-mono">RPE {{ feel.rpe }}</span><span v-if="feel.rpe && feel.note"> · </span>{{ feel.note }}
          <span v-if="debrief?.noteId" class="text-[11px] font-mono text-positive ml-1.5">in notebook</span>
        </p>
        <button type="button" class="text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink shrink-0" @click="editing = true">
          Edit
        </button>
      </div>
      <div v-else :class="hasBody ? 'border-t border-line pt-3' : ''">
        <DebriefFeelForm :external-id="externalId" :initial="feel" @saved="onSaved" />
      </div>
    </UiCard>
  </section>
</template>

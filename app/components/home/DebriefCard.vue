<script setup lang="ts">
import type { ApiDebrief } from '~~/shared/schemas/debrief'
import { sportColor, sportLabel } from '~/utils/sport'

/**
 * Home: debriefs for today's and yesterday's sessions, each with the
 * "how did it feel?" prompt until the athlete answers. Renders nothing when
 * there are none. Client-only fetch (the card is optional on first paint).
 */
const api = useApi()
const debriefs = ref<ApiDebrief[]>([])

onMounted(async () => {
  try {
    debriefs.value = (await api<{ debriefs: ApiDebrief[] }>('/api/debriefs/recent')).debriefs
  } catch {
    debriefs.value = []
  }
})

function replace(d: ApiDebrief) {
  debriefs.value = debriefs.value.map((x) => (x.id === d.id ? d : x))
}

async function dismiss(d: ApiDebrief) {
  debriefs.value = debriefs.value.filter((x) => x.id !== d.id)
  await api(`/api/activities/${d.externalId}/debrief/dismiss`, { method: 'POST' }).catch(() => {})
}
</script>

<template>
  <div v-if="debriefs.length" class="space-y-3">
    <UiCard v-for="d in debriefs" :key="d.id" padding="p-5">
      <div class="flex items-start justify-between gap-3 mb-2.5">
        <div class="min-w-0">
          <UiMonoLabel class="mb-1">Debrief · {{ d.activityDate }}</UiMonoLabel>
          <NuxtLink :to="`/activities/${d.externalId}`" class="inline-flex items-center gap-2 min-w-0 hover:text-accent">
            <span class="w-2 h-2 rounded-full flex-none" :style="{ background: sportColor(d.sport) }" />
            <span class="font-display font-bold text-[16px] leading-snug truncate">{{ d.title ?? sportLabel(d.sport) }}</span>
          </NuxtLink>
        </div>
        <button
          type="button"
          class="text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink shrink-0"
          aria-label="Dismiss debrief"
          @click="dismiss(d)"
        >
          Dismiss
        </button>
      </div>
      <DebriefBody :debrief="d" />
      <div class="border-t border-line pt-3 mt-3">
        <p v-if="d.feel" class="text-[13px] text-ink-2">
          <span class="text-[11px] font-mono uppercase tracking-mono text-mute mr-1.5">You said</span>
          <span v-if="d.feel.rpe" class="font-mono">RPE {{ d.feel.rpe }}</span><span v-if="d.feel.rpe && d.feel.note"> · </span>{{ d.feel.note }}
        </p>
        <DebriefFeelForm v-else :external-id="d.externalId" @saved="replace" />
      </div>
    </UiCard>
  </div>
</template>

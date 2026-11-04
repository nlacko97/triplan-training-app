<script setup lang="ts">
import {
  FEATURE_CATEGORY_LABELS,
  FEATURE_STATUS_LABELS,
  type ApiFeature,
} from '~~/shared/schemas/features'
import { categoryColor, categoryTint, STATUS_TONE } from '~/utils/features'

/**
 * One card on the feature wall. The title is the (stretched) button that opens
 * the detail drawer; the upvote button sits above it so both are real buttons.
 */
const props = defineProps<{ feature: ApiFeature }>()
const emit = defineEmits<{ open: [f: ApiFeature]; vote: [f: ApiFeature] }>()

const evidenceCount = computed(() => props.feature.evidence.length)
</script>

<template>
  <article
    class="card-interactive relative flex flex-col gap-3 p-5 overflow-hidden"
    :style="{ borderTop: `3px solid ${categoryColor(feature.category)}` }"
  >
    <div class="flex items-center justify-between gap-2">
      <span
        class="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-chip px-2 py-0.5 rounded-full text-ink-2"
        :style="{ background: categoryTint(feature.category, 0.14) }"
      >
        <span class="w-1.5 h-1.5 rounded-full" :style="{ background: categoryColor(feature.category) }" />
        {{ FEATURE_CATEGORY_LABELS[feature.category] }}
      </span>
      <UiChipLabel :tone="STATUS_TONE[feature.status]" :dot="feature.status === 'building'">
        {{ FEATURE_STATUS_LABELS[feature.status] }}
      </UiChipLabel>
    </div>

    <h3 class="font-display font-bold text-xl leading-snug">
      <button
        type="button"
        class="text-left after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-accent focus-visible:after:rounded-card-tight"
        @click="emit('open', feature)"
      >
        {{ feature.title }}
      </button>
    </h3>

    <p class="text-[13.5px] leading-relaxed text-ink-2 line-clamp-4">{{ feature.pitch }}</p>

    <div class="mt-auto pt-2 flex items-center gap-3 flex-wrap">
      <button
        type="button"
        class="relative z-10 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-[13px] font-mono tabular-nums transition"
        :class="
          feature.voted
            ? 'bg-accent text-white border-accent'
            : 'bg-card border-line text-ink hover:border-ink'
        "
        :aria-pressed="feature.voted"
        :aria-label="`${feature.voted ? 'Remove upvote from' : 'Upvote'} ${feature.title}`"
        @click.stop="emit('vote', feature)"
      >
        <svg viewBox="0 0 16 16" class="w-3.5 h-3.5" fill="currentColor" aria-hidden="true"><path d="M8 3 14 12H2z" /></svg>
        {{ feature.votes }}
      </button>

      <span class="inline-flex items-center gap-1 text-[12px] font-mono text-mute" :title="`${feature.commentCount} comments`">
        <svg viewBox="0 0 24 24" class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16v10H7l-3 4z" /></svg>
        {{ feature.commentCount }}
      </span>
      <span v-if="feature.additionCount" class="text-[12px] font-mono text-accent" :title="`${feature.additionCount} ideas added on top`">
        +{{ feature.additionCount }} {{ feature.additionCount === 1 ? 'idea' : 'ideas' }}
      </span>

      <span class="ml-auto flex items-center gap-2 text-[11px] font-mono text-mute">
        <span v-if="evidenceCount" class="inline-flex items-center gap-1" :title="`${evidenceCount} research sources`">
          <svg viewBox="0 0 24 24" class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4h12a4 4 0 0 1 4 4v12H8a4 4 0 0 1-4-4zM8 9h8M8 13h6" /></svg>
          {{ evidenceCount }}
        </span>
        <span v-if="feature.effort" class="px-1.5 py-0.5 rounded border border-line" :title="`Effort ${feature.effort}`">{{ feature.effort }}</span>
        <span v-if="feature.visibility === 'public'" class="text-positive">public</span>
      </span>
    </div>
  </article>
</template>

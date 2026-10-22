<script setup lang="ts">
import type { WorkoutSport } from '~~/shared/workout/types'
import { syntaxExamples } from '~~/shared/workout/examples'

/**
 * intervals.icu syntax cheat sheet. Every example was checked against their
 * parser. Click an example to insert it at the caret.
 */
const props = defineProps<{ sport: WorkoutSport }>()
const emit = defineEmits<{ insert: [snippet: string] }>()

const sections = computed(() => syntaxExamples(props.sport))
</script>

<template>
  <div class="space-y-4">
    <div v-for="sec in sections" :key="sec.title">
      <UiMonoLabel class="mb-1.5">{{ sec.title }}</UiMonoLabel>
      <ul class="space-y-1">
        <li v-for="it in sec.items" :key="it.code">
          <button
            type="button"
            class="w-full text-left rounded px-2 py-1.5 hover:bg-bg transition group"
            :title="`Insert: ${it.code}`"
            @click="emit('insert', it.code)"
          >
            <code class="block font-mono text-[12px] text-ink whitespace-pre-wrap group-hover:text-accent">{{ it.code }}</code>
            <span class="block text-[11.5px] text-mute leading-snug">{{ it.note }}</span>
          </button>
        </li>
      </ul>
    </div>
    <p class="text-[11.5px] text-mute leading-relaxed">
      Not sure? <span class="font-semibold text-ink-2">Check with intervals</span> runs your text through intervals.icu's own
      parser and compares it with this preview.
    </p>
  </div>
</template>

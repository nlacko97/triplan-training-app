<script setup lang="ts">
import type { CoachMessageDto } from '~~/shared/schemas/coach'

/**
 * Single message bubble. User and assistant get clearly different treatments:
 * the user reads as a hard-edged ink statement; the assistant reads as the
 * paper card with a mono-label header announcing the model + latency.
 */
const props = defineProps<{ message: CoachMessageDto }>()

const isUser = computed(() => props.message.role === 'user')
const isAssistant = computed(() => props.message.role === 'assistant')

const modelLabel = computed(() => {
  const meta = (props.message.meta ?? {}) as { model?: string; latencyMs?: number }
  if (!meta.model) return null
  const latency = meta.latencyMs ? ` · ${(meta.latencyMs / 1000).toFixed(1)}s` : ''
  return `AI Coach · ${meta.model}${latency}`
})

const safetyNotes = computed(() => {
  const meta = (props.message.meta ?? {}) as { safetyNotes?: string[] }
  return Array.isArray(meta.safetyNotes) ? meta.safetyNotes : []
})

const followUpQuestions = computed(() => {
  const meta = (props.message.meta ?? {}) as { followUpQuestions?: string[] }
  return Array.isArray(meta.followUpQuestions) ? meta.followUpQuestions : []
})

defineEmits<{ followUp: [text: string] }>()
</script>

<template>
  <div :class="isUser ? 'flex justify-end' : 'flex justify-start'">
    <div :class="isUser ? 'max-w-[82%]' : 'max-w-[88%]'" class="min-w-0">
      <!-- User -->
      <div
        v-if="isUser"
        class="bg-ink text-bg rounded-card-tight px-4 py-3 text-[13.5px] leading-relaxed whitespace-pre-wrap"
      >
        {{ message.content }}
      </div>

      <!-- Assistant -->
      <div v-else-if="isAssistant" class="space-y-2">
        <div
          v-if="modelLabel"
          class="text-[11px] font-mono uppercase tracking-mono text-mute-2 px-1"
        >
          {{ modelLabel }}
        </div>
        <div class="bg-card border border-line rounded-card-tight px-4 py-3.5 relative">
          <p class="text-[13.5px] leading-relaxed text-ink-2 whitespace-pre-wrap">
            {{ message.content }}
          </p>
          <ul v-if="safetyNotes.length" class="mt-3 space-y-1 pt-3 border-t border-line">
            <li
              v-for="(note, i) in safetyNotes"
              :key="i"
              class="text-[11.5px] text-mute flex gap-2 leading-snug"
            >
              <span class="font-mono text-warn">⚠</span>
              <span>{{ note }}</span>
            </li>
          </ul>
        </div>
        <div v-if="followUpQuestions.length" class="flex flex-wrap gap-1.5 mt-2">
          <button
            v-for="(q, i) in followUpQuestions"
            :key="i"
            type="button"
            class="text-[11px] font-mono lowercase tracking-tight bg-bg border border-line hover:border-accent rounded-card-tight px-3 py-1.5 text-ink-2 transition"
            @click="$emit('followUp', q)"
          >
            {{ q }}
          </button>
        </div>
      </div>

      <!-- System / fallback -->
      <div
        v-else
        class="text-[11px] font-mono uppercase tracking-mono text-mute-2 text-center py-2"
      >
        {{ message.content }}
      </div>
    </div>
  </div>
</template>

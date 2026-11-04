<script setup lang="ts">
import { COACH_TOOL_LABELS, type CoachMessageDto } from '~~/shared/schemas/coach'

/**
 * Single message bubble. User and assistant get clearly different treatments:
 * the user reads as a hard-edged ink statement; the assistant reads as the
 * paper card with a mono-label header announcing the model + latency.
 */
const props = defineProps<{ message: CoachMessageDto }>()

const isUser = computed(() => props.message.role === 'user')
const isAssistant = computed(() => props.message.role === 'assistant')

const isAdmin = computed(() => useCurrentUser().value?.role === 'admin')

const modelLabel = computed(() => {
  const meta = (props.message.meta ?? {}) as { model?: string; fallbackModel?: boolean }
  if (!meta.model) return null
  return isAdmin.value ? `AI Coach · ${meta.model}${meta.fallbackModel ? ' (budget mode)' : ''}` : 'AI Coach'
})

/** "Looked at: analysing the session, reading swim sets" from the stored tool calls. */
const lookedAt = computed(() => {
  const meta = (props.message.meta ?? {}) as { toolCalls?: { name: string }[] }
  if (!Array.isArray(meta.toolCalls) || !meta.toolCalls.length) return null
  const labels = [...new Set(meta.toolCalls.map((t) => COACH_TOOL_LABELS[t.name] ?? t.name))]
  return labels.join(' · ')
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
    <div :class="isUser ? 'max-w-[85%]' : 'w-full'" class="min-w-0">
      <!-- User -->
      <div
        v-if="isUser"
        class="bg-ink text-bg rounded-card-tight rounded-br-md px-4 py-3 text-[13.5px] leading-relaxed whitespace-pre-wrap"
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
        <div class="bg-card border border-line rounded-card-tight px-4 py-3.5 relative min-w-0">
          <UiMarkdown :source="message.content" />
          <p v-if="lookedAt" class="mt-3 pt-2.5 border-t border-line text-[11px] font-mono text-mute-2 leading-snug">
            {{ lookedAt }}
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
        <CoachDebugStrip v-if="isAdmin" :meta="message.meta" />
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

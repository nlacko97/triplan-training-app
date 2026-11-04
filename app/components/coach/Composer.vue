<script setup lang="ts">
/**
 * Composer = textarea + send + quick-prompt chips. Auto-grows up to 6 lines.
 * Cmd/Ctrl + Enter submits. Disabled state when the rate limit is exhausted.
 */
const props = defineProps<{
  busy: boolean
  disabled?: boolean
  disabledReason?: string | null
  showQuickPrompts?: boolean
  /** Prefill (e.g. from `/coach?prompt=…`) — never auto-sent. */
  initialDraft?: string | null
}>()

const emit = defineEmits<{ submit: [text: string] }>()

const draft = ref(props.initialDraft ?? '')
const textarea = ref<HTMLTextAreaElement | null>(null)

const QUICK_PROMPTS = [
  'How did my last session go?',
  'Plan my next week',
  "I'm tired — should I back off this week?",
  'How is my recovery trending?',
  'Am I getting fitter on the bike?',
  'What should I focus on this block?',
]

function autosize() {
  const el = textarea.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${Math.min(el.scrollHeight, 180)}px`
}

watch(draft, () => nextTick(autosize))

function send() {
  if (props.busy || props.disabled) return
  const text = draft.value.trim()
  if (!text) return
  emit('submit', text)
  draft.value = ''
  nextTick(autosize)
}

function sendPrompt(p: string) {
  if (props.busy || props.disabled) return
  emit('submit', p)
}

function onKeydown(e: KeyboardEvent) {
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
    e.preventDefault()
    send()
  }
}
</script>

<template>
  <div class="space-y-3">
    <div
      v-if="showQuickPrompts"
      class="flex flex-wrap gap-1.5"
    >
      <button
        v-for="p in QUICK_PROMPTS"
        :key="p"
        type="button"
        class="text-[11px] font-mono lowercase tracking-tight bg-card border border-line hover:border-accent rounded-card-tight px-3 py-1.5 text-ink-2 transition disabled:opacity-40 disabled:cursor-not-allowed"
        :disabled="busy || disabled"
        @click="sendPrompt(p)"
      >
        {{ p }}
      </button>
    </div>

    <div class="bg-card border border-line rounded-card-tight p-2 shadow-soft focus-within:border-accent transition">
      <textarea
        ref="textarea"
        v-model="draft"
        rows="1"
        maxlength="8000"
        placeholder="Ask your coach… (⌘/Ctrl + Enter to send)"
        class="w-full bg-transparent text-[13.5px] leading-relaxed text-ink-2 placeholder:text-mute-2 px-2 py-1.5 resize-none focus:outline-none"
        :disabled="busy || disabled"
        @input="autosize"
        @keydown="onKeydown"
      />
      <div class="flex items-end justify-between gap-2 pl-2 pr-1 pt-1.5">
        <p class="text-[11px] font-mono text-mute-2 leading-snug truncate">
          {{ disabled && disabledReason ? disabledReason : draft.length ? `${draft.length} chars` : 'Ask about a session, your week, recovery or a plan.' }}
        </p>
        <button
          type="button"
          class="shrink-0 px-4 py-2 rounded-card-tight text-[12.5px] font-medium bg-ink text-bg hover:bg-ink-2 transition disabled:bg-line disabled:text-mute disabled:cursor-not-allowed"
          :disabled="busy || disabled || !draft.trim()"
          @click="send"
        >
          {{ busy ? 'Sending…' : 'Send' }}
        </button>
      </div>
    </div>
  </div>
</template>

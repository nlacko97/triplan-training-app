<script setup lang="ts">
/**
 * The coach's reply while it streams: the tool steps it has taken so far
 * ("Analysing the session…") and the text as it arrives. Replaced by the
 * stored message when the turn finishes.
 */
const props = defineProps<{ text: string; steps: string[] }>()
const current = computed(() => props.steps.at(-1) ?? 'Thinking')
const earlier = computed(() => [...new Set(props.steps.slice(0, -1))].filter((s) => s !== current.value))
</script>

<template>
  <div class="flex justify-start">
    <div class="w-full md:max-w-[88%] min-w-0 space-y-2">
      <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 px-1 flex items-center gap-2" aria-live="polite">
        <span class="w-1.5 h-1.5 rounded-full bg-accent animate-pulse" />
        <span v-if="!text">AI Coach · {{ current }}…</span>
        <span v-else>AI Coach · writing</span>
      </div>
      <div class="bg-card border border-line rounded-card-tight px-4 py-3.5 min-w-0">
        <UiMarkdown v-if="text" :source="text" />
        <div v-else class="inline-flex items-center gap-1.5 py-1">
          <span class="w-2 h-2 rounded-full bg-mute-2 typing-dot" style="animation-delay: 0s" />
          <span class="w-2 h-2 rounded-full bg-mute-2 typing-dot" style="animation-delay: 0.15s" />
          <span class="w-2 h-2 rounded-full bg-mute-2 typing-dot" style="animation-delay: 0.3s" />
        </div>
        <p v-if="earlier.length || (text && steps.length)" class="mt-3 pt-2.5 border-t border-line text-[11px] font-mono text-mute-2 leading-snug">
          {{ [...new Set(steps)].join(' · ') }}
        </p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.typing-dot {
  animation: typingPulse 1.05s ease-in-out infinite;
}
@keyframes typingPulse {
  0%, 80%, 100% {
    transform: scale(0.6);
    opacity: 0.4;
  }
  40% {
    transform: scale(1);
    opacity: 1;
  }
}
</style>

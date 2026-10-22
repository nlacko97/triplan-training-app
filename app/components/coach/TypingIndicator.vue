<script setup lang="ts">
/** Three-dot scaling animation in the assistant bubble silhouette. Keeps the
 *  layout from jumping when the real bubble streams in. */
</script>

<template>
  <div class="flex justify-start">
    <div class="max-w-[88%]">
      <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-2 px-1">
        AI Coach · thinking
      </div>
      <div class="bg-card border border-line rounded-card-tight px-4 py-4 inline-flex items-center gap-1.5">
        <span class="w-2 h-2 rounded-full bg-mute-2 typing-dot" style="animation-delay: 0s" />
        <span class="w-2 h-2 rounded-full bg-mute-2 typing-dot" style="animation-delay: 0.15s" />
        <span class="w-2 h-2 rounded-full bg-mute-2 typing-dot" style="animation-delay: 0.3s" />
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

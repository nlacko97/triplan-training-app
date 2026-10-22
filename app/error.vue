<script setup lang="ts">
const props = defineProps<{
  error: { statusCode: number; message: string }
}>()

const handleError = () => clearError({ redirect: '/' })
</script>

<template>
  <div class="min-h-dvh grain-overlay flex items-center justify-center px-4">
    <div class="max-w-mobile w-full text-center">
      <div class="font-mono uppercase tracking-mono text-[11px] text-accent mb-3">
        Error · {{ props.error.statusCode }}
      </div>
      <div class="font-display font-extrabold text-4xl leading-tight mb-3">
        Something tipped over.
      </div>
      <p class="text-mute mb-6">{{ props.error.message }}</p>
      <button
        class="px-5 py-3 rounded-card-tight bg-ink text-bg font-medium text-sm"
        @click="handleError"
      >
        Back to home
      </button>
    </div>
  </div>
</template>

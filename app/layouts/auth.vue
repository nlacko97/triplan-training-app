<script setup lang="ts">
/**
 * Public layout for /login + /register. No nav, no rails — just the cream
 * background, brand mark, and the form card.
 */
</script>

<template>
  <div class="min-h-dvh flex items-center justify-center px-4 py-12">
    <div class="w-full max-w-mobile">
      <div class="flex items-center justify-center mb-6">
        <div
          class="w-10 h-10 rounded-xl bg-ink text-bg flex items-center justify-center font-display font-bold text-sm"
        >
          TP
        </div>
        <span class="ml-3 font-display font-bold tracking-tight text-lg">TriPlan</span>
      </div>
      <slot />
    </div>
  </div>
</template>

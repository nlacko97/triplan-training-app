<script setup lang="ts">
/**
 * Public document layout (privacy, terms, company details): brand bar, a
 * readable column, footer links. Theme-aware, no app navigation.
 */
const year = new Date().getFullYear()
</script>

<template>
  <div class="min-h-dvh flex flex-col bg-bg text-ink">
    <header class="flex items-center justify-between px-4 sm:px-8 py-5 border-b border-line">
      <NuxtLink to="/" class="flex items-center gap-3">
        <span class="w-9 h-9 rounded-xl bg-ink text-bg flex items-center justify-center font-display font-bold text-xs">TP</span>
        <span class="font-display font-bold tracking-tight">TriPlan</span>
      </NuxtLink>
      <NuxtLink to="/login" class="text-sm font-medium hover:underline underline-offset-4">Sign in</NuxtLink>
    </header>
    <main class="flex-1 w-full max-w-[720px] mx-auto px-4 sm:px-8 py-10 sm:py-14">
      <slot />
    </main>
    <footer class="border-t border-line px-4 sm:px-8 py-6 flex flex-wrap gap-4 justify-between text-xs text-mute">
      <span>© {{ year }} TriPlan</span>
      <nav class="flex gap-5">
        <NuxtLink to="/privacy" class="hover:text-ink">Privacy</NuxtLink>
        <NuxtLink to="/terms" class="hover:text-ink">Terms</NuxtLink>
        <NuxtLink to="/legal" class="hover:text-ink">Company</NuxtLink>
      </nav>
    </footer>
  </div>
</template>

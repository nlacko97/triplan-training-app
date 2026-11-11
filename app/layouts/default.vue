<script setup lang="ts">
/**
 * Default authenticated layout.
 *
 * Mobile (<768px): mockup-faithful — bottom dark nav, single column max-w-mobile.
 * Desktop (≥768px): fixed left rail replaces bottom nav. Main column stays
 * centered with the same vertical reading order. A right rail can be added by
 * a page at ≥1100px when desired.
 *
 * <UiCommandPalette> is mounted here once; ⌘K / Ctrl+K opens it anywhere.
 */
const { collapsed } = useNavRail()
</script>

<template>
  <div class="min-h-dvh">
    <a
      href="#main"
      class="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:rounded-full focus:bg-ink focus:text-bg"
    >
      Skip to content
    </a>
    <UiNavRail />

    <main
      id="main"
      tabindex="-1"
      class="focus:outline-none pb-32 md:pb-8 relative z-10 transition-[padding] duration-200"
      :class="collapsed ? 'md:pl-20' : 'md:pl-56'"
    >
      <div class="mx-auto px-3 md:px-6 max-w-mobile md:max-w-desktop">
        <slot />
      </div>
    </main>

    <UiNavBottom />
    <UiCommandPalette />
  </div>
</template>

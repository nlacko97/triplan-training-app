<script setup lang="ts">
import { primaryNavItems, secondaryNavItems, adminNavItems, isNavActive } from './nav-items'
import { authClient } from '~/lib/auth-client'
import { useCommandPalette } from '~/lib/command-palette'

const route = useRoute()
const user = useCurrentUser()

const isActive = (to: string) => isNavActive(route.path, to)

const palette = useCommandPalette()

const expanded = useState('nav-rail-expanded', () => false)
// Labels always show at xl (≥1280px), where the rail is wide enough to hold
// them; below that they show only while the rail is expanded.
const labelVis = computed(() => (expanded.value ? '' : 'hidden xl:block'))
function toggle() {
  expanded.value = !expanded.value
}

async function signOut() {
  await authClient.signOut()
  user.value = null
  await navigateTo('/login')
}

const initials = computed(() => {
  const name = user.value?.name ?? ''
  return (
    name
      .split(/\s+/)
      .map((w: string) => w[0])
      .filter(Boolean)
      .slice(0, 2)
      .join('')
      .toUpperCase() || '··'
  )
})
</script>

<template>
  <aside
    class="pin-light hidden md:flex fixed top-0 left-0 h-dvh flex-col bg-ink text-bg z-20 transition-[width] duration-200 border-r border-white/5"
    :class="expanded ? 'w-60' : 'w-20 xl:w-56'"
  >
    <!-- Brand -->
    <div class="px-4 py-5 flex items-center gap-3">
      <div
        aria-hidden="true"
        class="w-10 h-10 rounded-xl bg-accent flex items-center justify-center font-display font-bold text-white text-sm shrink-0"
      >
        TP
      </div>
      <div :class="labelVis" class="font-display font-bold tracking-tight leading-none">
        TriPlan
      </div>
    </div>

    <!-- Search / command palette -->
    <div class="px-3 mt-1">
      <button
        type="button"
        aria-haspopup="dialog"
        :aria-expanded="palette.open.value"
        aria-keyshortcuts="Meta+K Control+K"
        :aria-label="expanded ? undefined : 'Search (⌘K)'"
        :title="expanded ? undefined : 'Search  ⌘K'"
        class="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-bg/70 hover:text-bg bg-white/5 hover:bg-white/10 transition"
        @click="palette.show()"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" class="w-[18px] h-[18px] shrink-0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <span :class="labelVis" class="flex-1 text-left text-sm">Search</span>
        <kbd :class="labelVis" class="text-[11px] font-mono text-bg/50">⌘K</kbd>
      </button>
    </div>

    <!-- Items -->
    <nav aria-label="Primary" class="flex-1 px-3 mt-3 space-y-1 overflow-y-auto">
      <NuxtLink
        v-for="item in primaryNavItems"
        :key="item.to"
        :to="item.to"
        :aria-current="isActive(item.to) ? 'page' : undefined"
        :aria-label="expanded ? undefined : item.label"
        :title="expanded ? undefined : item.label"
        class="flex items-center gap-3 px-3 py-2.5 rounded-xl transition"
        :class="isActive(item.to) ? 'bg-accent text-white' : 'text-bg/70 hover:text-bg hover:bg-white/5'"
      >
        <component :is="item.icon" class="w-[18px] h-[18px] shrink-0" />
        <span :class="labelVis" class="text-sm font-medium">{{ item.label }}</span>
      </NuxtLink>

      <div class="my-2 mx-3 border-t border-white/10" role="presentation" />

      <NuxtLink
        v-for="item in secondaryNavItems"
        :key="item.to"
        :to="item.to"
        :aria-current="isActive(item.to) ? 'page' : undefined"
        :aria-label="expanded ? undefined : item.label"
        :title="expanded ? undefined : item.label"
        class="flex items-center gap-3 px-3 py-2.5 rounded-xl transition"
        :class="isActive(item.to) ? 'bg-accent text-white' : 'text-bg/70 hover:text-bg hover:bg-white/5'"
      >
        <component :is="item.icon" class="w-[18px] h-[18px] shrink-0" />
        <span :class="labelVis" class="text-sm font-medium">{{ item.label }}</span>
      </NuxtLink>

      <!-- Admin-only -->
      <template v-if="user?.role === 'admin'">
        <div
          v-if="expanded"
          class="px-3 pt-4 pb-1 text-[11px] uppercase tracking-mono font-mono text-bg/40"
        >
          Admin
        </div>
        <div v-else class="my-2 mx-3 border-t border-white/10" role="presentation" />
        <NuxtLink
          v-for="item in adminNavItems"
          :key="item.to"
          :to="item.to"
          :aria-current="isActive(item.to) ? 'page' : undefined"
          :aria-label="expanded ? undefined : `Admin: ${item.label}`"
          :title="expanded ? undefined : item.label"
          class="flex items-center gap-3 px-3 py-2.5 rounded-xl transition"
          :class="isActive(item.to) ? 'bg-accent text-white' : 'text-bg/70 hover:text-bg hover:bg-white/5'"
        >
          <component :is="item.icon" class="w-[18px] h-[18px] shrink-0" />
          <span :class="labelVis" class="text-sm font-medium">{{ item.label }}</span>
        </NuxtLink>
      </template>
    </nav>

    <!-- Footer: collapse + user -->
    <div class="px-3 pb-4 space-y-2">
      <button
        type="button"
        class="xl:hidden w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-bg/60 hover:text-bg hover:bg-white/5 transition"
        :aria-label="expanded ? 'Collapse navigation' : 'Expand navigation'"
        :aria-expanded="expanded"
        @click="toggle"
      >
        <svg
          aria-hidden="true"
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          class="shrink-0 transition-transform"
          :class="{ 'rotate-180': expanded }"
        >
          <path d="m9 6 6 6-6 6" />
        </svg>
        <span v-if="expanded" class="text-[11px] font-mono uppercase tracking-mono">
          Collapse
        </span>
      </button>

      <div
        v-if="user"
        class="flex items-center gap-3 px-3 py-2.5 rounded-xl bg-white/5"
      >
        <div
          role="img"
          :aria-label="user.name"
          :title="user.name"
          class="w-8 h-8 rounded-full bg-bg text-ink flex items-center justify-center font-display font-bold text-[12px] shrink-0"
        >
          {{ initials }}
        </div>
        <div :class="labelVis" class="flex-1 min-w-0">
          <div class="text-sm font-medium truncate">{{ user.name }}</div>
          <button
            type="button"
            class="text-[11px] font-mono uppercase tracking-mono text-bg/50 hover:text-accent transition"
            @click="signOut"
          >
            Sign out
          </button>
        </div>
      </div>
    </div>
  </aside>
</template>

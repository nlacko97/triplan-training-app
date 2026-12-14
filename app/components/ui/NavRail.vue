<script setup lang="ts">
import { pinnedNavItems, navGroups, settingsNavItem, adminNavItems, isNavActive, type NavItem } from './nav-items'
import { authClient } from '~/lib/auth-client'
import { useCommandPalette } from '~/lib/command-palette'

const route = useRoute()
const user = useCurrentUser()

const isActive = (to: string) => isNavActive(route.path, to)

const palette = useCommandPalette()

// Collapsed = icons only. Sections fold shut only while labels show; in the
// icon-only rail every destination stays one click away.
const { collapsed, toggle, isGroupOpen, toggleGroup, openGroup, applyResponsiveDefault } = useNavRail()
const showLabels = computed(() => !collapsed.value)

const groupHasActive = (items: NavItem[]) => items.some((i) => isActive(i.to))
// Landing on a page inside a folded section opens it.
watch(
  () => route.path,
  () => {
    for (const g of navGroups) if (groupHasActive(g.items)) openGroup(g.id)
  },
  { immediate: true },
)
const groupVisible = (g: { id: string; items: NavItem[] }) =>
  collapsed.value || isGroupOpen(g.id) || groupHasActive(g.items)

onMounted(applyResponsiveDefault)

async function signOut() {
  await authClient.signOut()
  user.value = null
  clearPageCache()
  await navigateTo('/login')
}

const linkClass = (to: string) =>
  isActive(to) ? 'bg-accent text-white' : 'text-bg/70 hover:text-bg hover:bg-white/5'
</script>

<template>
  <aside
    class="pin-light hidden md:flex fixed top-0 left-0 h-dvh flex-col bg-ink text-bg z-20 transition-[width] duration-200 border-r border-white/5"
    :class="collapsed ? 'w-20' : 'w-56'"
  >
    <!-- Brand -->
    <div class="px-4 py-5 flex items-center gap-3">
      <div
        aria-hidden="true"
        class="w-10 h-10 rounded-xl bg-accent flex items-center justify-center font-display font-bold text-white text-sm shrink-0"
      >
        TP
      </div>
      <div v-if="showLabels" class="font-display font-bold tracking-tight leading-none">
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
        :aria-label="showLabels ? undefined : 'Search (⌘K)'"
        :title="showLabels ? undefined : 'Search  ⌘K'"
        class="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-bg/70 hover:text-bg bg-white/5 hover:bg-white/10 transition"
        @click="palette.show()"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" class="w-[18px] h-[18px] shrink-0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <span v-if="showLabels" class="flex-1 text-left text-sm">Search</span>
        <kbd v-if="showLabels" class="text-[11px] font-mono text-bg/50">⌘K</kbd>
      </button>
    </div>

    <!-- Items -->
    <nav aria-label="Primary" class="rail-scroll flex-1 px-3 mt-3 space-y-1 overflow-y-auto">
      <NuxtLink
        v-for="item in pinnedNavItems"
        :key="item.to"
        :to="item.to"
        :aria-current="isActive(item.to) ? 'page' : undefined"
        :aria-label="showLabels ? undefined : item.label"
        :title="showLabels ? undefined : item.label"
        class="flex items-center gap-3 px-3 py-2.5 rounded-xl transition"
        :class="linkClass(item.to)"
      >
        <component :is="item.icon" class="w-[18px] h-[18px] shrink-0" />
        <span v-if="showLabels" class="text-sm font-medium">{{ item.label }}</span>
      </NuxtLink>

      <section v-for="g in navGroups" :key="g.id" :aria-label="g.label">
        <button
          v-if="showLabels"
          type="button"
          class="w-full flex items-center justify-between px-3 pt-4 pb-1 text-[11px] uppercase tracking-mono font-mono text-bg/40 hover:text-bg/70 transition"
          :aria-expanded="groupVisible(g)"
          :aria-controls="`rail-group-${g.id}`"
          @click="toggleGroup(g.id)"
        >
          {{ g.label }}
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            class="w-3 h-3 transition-transform"
            :class="{ '-rotate-90': !isGroupOpen(g.id) }"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
        <div v-else class="my-2 mx-3 border-t border-white/10" role="presentation" />

        <ul v-show="groupVisible(g)" :id="`rail-group-${g.id}`" class="space-y-1">
          <li v-for="item in g.items" :key="item.to">
            <NuxtLink
              :to="item.to"
              :aria-current="isActive(item.to) ? 'page' : undefined"
              :aria-label="showLabels ? undefined : item.label"
              :title="showLabels ? undefined : item.label"
              class="flex items-center gap-3 px-3 py-2.5 rounded-xl transition"
              :class="linkClass(item.to)"
            >
              <component :is="item.icon" class="w-[18px] h-[18px] shrink-0" />
              <span v-if="showLabels" class="text-sm font-medium">{{ item.label }}</span>
            </NuxtLink>
          </li>
        </ul>
      </section>

      <!-- Admin-only -->
      <section v-if="user?.role === 'admin'" aria-label="Admin">
        <div v-if="showLabels" class="px-3 pt-4 pb-1 text-[11px] uppercase tracking-mono font-mono text-bg/40">
          Admin
        </div>
        <div v-else class="my-2 mx-3 border-t border-white/10" role="presentation" />
        <ul class="space-y-1">
          <li v-for="item in adminNavItems" :key="item.to">
            <NuxtLink
              :to="item.to"
              :aria-current="isActive(item.to) ? 'page' : undefined"
              :aria-label="showLabels ? `Admin: ${item.label}` : undefined"
              :title="showLabels ? undefined : item.label"
              class="flex items-center gap-3 px-3 py-2.5 rounded-xl transition"
              :class="linkClass(item.to)"
            >
              <component :is="item.icon" class="w-[18px] h-[18px] shrink-0" />
              <span v-if="showLabels" class="text-sm font-medium">{{ item.label }}</span>
            </NuxtLink>
          </li>
        </ul>
      </section>
    </nav>

    <!-- Footer: settings, collapse, user -->
    <div class="px-3 pb-4 pt-2 space-y-1 border-t border-white/5">
      <NuxtLink
        :to="settingsNavItem.to"
        :aria-current="isActive(settingsNavItem.to) ? 'page' : undefined"
        :aria-label="showLabels ? undefined : settingsNavItem.label"
        :title="showLabels ? undefined : settingsNavItem.label"
        class="flex items-center gap-3 px-3 py-2.5 rounded-xl transition"
        :class="linkClass(settingsNavItem.to)"
      >
        <component :is="settingsNavItem.icon" class="w-[18px] h-[18px] shrink-0" />
        <span v-if="showLabels" class="text-sm font-medium">{{ settingsNavItem.label }}</span>
      </NuxtLink>

      <button
        type="button"
        class="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-bg/60 hover:text-bg hover:bg-white/5 transition"
        :aria-label="collapsed ? 'Expand navigation' : 'Collapse navigation'"
        :aria-expanded="!collapsed"
        :title="collapsed ? 'Expand navigation' : undefined"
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
          :class="{ 'rotate-180': !collapsed }"
        >
          <path d="m9 6 6 6-6 6" />
        </svg>
        <span v-if="showLabels" class="text-sm font-medium">Collapse</span>
      </button>

      <div v-if="user" class="flex items-center gap-3 px-3 py-2.5 rounded-xl bg-white/5">
        <UiUserAvatar :size="32" />
        <div v-if="showLabels" class="flex-1 min-w-0">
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

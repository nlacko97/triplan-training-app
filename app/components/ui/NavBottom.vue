<script setup lang="ts">
import { primaryNavItems, navGroups, settingsNavItem, adminNavItems, isNavActive, MoreIcon } from './nav-items'
import { useCommandPalette } from '~/lib/command-palette'

const route = useRoute()
const user = useCurrentUser()

const isActive = (to: string) => isNavActive(route.path, to)

// Everything not already in the bottom bar, in the same sections as the desktop rail.
const primaryTo = new Set(primaryNavItems.map((i) => i.to))
const moreGroups = computed(() => {
  const groups = navGroups
    .map((g) => ({ id: g.id, label: g.label, items: g.items.filter((i) => !primaryTo.has(i.to)) }))
    .filter((g) => g.items.length)
  groups.push({
    id: 'account',
    label: 'Account',
    items: [settingsNavItem, ...(user.value?.role === 'admin' ? adminNavItems : [])],
  })
  return groups
})
const moreActive = computed(() => moreGroups.value.some((g) => g.items.some((i) => isActive(i.to))))

const palette = useCommandPalette()
function openSearch() {
  moreOpen.value = false
  palette.show()
}

const moreOpen = ref(false)
const sheet = ref<HTMLElement | null>(null)
const sheetId = `more-sheet-${useId()}`
useFocusTrap(sheet, moreOpen, () => (moreOpen.value = false))

// Navigating anywhere closes the sheet.
watch(
  () => route.fullPath,
  () => (moreOpen.value = false),
)
</script>

<template>
  <nav
    aria-label="Primary"
    class="pin-light fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-mobile px-3 pb-3 md:hidden z-20"
  >
    <div class="rounded-3xl px-2 py-2 flex items-center justify-around bg-ink text-bg shadow-nav">
      <NuxtLink
        v-for="item in primaryNavItems"
        :key="item.to"
        :to="item.to"
        :aria-current="isActive(item.to) ? 'page' : undefined"
        class="flex flex-col items-center justify-center gap-1 min-h-[44px] min-w-[44px] py-1.5 rounded-2xl transition shrink-0"
        :class="isActive(item.to) ? 'bg-accent text-white px-3' : 'opacity-60 hover:opacity-100 px-2'"
      >
        <component :is="item.icon" class="w-[18px] h-[18px]" />
        <span class="text-[11px] font-medium leading-none">
          {{ item.label }}
        </span>
      </NuxtLink>
      <button
        type="button"
        aria-haspopup="dialog"
        :aria-expanded="moreOpen"
        :aria-controls="sheetId"
        class="flex flex-col items-center justify-center gap-1 min-h-[44px] min-w-[44px] py-1.5 rounded-2xl transition shrink-0"
        :class="moreActive || moreOpen ? 'bg-accent text-white px-3' : 'opacity-60 hover:opacity-100 px-2'"
        @click="moreOpen = !moreOpen"
      >
        <component :is="MoreIcon" class="w-[18px] h-[18px]" />
        <span class="text-[11px] font-medium leading-none">More</span>
      </button>
    </div>
  </nav>

  <Teleport to="body">
    <Transition
      enter-active-class="transition duration-150 ease-out"
      enter-from-class="opacity-0"
      enter-to-class="opacity-100"
      leave-active-class="transition duration-100 ease-in"
      leave-from-class="opacity-100"
      leave-to-class="opacity-0"
    >
      <div
        v-if="moreOpen"
        class="fixed inset-0 z-40 md:hidden bg-black/40 backdrop-blur-sm flex items-end justify-center"
        @click.self="moreOpen = false"
      >
        <div
          :id="sheetId"
          ref="sheet"
          role="dialog"
          aria-modal="true"
          aria-label="More destinations"
          tabindex="-1"
          class="w-full max-w-mobile bg-card border border-line rounded-t-card px-3 pt-3 pb-6 shadow-xl animate-rise focus:outline-none"
        >
          <div class="flex items-center justify-between px-2 pb-2">
            <span class="text-[11px] font-mono uppercase tracking-mono text-mute">More</span>
            <button
              type="button"
              aria-label="Close menu"
              class="w-8 h-8 rounded-full hover:bg-bg text-mute-2 hover:text-ink transition flex items-center justify-center"
              @click="moreOpen = false"
            >
              <svg viewBox="0 0 24 24" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
                <path d="M6 6l12 12M6 18 18 6" />
              </svg>
            </button>
          </div>
          <button
            type="button"
            aria-haspopup="dialog"
            class="w-full mb-2 flex items-center gap-3 px-4 py-3.5 rounded-card-tight border border-line bg-bg text-mute hover:border-ink hover:text-ink transition"
            @click="openSearch"
          >
            <svg viewBox="0 0 24 24" class="w-[18px] h-[18px] shrink-0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <span class="text-[13px]">Search pages, activities, actions…</span>
          </button>
          <div class="max-h-[55dvh] overflow-y-auto space-y-4">
            <section v-for="g in moreGroups" :key="g.id" :aria-label="g.label">
              <div class="px-2 pb-1.5 text-[11px] font-mono uppercase tracking-mono text-mute-2">{{ g.label }}</div>
              <ul class="grid grid-cols-2 gap-2">
                <li v-for="item in g.items" :key="item.to">
                  <NuxtLink
                    :to="item.to"
                    :aria-current="isActive(item.to) ? 'page' : undefined"
                    class="flex items-center gap-3 px-4 py-3.5 rounded-card-tight border transition"
                    :class="isActive(item.to) ? 'border-accent bg-accent-soft text-accent' : 'border-line hover:border-ink text-ink'"
                  >
                    <component :is="item.icon" class="w-[18px] h-[18px] shrink-0" />
                    <span class="text-[13px] font-medium">{{ item.label }}</span>
                  </NuxtLink>
                </li>
              </ul>
            </section>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

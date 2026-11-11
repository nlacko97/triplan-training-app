<script setup lang="ts">
/**
 * ⌘K / Ctrl+K command palette. Mounted once in the default layout; opened by
 * the shortcut, the search button on the desktop rail or the mobile "More"
 * sheet (all flip `useCommandPalette().open`).
 *
 * Fuzzy search over navigation, actions, recent activities and this week's
 * plan sessions. Keyboard-first: ↑/↓ move, Enter runs, Esc closes. ARIA:
 * the input is a combobox controlling a listbox; the highlighted option is
 * exposed through aria-activedescendant so focus never leaves the input.
 */
import type { Component } from 'vue'
import { navItems, adminNavItems } from './nav-items'
import { fuzzyMatch, useCommandPalette, weekBounds } from '~/lib/command-palette'
import type { ApiPlan, ApiPlanSession } from '~~/shared/schemas/plan'

type Group = 'Actions' | 'Go to' | 'This week' | 'Activities'

type Command = {
  id: string
  group: Group
  label: string
  /** Extra text searched but shown muted (date, sport, …). */
  hint?: string
  keywords?: string
  icon?: Component
  /** Sport key → coloured dot instead of an icon. */
  sport?: string
  /** Always shown while the query is non-empty (e.g. "Ask coach: …"). */
  sticky?: boolean
  run: () => void | Promise<void>
}

type ActivityRow = { id: number; externalId: string; title: string; date: string; sport: string; distanceM: number | null }

const { open, hide, toggle } = useCommandPalette()
const user = useCurrentUser()
const route = useRoute()
const { setTheme } = useTheme()

const query = ref('')
const activeIndex = ref(0)
const status = ref<{ tone: 'mute' | 'positive' | 'danger'; text: string } | null>(null)
const busy = ref(false)

const panel = ref<HTMLElement | null>(null)
const input = ref<HTMLInputElement | null>(null)
const listbox = ref<HTMLElement | null>(null)
const uid = useId()
const listId = `cmdk-list-${uid}`
const optId = (i: number) => `cmdk-opt-${uid}-${i}`

useFocusTrap(panel, open, hide)

// ── Remote data (lazy, refreshed at most every 5 minutes) ───────────────────
const activities = ref<ActivityRow[]>([])
const weekSessions = ref<ApiPlanSession[]>([])
const loading = ref(false)
let loadedAt = 0

async function loadData() {
  if (loading.value || Date.now() - loadedAt < 5 * 60_000) return
  loading.value = true
  try {
    const [acts, plan] = await Promise.allSettled([
      $fetch<{ activities: ActivityRow[] }>('/api/activities', { query: { limit: 50 } }),
      $fetch<{ plan: ApiPlan | null }>('/api/plan/active'),
    ])
    if (acts.status === 'fulfilled') activities.value = acts.value.activities
    if (plan.status === 'fulfilled' && plan.value.plan) {
      const { from, to } = weekBounds()
      weekSessions.value = plan.value.plan.sessions.filter(
        (s) => s.scheduledDate >= from && s.scheduledDate <= to && s.type !== 'rest',
      )
    }
    loadedAt = Date.now()
  } finally {
    loading.value = false
  }
}

// ── Commands ────────────────────────────────────────────────────────────────
async function go(to: string): Promise<void> {
  hide()
  await navigateTo(to)
}

function effectiveDark(): boolean {
  if (typeof document === 'undefined') return false
  const forced = document.documentElement.getAttribute('data-theme')
  if (forced) return forced === 'dark'
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false
}

async function syncNow() {
  busy.value = true
  status.value = { tone: 'mute', text: 'Syncing with intervals.icu…' }
  try {
    await $fetch('/api/sync/intervals-icu/sync', { method: 'POST' })
    status.value = { tone: 'positive', text: 'Sync complete.' }
    loadedAt = 0
    await refreshNuxtData()
  } catch (e) {
    const msg = (e as { data?: { statusMessage?: string }; statusMessage?: string })
    status.value = {
      tone: 'danger',
      text: `Sync failed${msg.data?.statusMessage || msg.statusMessage ? `: ${msg.data?.statusMessage ?? msg.statusMessage}` : '.'}`,
    }
  } finally {
    busy.value = false
  }
}

const EXTRA_DESTINATIONS: Array<{ to: string; label: string; keywords: string }> = [
  { to: '/settings/profile', label: 'Settings · Profile', keywords: 'account name' },
  { to: '/settings/metrics', label: 'Settings · Metrics', keywords: 'ftp css threshold zones lthr' },
  { to: '/settings/integrations', label: 'Settings · Integrations', keywords: 'intervals garmin connect' },
  { to: '/learn/glossary', label: 'Learn · Glossary', keywords: 'definitions terms metrics meaning what is' },
]

const staticCommands = computed<Command[]>(() => {
  const nav = [...navItems, ...(user.value?.role === 'admin' ? adminNavItems : [])]
  const navCmds: Command[] = nav.map((n) => ({
    id: `nav:${n.to}`,
    group: 'Go to',
    label: n.label,
    hint: n.to,
    icon: n.icon,
    run: () => go(n.to),
  }))
  const extra: Command[] = EXTRA_DESTINATIONS.map((d) => ({
    id: `nav:${d.to}`,
    group: 'Go to',
    label: d.label,
    hint: d.to,
    keywords: d.keywords,
    run: () => go(d.to),
  }))
  const actions: Command[] = [
    {
      id: 'act:log',
      group: 'Actions',
      label: "Log today's session…",
      keywords: 'complete done rpe check',
      run: () => go('/plan?focus=today'),
    },
    {
      id: 'act:sync',
      group: 'Actions',
      label: 'Sync now',
      hint: 'intervals.icu',
      keywords: 'refresh import pull',
      run: syncNow,
    },
    {
      id: 'act:theme',
      group: 'Actions',
      label: 'Toggle theme',
      hint: 'light / dark',
      keywords: 'dark mode light appearance',
      run: () => {
        setTheme(effectiveDark() ? 'light' : 'dark')
      },
    },
    {
      id: 'act:race',
      group: 'Actions',
      label: 'New race',
      keywords: 'add event goal',
      run: () => go('/races?new=1'),
    },
  ]
  return [...actions, ...navCmds, ...extra]
})

const dataCommands = computed<Command[]>(() => {
  const sessions: Command[] = weekSessions.value.map((s) => ({
    id: `ses:${s.id}`,
    group: 'This week',
    label: s.title,
    hint: `${dayLabel(s.scheduledDate)}${s.durationMin ? ` · ${s.durationMin} min` : ''}`,
    keywords: s.type,
    sport: s.type,
    run: () => go(`/plan?focus=${s.scheduledDate}`),
  }))
  const acts: Command[] = activities.value.map((a) => ({
    id: `act:${a.id}`,
    group: 'Activities',
    label: a.title || sportLabel(a.sport),
    hint: `${dayLabel(a.date)}${a.distanceM ? ` · ${(a.distanceM / 1000).toFixed(1)} km` : ''}`,
    keywords: a.sport,
    sport: a.sport,
    run: () => go(`/activities/${a.externalId}`),
  }))
  return [...sessions, ...acts]
})

function dayLabel(iso: string): string {
  const d = new Date(`${iso}T00:00:00`)
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
}

const GROUP_ORDER: Group[] = ['Actions', 'Go to', 'This week', 'Activities']
const GROUP_CAP: Record<Group, number> = { Actions: 8, 'Go to': 8, 'This week': 7, Activities: 8 }

const results = computed<Command[]>(() => {
  const q = query.value.trim()
  const askCoach: Command[] = q
    ? [
        {
          id: 'act:ask',
          group: 'Actions',
          label: `Ask coach: ${q}`,
          sticky: true,
          run: () => go(`/coach?prompt=${encodeURIComponent(q)}`),
        },
      ]
    : []

  const all = [...staticCommands.value, ...dataCommands.value]
  if (!q) {
    // Empty query: actions, navigation, then this week's sessions + 5 latest activities.
    const byGroup = (g: Group, cap: number) => all.filter((c) => c.group === g).slice(0, cap)
    return [...byGroup('Actions', 8), ...byGroup('Go to', 20), ...byGroup('This week', 7), ...byGroup('Activities', 5)]
  }

  const scored = all
    .map((c) => {
      const onLabel = fuzzyMatch(q, c.label)
      if (onLabel) return { c, score: onLabel.score }
      // Matches on keywords/hints rank below title matches.
      const onMeta = c.keywords || c.hint ? fuzzyMatch(q, `${c.keywords ?? ''} ${c.hint ?? ''}`) : null
      return onMeta ? { c, score: onMeta.score - 500 } : null
    })
    .filter((x): x is { c: Command; score: number } => x !== null)

  const out: Command[] = []
  for (const g of GROUP_ORDER) {
    const inGroup = scored
      .filter((s) => s.c.group === g)
      .sort((a, b) => b.score - a.score)
      .slice(0, GROUP_CAP[g])
      .map((s) => s.c)
    out.push(...inGroup)
  }
  // "Ask coach" goes first when nothing else matches, otherwise last in Actions.
  const firstNonAction = out.findIndex((c) => c.group !== 'Actions')
  const insertAt = out.length === 0 ? 0 : firstNonAction === -1 ? out.length : firstNonAction
  out.splice(insertAt, 0, ...askCoach)
  return out
})

/** Results with group headers interleaved — headers are presentational only. */
const sections = computed(() => {
  const list: Array<{ group: Group; items: Array<{ cmd: Command; index: number }> }> = []
  results.value.forEach((cmd, index) => {
    let sec = list[list.length - 1]
    if (!sec || sec.group !== cmd.group) {
      sec = { group: cmd.group, items: [] }
      list.push(sec)
    }
    sec.items.push({ cmd, index })
  })
  return list
})

watch(query, () => {
  activeIndex.value = 0
  if (!busy.value) status.value = null
})
watch(results, (r) => {
  if (activeIndex.value >= r.length) activeIndex.value = Math.max(0, r.length - 1)
})

watch(open, (on) => {
  if (on) {
    query.value = ''
    activeIndex.value = 0
    status.value = null
    void loadData()
  }
})

// Navigating anywhere closes the palette.
watch(
  () => route.fullPath,
  () => hide(),
)

function move(delta: number) {
  const n = results.value.length
  if (!n) return
  activeIndex.value = (activeIndex.value + delta + n) % n
  nextTick(() => {
    document.getElementById(optId(activeIndex.value))?.scrollIntoView({ block: 'nearest' })
  })
}

async function runAt(i: number) {
  const cmd = results.value[i]
  if (!cmd || busy.value) return
  await cmd.run()
}

function onInputKeydown(e: KeyboardEvent) {
  switch (e.key) {
    case 'ArrowDown':
      e.preventDefault()
      move(1)
      break
    case 'ArrowUp':
      e.preventDefault()
      move(-1)
      break
    case 'Home':
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault()
        activeIndex.value = 0
      }
      break
    case 'End':
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault()
        activeIndex.value = Math.max(0, results.value.length - 1)
      }
      break
    case 'Enter':
      e.preventDefault()
      void runAt(activeIndex.value)
      break
  }
}

// ── Global shortcut ─────────────────────────────────────────────────────────
function onGlobalKeydown(e: KeyboardEvent) {
  if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    toggle()
  }
}
onMounted(() => window.addEventListener('keydown', onGlobalKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onGlobalKeydown))

const activeId = computed(() => (results.value.length ? optId(activeIndex.value) : undefined))
const isMac = ref(true)
onMounted(() => {
  isMac.value = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
})
</script>

<template>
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
        v-if="open"
        class="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-start justify-center px-3 pt-[12vh] md:pt-[14vh]"
        @mousedown.self="hide()"
      >
        <div
          ref="panel"
          role="dialog"
          aria-modal="true"
          aria-label="Command palette"
          tabindex="-1"
          class="w-full max-w-[560px] bg-card text-ink border border-line rounded-card shadow-hero overflow-hidden animate-scale-in focus:outline-none"
        >
          <!-- Search field -->
          <div class="flex items-center gap-3 px-4 border-b border-line">
            <svg viewBox="0 0 24 24" class="w-[18px] h-[18px] text-mute shrink-0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <input
              ref="input"
              v-model="query"
              data-autofocus
              type="text"
              role="combobox"
              aria-autocomplete="list"
              :aria-expanded="results.length > 0"
              :aria-controls="listId"
              :aria-activedescendant="activeId"
              aria-label="Search pages, actions, activities and sessions"
              placeholder="Search or type a command…"
              autocomplete="off"
              autocorrect="off"
              spellcheck="false"
              class="flex-1 min-w-0 bg-transparent py-4 text-[15px] text-ink placeholder:text-mute-2 focus:outline-none"
              @keydown="onInputKeydown"
            />
            <kbd class="hidden md:inline-flex text-[11px] font-mono uppercase tracking-mono text-mute border border-line rounded-md px-1.5 py-0.5">Esc</kbd>
            <button
              type="button"
              class="md:hidden w-8 h-8 -mr-1 rounded-full text-mute hover:text-ink hover:bg-bg flex items-center justify-center"
              aria-label="Close search"
              @click="hide()"
            >
              <svg viewBox="0 0 24 24" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
                <path d="M6 6l12 12M6 18 18 6" />
              </svg>
            </button>
          </div>

          <!-- Results -->
          <ul
            :id="listId"
            ref="listbox"
            role="listbox"
            aria-label="Results"
            class="max-h-[min(60vh,440px)] overflow-y-auto py-2"
          >
            <li v-for="sec in sections" :key="sec.group" role="presentation">
              <div
                :id="`${listId}-${sec.group.replace(/\s/g, '')}`"
                role="presentation"
                class="px-4 pt-2 pb-1 text-[11px] font-mono uppercase tracking-mono text-mute-2"
              >
                {{ sec.group }}
              </div>
              <ul role="group" :aria-labelledby="`${listId}-${sec.group.replace(/\s/g, '')}`">
                <li
                  v-for="{ cmd, index } in sec.items"
                  :id="optId(index)"
                  :key="cmd.id"
                  role="option"
                  :aria-selected="index === activeIndex"
                  class="mx-2 px-3 py-2.5 rounded-xl flex items-center gap-3 cursor-pointer select-none"
                  :class="index === activeIndex ? 'bg-accent-soft text-ink' : 'text-ink-2'"
                  @mousemove="activeIndex = index"
                  @click="runAt(index)"
                >
                  <span class="w-5 h-5 flex items-center justify-center shrink-0" aria-hidden="true">
                    <span v-if="cmd.sport" class="w-2.5 h-2.5 rounded-full" :style="{ background: sportColor(cmd.sport) }" />
                    <component :is="cmd.icon" v-else-if="cmd.icon" class="w-4 h-4 text-mute" />
                    <svg v-else viewBox="0 0 24 24" class="w-4 h-4 text-mute" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                      <path d="m9 6 6 6-6 6" />
                    </svg>
                  </span>
                  <span class="flex-1 min-w-0 truncate text-[13.5px]" :class="index === activeIndex ? 'font-medium' : ''">{{ cmd.label }}</span>
                  <span v-if="cmd.hint" class="text-[11px] font-mono text-mute shrink-0 tnum">{{ cmd.hint }}</span>
                  <span v-if="index === activeIndex" class="hidden md:inline text-[11px] font-mono text-mute shrink-0" aria-hidden="true">↵</span>
                </li>
              </ul>
            </li>
            <li v-if="results.length === 0" role="presentation" class="px-4 py-8 text-center text-[13px] text-mute">
              {{ loading ? 'Loading…' : 'No matches.' }}
            </li>
          </ul>

          <!-- Footer -->
          <div class="flex items-center justify-between gap-3 px-4 py-2.5 border-t border-line text-[11px] font-mono uppercase tracking-mono text-mute">
            <span
              role="status"
              aria-live="polite"
              class="normal-case tracking-normal text-[11.5px]"
              :class="{ 'text-positive': status?.tone === 'positive', 'text-danger': status?.tone === 'danger', hidden: !status }"
            >{{ status?.text }}</span>
            <span v-if="!status" class="hidden md:flex items-center gap-3">
              <span>↑↓ navigate</span><span>↵ open</span><span>esc close</span>
            </span>
            <span v-if="loading" class="ml-auto">Loading…</span>
            <span v-else class="ml-auto hidden md:inline">{{ isMac ? '⌘' : 'Ctrl' }} K</span>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

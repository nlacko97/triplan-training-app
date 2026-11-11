<script setup lang="ts">
/**
 * A metric label with a one-tap explainer: <MetricTerm k="tsb">TSB</MetricTerm>.
 *
 * Hover (mouse) or tap/click/Enter opens a small popover with the glossary's
 * one-line definition, the linked article's TL;DR and "Read more →". It is a
 * non-modal dialog teleported to <body> (so the bottom nav and card overflow
 * never clip it), positioned under the term and kept inside the viewport.
 * Esc closes and returns focus; clicking outside or tabbing away closes.
 * Definitions: shared/learn/glossary.ts. Unknown keys render the plain text.
 */
import { glossaryEntry } from '~~/shared/learn/glossary'

defineOptions({ inheritAttrs: false })
const props = defineProps<{ k: string }>()
const entry = computed(() => glossaryEntry(props.k))

const uid = useId()
const popId = `term-${uid}`
const titleId = `term-title-${uid}`
const open = ref(false)
const trigger = ref<HTMLButtonElement | null>(null)
const pop = ref<HTMLElement | null>(null)
const pos = ref<{ top: number; left: number; width: number } | null>(null)
const tldr = ref<string | null>(null)
let hoverTimer: ReturnType<typeof setTimeout> | null = null
let byHover = false

const href = computed(() => (entry.value?.article ? `/learn/${entry.value.article}` : null))

async function loadTldr() {
  const slug = entry.value?.article
  if (!slug || tldr.value) return
  const idx = await ensureLearnIndex()
  tldr.value = idx?.articles.find((a) => a.slug === slug)?.tldr ?? null
  await nextTick()
  place()
}

function place() {
  const el = trigger.value
  if (!el) return
  const r = el.getBoundingClientRect()
  const vw = window.innerWidth
  const vh = window.innerHeight
  const width = Math.min(320, vw - 24)
  const left = Math.max(12, Math.min(r.left + r.width / 2 - width / 2, vw - width - 12))
  const h = pop.value?.offsetHeight ?? 160
  const below = r.bottom + 8
  const top = below + h > vh - 12 && r.top - h - 8 > 12 ? r.top - h - 8 : below
  pos.value = { top, left, width }
}

async function show(focus: boolean) {
  if (!entry.value) return
  open.value = true
  learnTrack('term_open', props.k)
  place()
  await nextTick()
  place()
  void loadTldr()
  if (focus) pop.value?.focus({ preventScroll: true })
}

function hide(returnFocus = false) {
  open.value = false
  byHover = false
  if (returnFocus) trigger.value?.focus()
}

function onClick() {
  if (open.value && !byHover) hide()
  else {
    byHover = false
    void show(true)
  }
}

function clearHover() {
  if (hoverTimer) clearTimeout(hoverTimer)
  hoverTimer = null
}
function onEnter(e: PointerEvent) {
  if (e.pointerType !== 'mouse') return
  clearHover()
  if (open.value) return
  hoverTimer = setTimeout(() => {
    byHover = true
    void show(false)
  }, 220)
}
function onLeave(e: PointerEvent) {
  if (e.pointerType !== 'mouse') return
  clearHover()
  if (!byHover) return
  hoverTimer = setTimeout(() => hide(), 200)
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && open.value) {
    e.stopPropagation()
    hide(true)
  }
}
function onDocPointer(e: PointerEvent) {
  const t = e.target as Node
  if (!trigger.value?.contains(t) && !pop.value?.contains(t)) hide()
}
function onFocusOut(e: FocusEvent) {
  const next = e.relatedTarget as Node | null
  if (next && (trigger.value?.contains(next) || pop.value?.contains(next))) return
  if (!byHover) hide()
}

watch(open, (v) => {
  if (!import.meta.client) return
  const opts = { passive: true, capture: true } as const
  if (v) {
    document.addEventListener('pointerdown', onDocPointer, true)
    window.addEventListener('scroll', place, opts)
    window.addEventListener('resize', place, opts)
  } else {
    document.removeEventListener('pointerdown', onDocPointer, true)
    window.removeEventListener('scroll', place, opts)
    window.removeEventListener('resize', place, opts)
  }
})
onBeforeUnmount(() => {
  clearHover()
  open.value = false
})
</script>

<template>
  <span v-if="!entry" v-bind="$attrs"><slot /></span>
  <button
    v-else
    ref="trigger"
    v-bind="$attrs"
    type="button"
    class="metric-term"
    :aria-expanded="open"
    :aria-controls="open ? popId : undefined"
    aria-haspopup="dialog"
    :aria-label="`${entry.term}: what is this?`"
    @click="onClick"
    @pointerenter="onEnter"
    @pointerleave="onLeave"
    @keydown="onKey"
    @focusout="onFocusOut"
  >
    <slot>{{ entry.term }}</slot>
  </button>
  <Teleport v-if="entry" to="body">
    <div
      v-if="open"
      :id="popId"
      ref="pop"
      role="dialog"
      :aria-labelledby="titleId"
      tabindex="-1"
      class="metric-pop fixed z-[80] rounded-card-tight border border-line bg-surface p-4 text-left shadow-lift focus:outline-none"
      :style="pos ? { top: `${pos.top}px`, left: `${pos.left}px`, width: `${pos.width}px` } : { visibility: 'hidden' }"
      @keydown="onKey"
      @focusout="onFocusOut"
      @pointerenter="onEnter"
      @pointerleave="onLeave"
    >
      <p :id="titleId" class="font-display text-[15px] font-bold leading-tight tracking-tight text-ink">{{ entry.term }}</p>
      <p class="mt-1.5 text-[13px] leading-snug text-ink-2">{{ entry.short }}</p>
      <p v-if="tldr" class="mt-2.5 border-l-2 border-accent pl-2.5 text-[12.5px] leading-snug text-mute">{{ tldr }}</p>
      <NuxtLink
        v-if="href"
        :to="href"
        class="mt-3 inline-flex items-center gap-1 text-[11px] font-mono font-semibold uppercase tracking-mono text-accent hover:underline focus-coral rounded"
        @click="hide()"
      >
        Read more <span aria-hidden="true">→</span>
      </NuxtLink>
      <p v-else class="mt-3 text-[11px] font-mono uppercase tracking-mono text-mute-2">Article coming soon</p>
    </div>
  </Teleport>
</template>

<style scoped>
.metric-term {
  font: inherit;
  letter-spacing: inherit;
  text-transform: inherit;
  color: inherit;
  background: none;
  border: 0;
  padding: 0;
  margin: 0;
  cursor: help;
  text-align: inherit;
  text-decoration-line: underline;
  text-decoration-style: dotted;
  text-decoration-color: var(--mute-2);
  text-decoration-thickness: 1px;
  text-underline-offset: 3px;
  border-radius: 3px;
}
.metric-term:hover,
.metric-term[aria-expanded='true'] {
  text-decoration-color: var(--accent);
}
</style>

<script setup lang="ts">
import type { Diagnostic, ParsedLine, TokenKind } from '~~/shared/workout/types'
import type { CompletionResult } from '~~/shared/workout/complete'

/**
 * Plain-text workout editor with live syntax highlighting. A transparent
 * <textarea> sits exactly on top of a highlighted copy of the text. Both
 * share font, padding and wrapping, and the highlight layer sizes the box.
 * Tokens come from the parser, so the colours show what intervals.icu will
 * read. Wavy underlines mark text it will ignore.
 *
 * Autocomplete: `completer` maps (line, caret column) to suggestions. The menu
 * opens under the caret. Tab accepts; ↑/↓ choose, then Enter accepts too
 * (a plain Enter while typing stays a new line). Esc closes.
 */
const props = defineProps<{
  modelValue: string
  lines: ParsedLine[]
  diagnostics: Diagnostic[]
  /** 0-based line to highlight (e.g. the step selected in the chart). */
  activeLine?: number | null
  placeholder?: string
  completer?: (line: string, caret: number) => CompletionResult | null
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
  /** 0-based line the caret is on. */
  cursor: [line: number]
}>()

const ta = ref<HTMLTextAreaElement | null>(null)
const box = ref<HTMLElement | null>(null)
const lineEls = ref<HTMLElement[]>([])

/* ── autocomplete ── */
/** `navigated`: the user picked with ↑/↓, so Enter accepts. Otherwise only Tab does. */
type Menu = CompletionResult & { lineStart: number; caret: number; index: number; top: number; left: number; navigated: boolean }
const menu = ref<Menu | null>(null)
let charW = 7.8

onMounted(() => {
  const c = document.createElement('canvas').getContext('2d')
  if (c) {
    c.font = "13px 'JetBrains Mono', ui-monospace, monospace"
    charW = c.measureText('0000000000').width / 10 || charW
  }
})

function refreshMenu() {
  const el = ta.value
  if (!el || !props.completer || el.selectionStart !== el.selectionEnd) {
    menu.value = null
    return
  }
  const v = el.value
  const caret = el.selectionStart
  const lineStart = v.lastIndexOf('\n', caret - 1) + 1
  const lineEndIdx = v.indexOf('\n', caret)
  const line = v.slice(lineStart, lineEndIdx === -1 ? v.length : lineEndIdx)
  const res = props.completer(line, caret - lineStart)
  if (!res || !res.items.length) {
    menu.value = null
    return
  }
  const lineNo = v.slice(0, caret).split('\n').length - 1
  const lineEl = lineEls.value[lineNo]
  const width = box.value?.clientWidth ?? 600
  const left = Math.min(Math.max(44 + res.from * charW, 44), Math.max(44, width - 300))
  const top = lineEl ? lineEl.offsetTop + lineEl.offsetHeight + 12 : 0
  const keepIndex = menu.value && menu.value.lineStart === lineStart && menu.value.from === res.from ? Math.min(menu.value.index, res.items.length - 1) : 0
  const navigated = !!menu.value && menu.value.lineStart === lineStart && menu.value.from === res.from && menu.value.navigated
  menu.value = { ...res, lineStart, caret, index: keepIndex, top, left, navigated }
}

function accept(i?: number) {
  const m = menu.value
  const el = ta.value
  if (!m || !el) return
  const item = m.items[i ?? m.index]
  if (!item) return
  const v = props.modelValue
  const from = m.lineStart + m.from
  const after = v.slice(m.caret)
  // A space after the insert, unless one is already there.
  const pad = after.startsWith(' ') ? '' : ' '
  const next = v.slice(0, from) + item.insert + pad + after
  emit('update:modelValue', next)
  menu.value = null
  nextTick(() => {
    const caret = from + item.insert.length + pad.length
    el.focus()
    el.setSelectionRange(caret, caret)
    onCursor()
  })
}

function onKeydown(e: KeyboardEvent) {
  const m = menu.value
  if (!m) return
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    const n = m.items.length
    m.index = (m.index + (e.key === 'ArrowDown' ? 1 : n - 1)) % n
    m.navigated = true
  } else if (e.key === 'Enter' && !m.navigated) {
    // Typing on: Enter is a new line, not a pick.
    menu.value = null
  } else if (e.key === 'Enter' || e.key === 'Tab') {
    const el = ta.value
    const word = el ? el.value.slice(m.lineStart + m.from, el.selectionStart) : ''
    // Already typed exactly that: let Enter/Tab do their normal job.
    if (m.items[m.index]?.insert === word) {
      menu.value = null
      return
    }
    e.preventDefault()
    accept()
  } else if (e.key === 'Escape') {
    e.preventDefault()
    menu.value = null
  }
}

const NAV_KEYS = new Set(['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape', 'Shift', 'Meta', 'Control', 'Alt'])
function onKeyup(e: KeyboardEvent) {
  onCursor()
  if (NAV_KEYS.has(e.key)) return
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End') {
    menu.value = null
    return
  }
}

const TOKEN_CLASS: Record<TokenKind, string> = {
  bullet: 'text-mute-2',
  cue: 'text-ink-2 italic',
  duration: 'text-ink font-semibold',
  distance: 'text-ink font-semibold',
  power: 'text-sport-bike font-semibold',
  hr: 'text-danger font-semibold',
  pace: 'text-sport-swim font-semibold',
  cadence: 'text-mute font-semibold',
  keyword: 'text-warn font-semibold',
  repeat: 'text-positive font-bold',
  phase: 'text-positive font-semibold',
  prompt: 'text-mute',
  invalid: 'wavy text-ink-2',
}

type Seg = { text: string; cls: string; underline?: 'warn' | 'danger' }

const rendered = computed(() => {
  const raw = props.modelValue.replace(/\r\n?/g, '\n').split('\n')
  return raw.map((text, i) => {
    const info = props.lines[i]
    const diags = props.diagnostics.filter((d) => d.line === i && d.severity !== 'info')
    const lineSeverity = diags.some((d) => d.severity === 'error') ? 'danger' : diags.length ? 'warn' : null
    const segs: Seg[] = []
    let pos = 0
    const base = !info || info.kind === 'text' ? 'text-mute' : info.kind === 'dropped' ? 'text-mute line-through decoration-danger/60' : 'text-ink-2'
    const tokens = [...(info?.tokens ?? [])].sort((a, b) => a.start - b.start)
    for (const t of tokens) {
      if (t.start < pos) continue
      if (t.start > pos) segs.push({ text: text.slice(pos, t.start), cls: base })
      segs.push({
        text: text.slice(t.start, t.end),
        cls: TOKEN_CLASS[t.kind],
        underline: t.kind === 'invalid' ? (lineSeverity === 'danger' ? 'danger' : 'warn') : undefined,
      })
      pos = t.end
    }
    if (pos < text.length) segs.push({ text: text.slice(pos), cls: base })
    // Ranged diagnostics without an invalid token (e.g. absorbed seconds): underline that range.
    for (const d of diags) {
      if (d.start == null || d.end == null) continue
      if (tokens.some((t) => t.kind === 'invalid' && t.start === d.start)) continue
      let at = 0
      for (const s of segs) {
        const s0 = at
        at += s.text.length
        if (s0 >= d.start && at <= d.end && !s.underline) s.underline = d.severity === 'error' ? 'danger' : 'warn'
      }
    }
    return { segs, lineSeverity, empty: text.length === 0 }
  })
})

function caretLine(): number {
  const el = ta.value
  if (!el) return 0
  return el.value.slice(0, el.selectionStart).split('\n').length - 1
}
function onCursor() {
  emit('cursor', caretLine())
}

/** Insert text at the caret on its own line(s) (used by the syntax help). */
function insert(snippet: string) {
  const el = ta.value
  const v = props.modelValue
  const at = el ? el.selectionStart : v.length
  const lineStart = v.lastIndexOf('\n', at - 1) + 1
  const lineEnd = v.indexOf('\n', at) === -1 ? v.length : v.indexOf('\n', at)
  const currentEmpty = v.slice(lineStart, lineEnd).trim() === ''
  const before = currentEmpty ? v.slice(0, lineStart) : v.slice(0, lineEnd) + '\n'
  const after = currentEmpty ? v.slice(lineEnd) : v.slice(lineEnd)
  const next = before + snippet + after
  emit('update:modelValue', next)
  nextTick(() => {
    if (!el) return
    const caret = before.length + snippet.length
    el.focus()
    el.setSelectionRange(caret, caret)
    onCursor()
  })
}

/** Put the caret at the end of a line (diagnostics list, chart clicks). */
function focusLine(line: number) {
  const el = ta.value
  if (!el) return
  const parts = props.modelValue.split('\n')
  const offset = parts.slice(0, line).reduce((a, l) => a + l.length + 1, 0) + (parts[line]?.length ?? 0)
  el.focus()
  el.setSelectionRange(offset, offset)
  emit('cursor', line)
}

defineExpose({ insert, focusLine })
</script>

<template>
  <div ref="box" class="editor relative rounded-card-tight border border-line bg-bg focus-within:border-ink/40 transition">
    <div class="grid">
      <!-- Highlight layer (sizes the box) -->
      <div class="layer pointer-events-none" aria-hidden="true">
        <div
          v-for="(l, i) in modelValue ? rendered : []"
          :key="i"
          ref="lineEls"
          class="line relative"
          :class="{ 'bg-ink/[0.04]': activeLine === i }"
        >
          <span class="gutter absolute top-0 w-8 text-right text-mute-2 select-none">
            {{ i + 1 }}
          </span>
          <span
            v-if="l.lineSeverity"
            class="absolute -left-[42px] top-[8px] w-[6px] h-[6px] rounded-full"
            :class="l.lineSeverity === 'danger' ? 'bg-danger' : 'bg-warn'"
          />
          <template v-if="!l.empty">
            <span
              v-for="(s, j) in l.segs"
              :key="j"
              :class="[s.cls, s.underline === 'danger' ? 'squiggle-danger' : s.underline === 'warn' ? 'squiggle-warn' : '']"
            >{{ s.text }}</span>
          </template>
          <template v-else>&#8203;</template>
        </div>
        <div v-if="!modelValue" class="text-mute-2/80">{{ placeholder }}</div>
      </div>
      <textarea
        ref="ta"
        :value="modelValue"
        class="layer input resize-none bg-transparent text-transparent caret-ink outline-none"
        spellcheck="false"
        autocapitalize="off"
        autocomplete="off"
        autocorrect="off"
        aria-label="Workout text, in intervals.icu syntax"
        :aria-autocomplete="completer ? 'list' : undefined"
        :aria-expanded="!!menu"
        @input="emit('update:modelValue', ($event.target as HTMLTextAreaElement).value); onCursor(); nextTick(refreshMenu)"
        @click="onCursor(); menu = null"
        @keydown="onKeydown"
        @keyup="onKeyup"
        @blur="menu = null"
      />
    </div>
    <ul
      v-if="menu"
      role="listbox"
      class="absolute z-20 w-[300px] max-w-[calc(100%-16px)] bg-card border border-line rounded-card-tight shadow-lg py-1 overflow-hidden"
      :style="{ top: `${menu.top}px`, left: `${menu.left}px` }"
    >
      <li
        v-for="(it, i) in menu.items"
        :key="it.insert"
        role="option"
        :aria-selected="i === menu.index"
        class="px-3 py-1.5 cursor-pointer"
        :class="i === menu.index ? 'bg-bg' : ''"
        @mousedown.prevent="accept(i)"
        @mouseenter="menu.index = i"
      >
        <div class="font-mono text-[12.5px] text-ink">{{ it.label }}</div>
        <div v-if="it.detail" class="text-[11px] text-mute leading-snug truncate">{{ it.detail }}</div>
      </li>
      <li class="px-3 pt-1 text-[10px] font-mono uppercase tracking-mono text-mute-2">Tab accept · ↑↓ choose · Esc close</li>
    </ul>
  </div>
</template>

<style scoped>
.grid {
  display: grid;
}
.layer {
  grid-area: 1 / 1;
  margin: 0;
  padding: 12px 14px 12px 44px;
  font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, monospace;
  font-size: 13px;
  line-height: 1.65;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  word-break: normal;
  tab-size: 4;
  min-height: 170px;
}
@media (min-width: 1024px) {
  .layer {
    min-height: 300px;
  }
}
.input {
  overflow: hidden;
  border: 0;
}
.input::selection {
  background: rgb(var(--c-accent) / 0.25);
  color: transparent;
}
.gutter {
  font-size: 11px;
  line-height: 21.45px; /* 13px × 1.65, the text line height */
  left: -40px;
  opacity: 0.8;
}
.line {
  min-height: 1.65em;
}
.squiggle-warn {
  text-decoration: underline wavy rgb(var(--c-warn));
  text-underline-offset: 3px;
  text-decoration-thickness: 1px;
}
.squiggle-danger {
  text-decoration: underline wavy rgb(var(--c-danger));
  text-underline-offset: 3px;
  text-decoration-thickness: 1px;
}
</style>

<script setup lang="ts">
/**
 * Admin-only: how a coach reply was made. One line of numbers (model, cost,
 * speed, cache hit, tokens) that opens into the tool calls with their timings.
 */
import { COACH_TOOL_LABELS } from '~~/shared/schemas/coach'

type ToolCall = { name: string; ok: boolean; ms: number; args?: unknown; outputChars?: number; error?: string }
type Meta = {
  model?: string
  latencyMs?: number
  ttftMs?: number | null
  costUsd?: number | null
  rounds?: number
  fallbackModel?: boolean
  incomplete?: boolean
  usage?: { promptTokens?: number | null; completionTokens?: number | null; cachedTokens?: number | null; reasoningTokens?: number | null } | null
  toolCalls?: ToolCall[]
  verification?: { flagged?: string[]; retried?: boolean; remaining?: string[] }
}

const props = defineProps<{ meta: Record<string, unknown> | null }>()
const m = computed(() => (props.meta ?? {}) as Meta)
const open = ref(false)

const sec = (ms?: number | null) => (ms == null ? null : `${(ms / 1000).toFixed(1)}s`)
const k = (n?: number | null) => (n == null ? null : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n))
const cachePct = computed(() => {
  const u = m.value.usage
  return u?.promptTokens && u.cachedTokens != null ? Math.round((u.cachedTokens / u.promptTokens) * 100) : null
})
const cost = computed(() => {
  const c = m.value.costUsd
  if (c == null) return null
  return c < 0.01 ? `$${c.toFixed(4)}` : `$${c.toFixed(3)}`
})
const toolMs = computed(() => (m.value.toolCalls ?? []).reduce((a, t) => a + t.ms, 0))
const calls = computed(() => m.value.toolCalls ?? [])

const chips = computed(() =>
  [
    cost.value && { k: 'cost', v: cost.value },
    sec(m.value.latencyMs) && { k: 'total', v: sec(m.value.latencyMs)! },
    sec(m.value.ttftMs) && { k: 'first token', v: sec(m.value.ttftMs)! },
    cachePct.value != null && { k: 'cache', v: `${cachePct.value}%` },
    m.value.usage && { k: 'tokens', v: `${k(m.value.usage.promptTokens) ?? '?'} in · ${k(m.value.usage.completionTokens) ?? '?'} out` },
    m.value.usage?.reasoningTokens ? { k: 'reasoning', v: k(m.value.usage.reasoningTokens)! } : null,
    m.value.rounds != null && { k: 'rounds', v: String(m.value.rounds) },
    calls.value.length ? { k: 'tools', v: `${calls.value.length}` } : null,
  ].filter(Boolean) as Array<{ k: string; v: string }>,
)

function argSummary(args: unknown): string {
  if (!args || typeof args !== 'object') return ''
  const s = JSON.stringify(args)
  return s.length > 140 ? `${s.slice(0, 139)}…` : s
}
</script>

<template>
  <div v-if="meta && (m.model || calls.length)" class="px-1 text-[10.5px] font-mono text-mute-2">
    <button
      type="button"
      class="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-left hover:text-ink transition rounded focus-coral"
      :aria-expanded="open"
      @click="open = !open"
    >
      <span class="text-accent">{{ open ? '▾' : '▸' }} debug</span>
      <span v-for="c in chips" :key="c.k"><span class="opacity-70">{{ c.k }}</span> <span class="text-ink-2 tnum">{{ c.v }}</span></span>
    </button>
    <div v-if="open" class="mt-2 rounded-card-tight border border-line bg-bg p-3 space-y-2.5">
      <div class="text-ink-2">
        {{ m.model }}<template v-if="m.fallbackModel"> (budget mode)</template>
        <template v-if="m.usage?.cachedTokens != null"> · {{ k(m.usage.cachedTokens) }} of {{ k(m.usage.promptTokens) }} input tokens cached</template>
        <template v-if="toolMs"> · {{ sec(toolMs) }} summed in tools</template>
        <template v-if="m.incomplete"> · <span class="text-warn">incomplete</span></template>
      </div>
      <ol v-if="calls.length" class="space-y-1.5">
        <li v-for="(t, i) in calls" :key="i" class="leading-snug">
          <div class="flex items-baseline gap-2">
            <span :class="t.ok ? 'text-positive' : 'text-warn'">{{ t.ok ? '✓' : '✗' }}</span>
            <span class="text-ink">{{ t.name }}</span>
            <span class="text-mute tnum">{{ sec(t.ms) }}</span>
            <span v-if="t.outputChars" class="text-mute tnum">{{ k(Math.round(t.outputChars / 4)) }} tok out</span>
            <span class="text-mute-2 hidden sm:inline">{{ COACH_TOOL_LABELS[t.name] }}</span>
          </div>
          <div v-if="argSummary(t.args) !== '{}'" class="pl-5 text-mute break-all">{{ argSummary(t.args) }}</div>
          <div v-if="t.error" class="pl-5 text-warn break-words">{{ t.error }}</div>
        </li>
      </ol>
      <div v-if="m.verification?.retried" class="text-warn">
        number check rewrote the draft: {{ (m.verification.flagged ?? []).join(', ') }}
        <template v-if="m.verification.remaining?.length"> · still unsupported: {{ m.verification.remaining.join(', ') }}</template>
      </div>
    </div>
  </div>
</template>

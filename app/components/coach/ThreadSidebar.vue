<script setup lang="ts">
import type { CoachThreadSummary } from '~~/shared/schemas/coach'
import { stripMarkdown } from '~/utils/markdown'

/**
 * Thread list. Desktop = always-visible left rail. Mobile = drawer that
 * slides in from the left when the parent opens it.
 */
const props = defineProps<{
  threads: CoachThreadSummary[]
  activeId: string | null
  open?: boolean
}>()

defineEmits<{
  select: [id: string]
  create: []
  close: []
  delete: [id: string]
}>()

function relativeTime(iso: string): string {
  const t = new Date(iso).getTime()
  const now = Date.now()
  const diffMs = now - t
  const min = Math.floor(diffMs / 60_000)
  if (min < 1) return 'now'
  if (min < 60) return `${min}m`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr}h`
  const d = Math.floor(hr / 24)
  if (d < 7) return `${d}d`
  return new Date(iso).toLocaleDateString('en-US', { day: '2-digit', month: 'short' })
}
</script>

<template>
  <!-- Backdrop (mobile) -->
  <div
    v-if="open"
    class="fixed inset-0 bg-black/40 z-30 md:hidden"
    @click="$emit('close')"
  />

  <aside
    class="bg-card border-r border-line w-[280px] flex-col flex-shrink-0 transition-transform duration-200"
    :class="[
      'fixed top-0 bottom-0 left-0 z-40 flex md:translate-x-0 md:sticky md:top-0 md:h-dvh md:flex md:z-auto',
      open ? 'translate-x-0' : '-translate-x-full',
    ]"
  >
    <div class="px-4 pt-5 pb-4 border-b border-line flex items-center justify-between gap-2">
      <div>
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-0.5">Coach</div>
        <div class="font-display font-extrabold text-[18px] leading-none">Threads</div>
      </div>
      <button
        type="button"
        class="md:hidden text-mute hover:text-ink"
        aria-label="Close thread list"
        @click="$emit('close')"
      >
        <svg viewBox="0 0 24 24" class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
          <path d="M6 6l12 12M6 18L18 6" />
        </svg>
      </button>
    </div>

    <button
      type="button"
      class="mx-3 mt-3 py-2.5 rounded-card-tight bg-ink text-bg text-[12.5px] font-medium hover:bg-ink-2 transition flex items-center justify-center gap-2"
      @click="$emit('create')"
    >
      <span class="font-mono text-[13px]">+</span>
      New thread
    </button>

    <div class="flex-1 overflow-y-auto px-3 py-3 space-y-1">
      <p v-if="!props.threads.length" class="text-[12px] text-mute-2 px-1 mt-2 leading-relaxed">
        No threads yet. Start one to begin coaching.
      </p>

      <div
        v-for="t in props.threads"
        :key="t.id"
        role="button"
        tabindex="0"
        class="w-full text-left rounded-card-tight px-3 py-2.5 transition group cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        :class="
          activeId === t.id
            ? 'bg-bg border border-accent/40'
            : 'bg-transparent border border-transparent hover:bg-bg hover:border-line'
        "
        @click="$emit('select', t.id)"
        @keydown.enter.self.prevent="$emit('select', t.id)"
        @keydown.space.self.prevent="$emit('select', t.id)"
      >
        <div class="flex items-baseline gap-2">
          <div class="font-display font-bold text-[13.5px] truncate flex-1 leading-tight">
            {{ t.title }}
          </div>
          <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2 shrink-0">
            {{ relativeTime(t.updatedAt) }}
          </span>
        </div>
        <p v-if="t.lastMessagePreview" class="text-[11.5px] text-mute leading-snug line-clamp-2 mt-1">
          {{ stripMarkdown(t.lastMessagePreview) }}
        </p>
        <div class="flex items-center gap-2 mt-1.5 min-h-[22px]">
          <span
            v-if="t.pendingActionCount > 0"
            class="text-[11px] font-mono uppercase tracking-mono bg-accent-soft text-accent rounded-full px-2 py-0.5"
          >
            {{ t.pendingActionCount }} pending
          </span>
          <span
            v-if="t.appliedActionCount > 0"
            class="text-[11px] font-mono uppercase tracking-mono bg-positive/10 text-positive rounded-full px-2 py-0.5"
          >
            {{ t.appliedActionCount }} applied
          </span>
          <button
            type="button"
            class="ml-auto -mr-1 p-1 rounded text-mute-2 hover:text-danger transition opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
            aria-label="Delete thread"
            @click.stop="$emit('delete', t.id)"
          >
            <svg viewBox="0 0 24 24" class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
              <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  </aside>
</template>

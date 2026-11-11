<script setup lang="ts">
/**
 * Banner on articles whose front-matter says `reviewer: pending expert review`
 * (shared/learn/schema.ts PENDING_REVIEW). Names the kind of expert it waits
 * for (`reviewBy`) and what they need to check (`reviewWhy`), so readers know
 * which parts to hold lightly. Goes away once a reviewer's name replaces the
 * placeholder.
 */
import { REVIEWER_ROLES, type ReviewerRole } from '~~/shared/learn/schema'

const props = defineProps<{ by?: ReviewerRole[]; why?: string | null }>()

const who = computed(() => {
  const names = (props.by ?? []).map((r) => REVIEWER_ROLES[r]).filter(Boolean)
  if (!names.length) return 'a qualified expert'
  if (names.length === 1) return names[0]!
  return `${names.slice(0, -1).join(', ')} or ${names.at(-1)}`
})
</script>

<template>
  <aside class="flex gap-3 rounded-card-tight border border-dashed border-warn/60 bg-warn-soft px-4 py-3" aria-label="Awaiting expert review">
    <svg viewBox="0 0 24 24" class="mt-0.5 h-4 w-4 shrink-0 text-warn" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />
    </svg>
    <div class="min-w-0 text-[13px] leading-snug text-ink">
      <p class="text-[11px] font-mono uppercase tracking-mono text-warn">Awaiting review by {{ who }}</p>
      <p v-if="why" class="mt-1"><span class="font-semibold">Why:</span> {{ why }}</p>
      <p class="mt-1 text-mute">
        Every claim here is sourced and checked against the research, but no professional has signed it off yet.
        Read it as general information, not personal advice.
      </p>
    </div>
  </aside>
</template>

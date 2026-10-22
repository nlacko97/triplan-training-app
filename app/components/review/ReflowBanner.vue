<script setup lang="ts">
/**
 * Mid-week reflow proposal: missed key sessions and where they could go.
 * Preview shows the diff; Apply goes through the coach path (revertible).
 */
import type { ReflowProposal } from '~~/server/services/review/types'

const props = defineProps<{
  proposal: ReflowProposal
  busy?: boolean
  blocked?: Array<{ title: string; reasons: string[] }>
}>()
defineEmits<{ apply: []; dismiss: [] }>()

const open = ref(false)
const dayLabel = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })

const minutes = computed(() => `${props.proposal.remainingPlannedMin} → ${props.proposal.remainingAfterMin} min left (cap ${props.proposal.capMin})`)
</script>

<template>
  <div class="bg-card border border-warn/30 rounded-card-tight p-4 mb-4" role="region" aria-label="Reflow proposal">
    <div class="flex items-start justify-between gap-3 flex-wrap">
      <div class="min-w-0">
        <UiMonoLabel class="mb-1">Reflow suggested</UiMonoLabel>
        <p class="text-[13px] leading-snug">
          You missed {{ proposal.items.length }} key session{{ proposal.items.length > 1 ? 's' : '' }} this week.
          <span class="text-mute">{{ proposal.summary }}.</span>
        </p>
      </div>
      <div class="flex items-center gap-2 shrink-0">
        <button
          type="button"
          class="text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink px-2 py-1"
          @click="open = !open"
        >
          {{ open ? 'Hide diff' : 'Preview diff' }}
        </button>
        <button
          type="button"
          class="text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink px-2 py-1 disabled:opacity-50"
          :disabled="busy"
          @click="$emit('dismiss')"
        >
          Dismiss
        </button>
        <button
          type="button"
          class="text-[11px] font-mono uppercase tracking-mono bg-accent text-white rounded-full px-3 py-1.5 disabled:opacity-50"
          :disabled="busy"
          @click="$emit('apply')"
        >
          {{ busy ? 'Applying…' : 'Apply' }}
        </button>
      </div>
    </div>

    <ul v-if="open" class="mt-3 space-y-2 border-t border-line pt-3">
      <li v-for="i in proposal.items" :key="i.sessionId" class="text-[12.5px] leading-snug">
        <template v-if="i.kind === 'move'">
          <span class="font-semibold">{{ i.title }}</span>
          <span class="text-mute"> · </span>
          <span class="line-through text-mute">{{ dayLabel(i.fromDate) }}</span>
          <span class="text-mute"> → </span>
          <span class="text-positive font-semibold">{{ dayLabel(i.toDate) }}</span>
          <div v-if="i.replaces" class="text-mute text-[12px]">Replaces easy “{{ i.replaces.title }}”{{ i.replaces.durationMin ? ` (${i.replaces.durationMin} min)` : '' }}</div>
        </template>
        <template v-else>
          <span class="font-semibold">{{ i.title }}</span>
          <span class="text-mute"> · </span>
          <span class="text-warn font-semibold">dropped</span>
        </template>
        <div class="text-mute text-[12px]">{{ i.reason }}</div>
      </li>
      <li class="text-[11px] font-mono text-mute-2 tabular-nums">{{ minutes }}</li>
      <li v-for="b in blocked ?? []" :key="b.title" class="text-[11.5px] text-mute">
        Not proposed: {{ b.title }} ({{ b.reasons.join(' ') }})
      </li>
    </ul>
  </div>
</template>

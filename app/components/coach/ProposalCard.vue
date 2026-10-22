<script setup lang="ts">
import type { ProposalActionDto } from '~~/shared/schemas/coach'
import { NOTE_KIND_LABELS, type NoteKind } from '~~/shared/schemas/notes'
import { sportColor, sportLabel } from '~/utils/sport'

/**
 * A tool-coach proposal the athlete confirms: a notebook note, a threshold
 * change or an agreed week (saved to the notebook). Same lifecycle as plan
 * edit cards: Apply / Dismiss, then Undo. Nothing is saved before Apply.
 */
const props = defineProps<{ action: ProposalActionDto; busy?: boolean }>()
defineEmits<{
  apply: [actionId: number]
  revert: [actionId: number]
  dismiss: [actionId: number]
}>()

const p = computed(() => props.action.payload)
const preview = computed(() => props.action.preview)
const warnings = computed(() => [...(props.action.policy?.violations ?? []), ...(props.action.policy?.warnings ?? [])])

const kindLabel = computed(() => {
  const v = p.value
  if (v.type === 'note') return `Notebook · ${NOTE_KIND_LABELS[v.kind as NoteKind] ?? v.kind}`
  if (v.type === 'threshold') return 'Threshold change'
  return 'Week plan · saved to notebook'
})

const title = computed(() => {
  const v = p.value
  if (v.type === 'note') return v.title
  return preview.value?.summary ?? (v.type === 'week' ? `Week of ${v.weekOf}` : 'Threshold change')
})

const applyLabel = computed(() => (p.value.type === 'threshold' ? 'Apply' : 'Save'))
const isPending = computed(() => props.action.status === 'pending')
const isApplied = computed(() => props.action.status === 'applied')
const isReverted = computed(() => props.action.status === 'reverted')
const isDismissed = computed(() => props.action.status === 'rejected')
const isFailed = computed(() => props.action.status === 'failed')

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const dow = (iso: string) => DOW[new Date(`${iso}T00:00:00Z`).getUTCDay()]

const noteExpanded = ref(false)
const noteLong = computed(() => p.value.type === 'note' && p.value.body.length > 360)
</script>

<template>
  <div
    class="relative bg-card border border-line rounded-card-tight overflow-hidden"
    :class="{ 'opacity-70': isReverted || isDismissed }"
  >
    <div
      class="absolute left-0 top-0 bottom-0 w-[3px]"
      :class="isApplied ? 'bg-positive' : warnings.length ? 'bg-warn' : 'bg-accent'"
    />
    <div class="p-4 pl-5 min-w-0">
      <div class="text-[11px] font-mono uppercase tracking-mono text-mute mb-1">{{ kindLabel }}</div>
      <div class="font-display font-extrabold text-[16px] leading-snug tracking-tight mb-2">{{ title }}</div>

      <!-- Note -->
      <template v-if="p.type === 'note'">
        <div v-if="p.body" class="text-[12.5px] text-ink-2 leading-relaxed">
          <UiMarkdown :source="noteLong && !noteExpanded ? `${p.body.slice(0, 340)}…` : p.body" />
          <button
            v-if="noteLong"
            type="button"
            class="mt-1 text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink"
            @click="noteExpanded = !noteExpanded"
          >
            {{ noteExpanded ? 'Less' : 'More' }}
          </button>
        </div>
        <p v-if="p.effectiveDate || p.expiresAt" class="text-[11px] font-mono text-mute-2 mt-2">
          <span v-if="p.effectiveDate">from {{ p.effectiveDate }}</span>
          <span v-if="p.expiresAt"> · until {{ p.expiresAt }}</span>
        </p>
        <p v-if="preview?.replaces" class="text-[11.5px] text-mute mt-2">
          Replaces “{{ preview.replaces.title }}” (it will be archived).
        </p>
      </template>

      <!-- Threshold -->
      <template v-else-if="p.type === 'threshold'">
        <div class="flex items-baseline gap-2 font-mono tabular-nums text-[14px] flex-wrap">
          <span class="text-mute line-through decoration-mute-2">{{ preview?.current ?? 'not set' }}</span>
          <span class="text-mute-2">→</span>
          <span class="text-ink font-semibold">{{ preview?.proposed ?? p.value }}</span>
          <span v-if="preview?.changePct != null" class="text-[11px] text-mute">({{ preview.changePct > 0 ? '+' : '' }}{{ preview.changePct }}%)</span>
        </div>
        <p class="text-[12px] text-mute mt-2 leading-relaxed">{{ p.evidence }}</p>
        <p class="text-[11px] font-mono text-mute-2 mt-1.5">Zones are recalculated when applied.</p>
      </template>

      <!-- Week -->
      <template v-else>
        <div class="overflow-x-auto -mx-1 px-1">
          <table class="w-full text-[12px] min-w-[300px]">
            <tbody>
              <tr v-for="(s, i) in p.sessions" :key="i" class="border-b border-line/60 last:border-0 align-top">
                <td class="py-1.5 pr-2 font-mono text-[11px] text-mute whitespace-nowrap">{{ dow(s.date) }} {{ s.date.slice(8) }}</td>
                <td class="py-1.5 pr-2 whitespace-nowrap">
                  <span class="inline-flex items-center gap-1.5">
                    <span class="w-1.5 h-1.5 rounded-full flex-none" :style="{ background: sportColor(s.type) }" />
                    <span class="text-[11.5px]">{{ sportLabel(s.type) }}</span>
                  </span>
                </td>
                <td class="py-1.5 pr-2 text-ink-2 min-w-0">
                  {{ s.title }}
                  <span v-if="s.intensity === 'hard'" class="ml-1 text-[11px] font-mono uppercase text-accent">hard</span>
                </td>
                <td class="py-1.5 text-right font-mono tabular-nums text-mute whitespace-nowrap">{{ s.durationMin }}′</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="preview?.minutes != null" class="text-[11px] font-mono text-mute-2 mt-2">
          {{ Math.floor(preview.minutes / 60) }}h{{ String(preview.minutes % 60).padStart(2, '0') }}
          <span v-if="preview.estLoad != null"> · est. load {{ preview.estLoad }}</span>
          <span v-if="preview.hardDays != null"> · {{ preview.hardDays }} hard day{{ preview.hardDays === 1 ? '' : 's' }}</span>
        </p>
        <p v-if="p.rationale" class="text-[12px] text-mute mt-2 leading-relaxed">{{ p.rationale }}</p>
      </template>

      <ul
        v-if="warnings.length && isPending"
        class="mt-3 space-y-1.5 bg-warn/5 border border-warn/30 rounded-card-tight px-3.5 py-2.5"
      >
        <li v-for="(w, i) in warnings" :key="i" class="text-[11.5px] text-warn flex gap-2 leading-snug">
          <span class="font-mono">!</span>
          <span>{{ w }}</span>
        </li>
      </ul>

      <div class="flex items-center gap-2 mt-3.5">
        <template v-if="isPending">
          <button
            type="button"
            class="px-4 py-2 rounded-card-tight font-medium text-[12.5px] bg-ink text-bg hover:bg-ink-2 transition disabled:bg-line disabled:text-mute disabled:cursor-not-allowed"
            :disabled="busy"
            @click="$emit('apply', action.id)"
          >
            {{ busy ? 'Saving…' : applyLabel }}
          </button>
          <button
            type="button"
            class="px-3 py-2 text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink transition"
            :disabled="busy"
            @click="$emit('dismiss', action.id)"
          >
            Dismiss
          </button>
        </template>
        <template v-else-if="isApplied">
          <span class="text-[11px] font-mono uppercase tracking-mono text-positive flex items-center gap-1.5">
            <span class="w-1.5 h-1.5 rounded-full bg-positive" />
            {{ p.type === 'threshold' ? 'Applied' : 'Saved to notebook' }}
          </span>
          <button
            type="button"
            class="ml-auto px-3 py-1.5 text-[11px] font-mono uppercase tracking-mono text-mute hover:text-accent transition"
            :disabled="busy"
            @click="$emit('revert', action.id)"
          >
            {{ busy ? 'Undoing…' : 'Undo' }}
          </button>
        </template>
        <span v-else-if="isReverted" class="text-[11px] font-mono uppercase tracking-mono text-mute">Undone</span>
        <span v-else-if="isDismissed" class="text-[11px] font-mono uppercase tracking-mono text-mute">Dismissed</span>
        <span v-else-if="isFailed" class="text-[11px] font-mono uppercase tracking-mono text-warn">Failed</span>
      </div>
    </div>
  </div>
</template>

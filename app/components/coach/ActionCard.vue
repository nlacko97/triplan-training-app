<script setup lang="ts">
import type { CoachActionDto } from '~~/shared/schemas/coach'
import { COACH_ACTION_VERBS } from '~~/shared/schemas/coach'

/**
 * One coach-proposed change. The card states what it is (verb + summary),
 * shows the policy verdict, renders the diff, lists violations/warnings when
 * present, and exposes the Apply / Dismiss / Revert affordances.
 *
 * Visual hierarchy:
 *   - Status tone leaks into a 2px left bar (positive / warn / accent).
 *   - Policy violations live BELOW the diff in a soft warn surface — never
 *     hidden behind a tooltip; we want the user to read why.
 */
const props = defineProps<{
  action: CoachActionDto
  busy?: boolean
}>()
defineEmits<{
  apply: [actionId: number]
  revert: [actionId: number]
  dismiss: [actionId: number]
}>()

const verb = computed(() => COACH_ACTION_VERBS[props.action.actionType])
const summary = computed(() => props.action.preview?.summary ?? `${verb.value} session.`)
const reason = computed(() => {
  const p = props.action.payload as { reason?: string }
  return p?.reason ?? null
})
const isApplied = computed(() => props.action.status === 'applied')
const isReverted = computed(() => props.action.status === 'reverted')
const isFailed = computed(() => props.action.status === 'failed')
const isDismissed = computed(() => props.action.status === 'rejected' && props.action.riskLevel !== 'high')
const isBlocked = computed(() => props.action.status === 'rejected' && props.action.riskLevel === 'high')
const isPending = computed(() => props.action.status === 'pending')
const tone = computed(() => {
  if (isApplied.value) return 'positive'
  if (isFailed.value) return 'warn'
  if (isBlocked.value) return 'accent'
  if (props.action.riskLevel === 'high') return 'accent'
  if (props.action.riskLevel === 'medium') return 'warn'
  return 'positive'
})
</script>

<template>
  <div
    class="relative bg-card border border-line rounded-card-tight overflow-hidden"
    :class="{
      'opacity-70': isReverted || isDismissed,
    }"
  >
    <!-- Tone bar -->
    <div
      class="absolute left-0 top-0 bottom-0 w-[3px]"
      :class="{
        'bg-positive': tone === 'positive',
        'bg-warn': tone === 'warn',
        'bg-accent': tone === 'accent',
      }"
    />

    <div class="p-4 pl-5">
      <div class="flex items-start justify-between gap-3 mb-3">
        <div class="min-w-0">
          <div class="flex items-center gap-2 mb-1">
            <span class="text-[11px] font-mono uppercase tracking-mono text-mute">{{ verb }}</span>
            <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2">·</span>
            <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2">{{ action.actionType.replace('_', ' ') }}</span>
          </div>
          <div class="font-display font-extrabold text-[16px] leading-snug tracking-tight">
            {{ summary }}
          </div>
          <p v-if="reason" class="text-[12px] text-mute mt-1 leading-relaxed">
            {{ reason }}
          </p>
        </div>
        <CoachPolicyBadge :risk="action.riskLevel" :status="action.status" />
      </div>

      <!-- Diff -->
      <CoachSessionDiff
        v-if="action.preview"
        :current="action.preview.current"
        :proposed="action.preview.proposed"
      />

      <!-- Policy violations -->
      <ul
        v-if="action.policy?.violations?.length && (isPending || isBlocked)"
        class="mt-3 space-y-1.5 bg-accent-soft border border-accent/30 rounded-card-tight px-3.5 py-2.5"
      >
        <li
          v-for="(v, i) in action.policy.violations"
          :key="i"
          class="text-[11.5px] text-accent flex gap-2 leading-snug"
        >
          <span class="font-mono">⊘</span>
          <span>{{ v }}</span>
        </li>
      </ul>

      <!-- Policy warnings -->
      <ul
        v-if="action.policy?.warnings?.length && isPending"
        class="mt-3 space-y-1.5 bg-warn/5 border border-warn/30 rounded-card-tight px-3.5 py-2.5"
      >
        <li
          v-for="(w, i) in action.policy.warnings"
          :key="i"
          class="text-[11.5px] text-warn flex gap-2 leading-snug"
        >
          <span class="font-mono">!</span>
          <span>{{ w }}</span>
        </li>
      </ul>

      <!-- Actions -->
      <div class="flex items-center gap-2 mt-3.5">
        <template v-if="isPending">
          <button
            type="button"
            class="px-4 py-2 rounded-card-tight font-medium text-[12.5px] bg-ink text-bg hover:bg-ink-2 transition disabled:bg-line disabled:text-mute disabled:cursor-not-allowed"
            :disabled="busy"
            @click="$emit('apply', action.id)"
          >
            <span v-if="busy" class="inline-flex items-center gap-1.5">
              <span class="w-1.5 h-1.5 rounded-full bg-bg animate-pulse" />
              Applying…
            </span>
            <span v-else>Apply</span>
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
            Applied {{ action.appliedAt ? new Date(action.appliedAt).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }) : '' }}
          </span>
          <button
            type="button"
            class="ml-auto px-3 py-1.5 text-[11px] font-mono uppercase tracking-mono text-mute hover:text-accent transition"
            :disabled="busy"
            @click="$emit('revert', action.id)"
          >
            {{ busy ? 'Reverting…' : 'Undo' }}
          </button>
        </template>
        <template v-else-if="isReverted">
          <span class="text-[11px] font-mono uppercase tracking-mono text-mute flex items-center gap-1.5">
            <span class="w-1.5 h-1.5 rounded-full bg-mute-2" />
            Reverted
          </span>
        </template>
        <template v-else-if="isBlocked">
          <span class="text-[11px] font-mono uppercase tracking-mono text-accent flex items-center gap-1.5">
            <span class="w-1.5 h-1.5 rounded-full bg-accent" />
            Blocked by policy
          </span>
        </template>
        <template v-else-if="isFailed">
          <span class="text-[11px] font-mono uppercase tracking-mono text-warn flex items-center gap-1.5">
            <span class="w-1.5 h-1.5 rounded-full bg-warn" />
            Apply failed
          </span>
        </template>
        <template v-else-if="isDismissed">
          <span class="text-[11px] font-mono uppercase tracking-mono text-mute flex items-center gap-1.5">
            <span class="w-1.5 h-1.5 rounded-full bg-mute-2" />
            Dismissed
          </span>
        </template>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { isProposalAction, type CoachMessageDto } from '~~/shared/schemas/coach'
import type { CoachStreamState } from '~/composables/useCoach'

/**
 * Scrollable transcript. Each assistant message renders bubbles + its action
 * cards stacked beneath. User messages just render the bubble. We auto-scroll
 * to bottom when new messages arrive AND the user is already near the bottom
 * (so reading scrollback isn't interrupted).
 */
const props = defineProps<{
  messages: CoachMessageDto[]
  busy: boolean
  pendingApply: Set<number>
  /** The reply while it streams in. */
  streaming?: CoachStreamState | null
}>()

const emit = defineEmits<{
  apply: [actionId: number]
  revert: [actionId: number]
  dismiss: [actionId: number]
  followUp: [text: string]
}>()

const scroller = ref<HTMLDivElement | null>(null)
let nearBottom = true

function checkScroll() {
  const el = scroller.value
  if (!el) return
  nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 120
}

function scrollToBottom(smooth = true) {
  const el = scroller.value
  if (!el) return
  el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' })
}

onMounted(() => {
  scrollToBottom(false)
})

watch(
  () => [props.messages.length, props.busy, props.streaming?.text.length ?? 0, props.streaming?.steps.length ?? 0] as const,
  () => {
    if (nearBottom) nextTick(() => scrollToBottom(true))
  },
)
</script>

<template>
  <div
    ref="scroller"
    class="no-scrollbar flex-1 min-h-0 overflow-y-auto"
    @scroll="checkScroll"
  >
   <div class="mx-auto w-full max-w-3xl px-3 md:px-6 py-4 space-y-5">
    <div v-for="m in messages" :key="m.id" class="space-y-3">
      <CoachMessageBubble :message="m" @follow-up="(t) => emit('followUp', t)" />
      <div v-if="m.actions.length" class="space-y-2">
        <template v-for="a in m.actions" :key="a.id">
          <CoachProposalCard
            v-if="isProposalAction(a)"
            :action="a"
            :busy="pendingApply.has(a.id)"
            @apply="(id) => emit('apply', id)"
            @revert="(id) => emit('revert', id)"
            @dismiss="(id) => emit('dismiss', id)"
          />
          <CoachActionCard
            v-else
            :action="a"
            :busy="pendingApply.has(a.id)"
            @apply="(id) => emit('apply', id)"
            @revert="(id) => emit('revert', id)"
            @dismiss="(id) => emit('dismiss', id)"
          />
        </template>
      </div>
    </div>

    <CoachStreamingBubble v-if="streaming" :text="streaming.text" :steps="streaming.steps" />
    <CoachTypingIndicator v-else-if="busy" />
   </div>
  </div>
</template>

<style scoped>
/* A classic scrollbar steals ~15px from the transcript column only, so it
   drifted off the header and composer above and below it. */
.no-scrollbar {
  scrollbar-width: none;
}
.no-scrollbar::-webkit-scrollbar {
  display: none;
}
</style>

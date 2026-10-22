<script setup lang="ts">
import type { CoachMessageDto } from '~~/shared/schemas/coach'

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
  () => [props.messages.length, props.busy] as const,
  () => {
    if (nearBottom) nextTick(() => scrollToBottom(true))
  },
)
</script>

<template>
  <div
    ref="scroller"
    class="flex-1 overflow-y-auto px-3 md:px-4 py-4 space-y-4"
    @scroll="checkScroll"
  >
    <div v-for="m in messages" :key="m.id" class="space-y-3">
      <CoachMessageBubble :message="m" @follow-up="(t) => emit('followUp', t)" />
      <div v-if="m.actions.length" class="space-y-2 md:max-w-[88%]">
        <CoachActionCard
          v-for="a in m.actions"
          :key="a.id"
          :action="a"
          :busy="pendingApply.has(a.id)"
          @apply="(id) => emit('apply', id)"
          @revert="(id) => emit('revert', id)"
          @dismiss="(id) => emit('dismiss', id)"
        />
      </div>
    </div>

    <CoachTypingIndicator v-if="busy" />
  </div>
</template>

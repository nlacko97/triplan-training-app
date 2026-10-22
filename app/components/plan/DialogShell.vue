<script setup lang="ts">
/**
 * Shared modal chrome for Phase 4 dialogs. Renders a backdrop, a centred panel,
 * and a close button. Closing happens via the X button, backdrop click, or
 * Escape key — the parent decides what "close" means by listening to `close`.
 */
const props = defineProps<{
  open: boolean
  title: string
  subtitle?: string | null
}>()

const emit = defineEmits<{ close: [] }>()

// Accessible modal: role=dialog + aria-modal, labelled by the title, focus is
// trapped inside while open and restored to the opener on close.
const uid = useId()
const titleId = `dlg-title-${uid}`
const descId = `dlg-desc-${uid}`
const panel = ref<HTMLElement | null>(null)
useFocusTrap(
  panel,
  computed(() => props.open),
  () => emit('close'),
)
</script>

<template>
  <Teleport to="body">
    <Transition
      enter-active-class="transition duration-150 ease-out"
      enter-from-class="opacity-0"
      enter-to-class="opacity-100"
      leave-active-class="transition duration-100 ease-in"
      leave-from-class="opacity-100"
      leave-to-class="opacity-0"
    >
      <div
        v-if="open"
        class="fixed inset-0 z-50 flex items-end md:items-center justify-center p-0 md:p-6 bg-ink/40 backdrop-blur-sm"
        @click.self="emit('close')"
      >
        <div
          ref="panel"
          role="dialog"
          aria-modal="true"
          :aria-labelledby="titleId"
          :aria-describedby="subtitle ? descId : undefined"
          tabindex="-1"
          class="bg-card w-full md:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-card md:rounded-card border border-line shadow-xl focus:outline-none"
          @click.stop
        >
          <header class="flex items-start justify-between gap-4 px-5 pt-5 pb-4 border-b border-line">
            <div class="min-w-0">
              <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-1">
                TriPlan
              </div>
              <h2 :id="titleId" class="font-display font-extrabold text-[22px] leading-tight tracking-tight">
                {{ title }}
              </h2>
              <p v-if="subtitle" :id="descId" class="text-[12.5px] text-mute mt-1 leading-snug">
                {{ subtitle }}
              </p>
            </div>
            <button
              type="button"
              class="w-8 h-8 rounded-full hover:bg-bg text-mute-2 hover:text-ink transition flex items-center justify-center shrink-0"
              aria-label="Close dialog"
              @click="emit('close')"
            >
              <svg viewBox="0 0 24 24" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
                <path d="M6 6l12 12M6 18 18 6" />
              </svg>
            </button>
          </header>
          <div class="px-5 py-5">
            <slot />
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

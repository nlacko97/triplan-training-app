<script setup lang="ts">
/**
 * Global confirm dialog driven by useConfirm(). Mounted once in app.vue.
 */
const { state, accept, cancel } = useConfirm()

const uid = useId()
const titleId = `confirm-title-${uid}`
const descId = `confirm-desc-${uid}`
const panel = ref<HTMLElement | null>(null)
useFocusTrap(
  panel,
  computed(() => state.open),
  cancel,
)

const danger = computed(() => state.options.tone === 'danger')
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
        v-if="state.open"
        class="fixed inset-0 z-[60] flex items-end md:items-center justify-center p-3 md:p-6 bg-ink/40 backdrop-blur-sm"
        @click.self="cancel"
      >
        <div
          ref="panel"
          role="alertdialog"
          aria-modal="true"
          :aria-labelledby="titleId"
          :aria-describedby="state.options.message ? descId : undefined"
          tabindex="-1"
          class="bg-card w-full max-w-sm rounded-card border border-line shadow-xl p-5 focus:outline-none"
        >
          <h2 :id="titleId" class="font-display font-extrabold text-[20px] leading-tight tracking-tight">
            {{ state.options.title }}
          </h2>
          <p v-if="state.options.message" :id="descId" class="text-[13px] text-mute mt-2 leading-snug">
            {{ state.options.message }}
          </p>
          <div class="mt-5 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <button
              type="button"
              data-autofocus
              class="px-4 py-2.5 rounded-full border border-line text-[13px] font-medium text-ink hover:border-ink transition"
              @click="cancel"
            >
              {{ state.options.cancelLabel ?? 'Cancel' }}
            </button>
            <button
              type="button"
              class="px-4 py-2.5 rounded-full text-[13px] font-semibold transition"
              :class="danger ? 'bg-danger text-bg hover:bg-danger/90' : 'bg-ink text-bg hover:bg-ink-2'"
              @click="accept"
            >
              {{ state.options.confirmLabel ?? 'Confirm' }}
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

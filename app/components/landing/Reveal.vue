<script setup lang="ts">
/** Reveals its content once it scrolls into view; the slot gets `shown`. */
const props = withDefaults(defineProps<{ fx?: boolean; threshold?: number; tag?: string }>(), { fx: true, threshold: 0.2, tag: 'div' })
const emit = defineEmits<{ shown: [] }>()
const el = ref<HTMLElement | null>(null)
const shown = ref(false)
// Hidden only once JS runs, so the page still reads without it.
const armed = ref(false)
let io: IntersectionObserver | undefined
onMounted(() => {
  if (!('IntersectionObserver' in window)) return void (shown.value = true)
  armed.value = true
  io = new IntersectionObserver(
    ([e]) => {
      if (e?.isIntersecting) {
        shown.value = true
        emit('shown')
        io?.disconnect()
      }
    },
    { threshold: props.threshold },
  )
  if (el.value) io.observe(el.value)
})
onBeforeUnmount(() => io?.disconnect())
</script>

<template>
  <component :is="tag" ref="el" :class="{ 'lr-fx': fx && armed, 'lr-in': shown }"><slot :shown="shown" /></component>
</template>

<style>
.lr-fx {
  opacity: 0;
  transform: translateY(24px);
  transition:
    opacity 0.9s cubic-bezier(0.2, 0.8, 0.2, 1),
    transform 0.9s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.lr-fx.lr-in {
  opacity: 1;
  transform: none;
}
@media (prefers-reduced-motion: reduce) {
  .lr-fx {
    opacity: 1;
    transform: none;
    transition: none;
  }
}
</style>

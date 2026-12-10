<script setup lang="ts">
/**
 * The original Exhale's "Rested morning / Rough night" switch. `v-model` is
 * `strained`. With `auto` it flips on its own every 7 s until touched (not
 * with reduced motion).
 */
const strained = defineModel<boolean>({ default: false })
const props = withDefaults(defineProps<{ auto?: boolean; labels?: [string, string] }>(), { auto: true, labels: () => ['Rested morning', 'Rough night'] })
const touched = ref(false)
function set(v: boolean) {
  touched.value = true
  strained.value = v
}
let t: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  if (!props.auto || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  t = setInterval(() => {
    if (!touched.value) strained.value = !strained.value
  }, 7000)
})
onBeforeUnmount(() => clearInterval(t))
</script>

<template>
  <div class="tg" role="group" aria-label="Try a morning">
    <button :class="{ on: !strained }" :aria-pressed="!strained" @click="set(false)"><i />{{ labels[0] }}</button>
    <button :class="{ on: strained }" :aria-pressed="strained" @click="set(true)"><i />{{ labels[1] }}</button>
  </div>
</template>

<style scoped>
.tg {
  display: inline-flex;
  gap: 4px;
  padding: 4px;
  border-radius: 99px;
  background: color-mix(in srgb, var(--ap-ink) 6%, transparent);
  border: 1px solid color-mix(in srgb, var(--ap-ink) 9%, transparent);
  backdrop-filter: blur(10px);
}
button {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 9px 16px;
  border-radius: 99px;
  font-size: 14px;
  color: var(--ap-mute);
  transition:
    background 0.4s,
    color 0.4s;
}
button i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #5fd3b0;
}
button:last-child i {
  background: #ff7a5c;
}
button.on {
  background: color-mix(in srgb, var(--ap-ink) 13%, transparent);
  color: var(--ap-ink);
}
button:focus-visible {
  outline: 2px solid var(--hi, var(--ap-pos));
  outline-offset: 2px;
}
</style>

<script setup lang="ts">
/**
 * Scales a fixed 1080×1920 canvas to whatever box it is placed in (phone
 * viewport, desktop 9:16 card, thumbnail). Content is laid out in canvas px;
 * the canvas grows past 1920 in height on tall phones so nothing is letterboxed.
 */
import { STORY_H, STORY_W } from './format'

const box = ref<HTMLElement | null>(null)
const size = reactive({ w: STORY_W * 0.36, h: STORY_H * 0.36 })

let ro: ResizeObserver | null = null
onMounted(() => {
  if (!box.value) return
  const read = () => {
    const r = box.value!.getBoundingClientRect()
    if (r.width > 0 && r.height > 0) {
      size.w = r.width
      size.h = r.height
    }
  }
  read()
  ro = new ResizeObserver(read)
  ro.observe(box.value)
})
onBeforeUnmount(() => ro?.disconnect())

const scale = computed(() => Math.min(size.w / STORY_W, size.h / STORY_H))
const canvas = computed(() => ({
  width: `${size.w / scale.value}px`,
  height: `${size.h / scale.value}px`,
  transform: `scale(${scale.value})`,
}))
</script>

<template>
  <div ref="box" class="relative w-full h-full overflow-hidden">
    <div class="absolute left-0 top-0 origin-top-left" :style="canvas">
      <slot />
    </div>
  </div>
</template>

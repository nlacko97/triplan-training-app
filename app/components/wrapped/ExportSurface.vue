<script setup lang="ts">
/** One slide or the summary card at its natural size, static (final numbers, no animation), for html-to-image. */
import { WRAPPED_HOST, STORY_H, STORY_W, SQUARE, type SlideCtx, type SlideSpec } from './format'
import type { ExportSpec } from './export'

const props = defineProps<{ spec: ExportSpec; ctx: SlideCtx; slides: SlideSpec[] }>()
provide(WRAPPED_HOST, { active: ref(true), exporting: true })
const size = computed(() => (props.spec.kind === 'summary' && props.spec.format === 'square' ? { w: SQUARE, h: SQUARE } : { w: STORY_W, h: STORY_H }))
defineExpose({ size })
</script>

<template>
  <div :style="{ width: size.w + 'px', height: size.h + 'px' }" class="relative">
    <WrappedSummaryCard v-if="spec.kind === 'summary'" :ctx="ctx" :format="spec.format" />
    <WrappedHost v-else :kind="slides[spec.index]!.kind" :ctx="ctx" :active="true" exporting />
  </div>
</template>

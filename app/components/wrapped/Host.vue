<script setup lang="ts">
/** Renders one slide and tells it (and its counters/animations) whether it is the active one or being exported. */
import { WRAPPED_HOST, type SlideCtx, type SlideKind } from './format'

const props = defineProps<{ kind: SlideKind; ctx: SlideCtx; active: boolean; exporting?: boolean }>()
const active = computed(() => props.active)
provide(WRAPPED_HOST, { active, exporting: !!props.exporting })
</script>

<template>
  <WrappedSlideIntro v-if="kind === 'intro'" :ctx="ctx" />
  <WrappedSlideTotals v-else-if="kind === 'totals'" :ctx="ctx" />
  <WrappedSlideSplit v-else-if="kind === 'split'" :ctx="ctx" />
  <WrappedSlideWeek v-else-if="kind === 'week'" :ctx="ctx" />
  <WrappedSlideLongest v-else-if="kind === 'longest'" :ctx="ctx" />
  <WrappedSlideMountains v-else-if="kind === 'mountains'" :ctx="ctx" />
  <WrappedSlidePrs v-else-if="kind === 'prs'" :ctx="ctx" />
  <WrappedSlideRaces v-else-if="kind === 'races'" :ctx="ctx" />
  <WrappedSlideRhythm v-else-if="kind === 'rhythm'" :ctx="ctx" />
  <WrappedSlideFun v-else-if="kind === 'fun'" :ctx="ctx" />
  <WrappedSlideStory v-else-if="kind === 'story'" :ctx="ctx" />
  <WrappedSlideOutro v-else :ctx="ctx" />
</template>

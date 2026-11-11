<script setup lang="ts">
import { sportColor, sportTint } from '~/utils/sport'
import type { RouteShape } from '~~/shared/routeShape'

/**
 * The shape of one of MY OWN routes (owner-only endpoint; no coordinates,
 * no basemap) drawn on a dotted "map paper" ground. `together` draws a second
 * strand beside it: the session ran side by side. Emits `missing` when the
 * activity has no usable GPS so the card can fall back to its plain layout.
 */
const props = withDefaults(defineProps<{ workoutId: number; sport: string; together?: boolean }>(), { together: false })
const emit = defineEmits<{ missing: [] }>()
const api = useApi()

const shape = ref<RouteShape | null>(null)
const done = ref(false)
const color = computed(() => sportColor(props.sport))
const pad = 70
const vb = computed(() => (shape.value ? `${-pad} ${-pad} ${shape.value.w + 2 * pad} ${shape.value.h + 2 * pad}` : '0 0 1 1'))

onMounted(async () => {
  try {
    shape.value = await routeFor(api, props.workoutId)
  } catch {
    shape.value = null
  }
  done.value = true
  if (!shape.value) emit('missing')
})
</script>

<script lang="ts">
// One request per route per page view, shared by every card that draws it.
const pending = new Map<number, Promise<RouteShape | null>>()
function routeFor(api: ReturnType<typeof useApi>, id: number): Promise<RouteShape | null> {
  let p = pending.get(id)
  if (!p) {
    p = api<{ shape: RouteShape | null }>(`/api/friends/route/${id}`).then((r) => r.shape)
    p.catch(() => pending.delete(id))
    pending.set(id, p)
  }
  return p
}
</script>

<template>
  <div class="route relative overflow-hidden rounded-2xl" :style="{ background: sportTint(sport, 0.06) }">
    <svg class="absolute inset-0 h-full w-full" aria-hidden="true">
      <defs>
        <pattern :id="`dots-${workoutId}`" width="14" height="14" patternUnits="userSpaceOnUse">
          <circle cx="1.5" cy="1.5" r="1" :fill="sportTint(sport, 0.22)" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" :fill="`url(#dots-${workoutId})`" />
    </svg>

    <svg v-if="shape" :viewBox="vb" preserveAspectRatio="xMidYMid meet" class="absolute inset-3 h-[calc(100%-1.5rem)] w-[calc(100%-1.5rem)]" role="img" aria-label="Route shape">
      <path :d="shape.d" fill="none" :stroke="sportTint(sport, 0.18)" stroke-width="12" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" />
      <path
        v-if="together"
        class="draw"
        :d="shape.d"
        transform="translate(16 16)"
        fill="none"
        stroke="var(--ink-2)"
        stroke-opacity="0.55"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        pathLength="1"
        vector-effect="non-scaling-stroke"
      />
      <path class="draw" :d="shape.d" fill="none" :stroke="color" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" pathLength="1" vector-effect="non-scaling-stroke" />
      <circle :cx="shape.start[0]" :cy="shape.start[1]" r="5" fill="var(--surface)" :stroke="color" stroke-width="2.5" vector-effect="non-scaling-stroke" />
      <circle class="finish" :cx="shape.end[0]" :cy="shape.end[1]" r="6" :fill="color" stroke="var(--surface)" stroke-width="2.5" vector-effect="non-scaling-stroke" />
    </svg>
    <slot />
  </div>
</template>

<style scoped>
.draw {
  stroke-dasharray: 1;
  stroke-dashoffset: 1;
  animation: draw 1.4s cubic-bezier(0.4, 0.1, 0.2, 1) 0.1s forwards;
}
.finish {
  opacity: 0;
  animation: show 0.3s ease 1.4s forwards;
}
@keyframes draw {
  to { stroke-dashoffset: 0; }
}
@keyframes show {
  to { opacity: 1; }
}
@media (prefers-reduced-motion: reduce) {
  .draw { animation: none; stroke-dashoffset: 0; }
  .finish { animation: none; opacity: 1; }
}
</style>

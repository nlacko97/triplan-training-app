<script setup lang="ts">
/**
 * The week that reorganises itself, shared by the landing designs. Sessions
 * are absolutely placed by (day, slot) so a scenario change animates every
 * move. Columns on wide screens, rows (one per day) on narrow ones. Each page
 * styles it through :deep() and the --wb-* colour variables.
 */
import { DEMO_DAYS, DEMO_EVENTS, placeWeek, type DemoEvent, type DemoMode } from '~/utils/landing-demo'

const props = withDefaults(
  defineProps<{
    mode: DemoMode
    event: DemoEvent['key']
    /** Below this board width the layout switches to one row per day. */
    rowsBelow?: number
    showMinutes?: boolean
  }>(),
  { rowsBelow: 620, showMinutes: true },
)

const root = ref<HTMLElement | null>(null)
const rows = ref(false)
const sessions = computed(() => placeWeek(props.mode, props.event))
const blocked = computed(() => DEMO_EVENTS.find((e) => e.key === props.event)?.blocked ?? [])

let ro: ResizeObserver | undefined
onMounted(() => {
  ro = new ResizeObserver(([e]) => (rows.value = (e?.contentRect.width ?? 999) < props.rowsBelow))
  if (root.value) ro.observe(root.value)
})
onBeforeUnmount(() => ro?.disconnect())

function style(d: number, s: number) {
  return rows.value
    ? { left: `calc(var(--wb-label) + ${s} * (100% - var(--wb-label)) / 2)`, top: `calc(${d} * var(--wb-row))`, width: 'calc((100% - var(--wb-label)) / 2 - 6px)' }
    : { left: `calc(${d} * 100% / 7)`, top: `calc(var(--wb-head) + ${s} * var(--wb-slot))`, width: 'calc(100% / 7 - 6px)' }
}
</script>

<template>
  <div ref="root" class="wb" :class="{ 'wb--rows': rows }">
    <div v-for="(d, i) in DEMO_DAYS" :key="d" class="wb-day" :class="{ blocked: blocked.includes(i) }" :style="rows ? { top: `calc(${i} * var(--wb-row))` } : { left: `calc(${i} * 100% / 7)` }">
      <span class="wb-dl">{{ d }}</span>
    </div>
    <div
      v-for="s in sessions"
      :key="s.id"
      class="wb-s"
      :class="{ changed: s.changed && !s.dropped, dropped: s.dropped }"
      :data-sport="s.sport"
      :data-intensity="s.intensity"
      :style="style(s.d, s.s)"
    >
      <span class="wb-t">{{ s.title }}</span>
      <span v-if="showMinutes" class="wb-m">{{ s.min >= 60 ? `${Math.floor(s.min / 60)}h${String(s.min % 60).padStart(2, '0')}` : `${s.min}′` }}</span>
    </div>
  </div>
</template>

<style scoped>
.wb {
  --wb-head: 34px;
  --wb-slot: 76px;
  --wb-row: 58px;
  --wb-label: 52px;
  position: relative;
  height: calc(var(--wb-head) + 2 * var(--wb-slot) + 6px);
}
.wb--rows {
  height: calc(7 * var(--wb-row));
}
.wb-day {
  position: absolute;
  top: 0;
  bottom: 0;
  width: calc(100% / 7);
  transition: background 0.5s;
}
.wb--rows .wb-day {
  left: 0 !important;
  right: 0;
  bottom: auto;
  width: auto;
  height: var(--wb-row);
}
.wb-dl {
  display: block;
  padding: 8px 6px;
  font-size: 11px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
.wb--rows .wb-dl {
  width: var(--wb-label);
  padding: 0;
  line-height: var(--wb-row);
}
.wb-s {
  position: absolute;
  height: calc(var(--wb-slot) - 8px);
  padding: 8px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  overflow: hidden;
  font-size: 12px;
  line-height: 1.2;
  transition:
    left 0.85s cubic-bezier(0.7, 0, 0.2, 1),
    top 0.85s cubic-bezier(0.7, 0, 0.2, 1),
    opacity 0.5s,
    transform 0.5s;
}
.wb--rows .wb-s {
  height: calc(var(--wb-row) - 8px);
  margin-top: 4px;
  flex-direction: row;
  align-items: center;
  gap: 6px;
}
.wb-s.dropped {
  opacity: 0;
  transform: scale(0.7);
  pointer-events: none;
}
.wb-t {
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
}
.wb-m {
  font-size: 11px;
  opacity: 0.8;
  white-space: nowrap;
}
@media (prefers-reduced-motion: reduce) {
  .wb-s,
  .wb-day {
    transition: none;
  }
}
</style>

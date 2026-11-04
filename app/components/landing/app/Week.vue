<script setup lang="ts">
/**
 * The app's week board (Plan page): one card per day, session chips with the
 * sport bar, minutes per day underneath. Chips are absolutely placed so a
 * replan animates every move. `ghosts` leaves a dashed outline where a moved
 * session used to be, like a diff. Columns on wide boards, rows on narrow.
 */
import { DEMO_DAYS, DEMO_EVENTS, placeWeek, type DemoEvent, type DemoMode } from '~/utils/landing-demo'
import { dayMinutes, fmtMin } from '~/utils/landing-app'

const props = withDefaults(
  defineProps<{ mode?: DemoMode; event: DemoEvent['key']; ghosts?: boolean; rowsBelow?: number; today?: number | null }>(),
  { mode: 'tri', ghosts: false, rowsBelow: 640, today: 1 },
)

const root = ref<HTMLElement | null>(null)
const rows = ref(false)
const sessions = computed(() => placeWeek(props.mode, props.event))
const planned = computed(() => placeWeek(props.mode, 'planned'))
const minutes = computed(() => dayMinutes(sessions.value))
const maxMin = computed(() => Math.max(150, ...minutes.value))
const blocked = computed(() => DEMO_EVENTS.find((e) => e.key === props.event)?.blocked ?? [])
const ghostList = computed(() =>
  props.ghosts ? planned.value.filter((p) => sessions.value.find((s) => s.id === p.id && !s.dropped && (s.d !== p.d || s.s !== p.s))) : [],
)

let ro: ResizeObserver | undefined
onMounted(() => {
  ro = new ResizeObserver(([e]) => (rows.value = (e?.contentRect.width ?? 999) < props.rowsBelow))
  if (root.value) ro.observe(root.value)
})
onBeforeUnmount(() => ro?.disconnect())

function pos(d: number, s: number) {
  return rows.value
    ? { left: `calc(var(--wk-label) + ${s} * (100% - var(--wk-label)) / 2)`, top: `calc(${d} * var(--wk-row) + 5px)`, width: 'calc((100% - var(--wk-label)) / 2 - 6px)' }
    : { left: `calc(${d} * 100% / 7 + 6px)`, top: `calc(var(--wk-head) + ${s} * var(--wk-slot))`, width: 'calc(100% / 7 - 12px)' }
}
</script>

<template>
  <div ref="root" class="ap-wk" :class="{ rows }">
    <div
      v-for="(d, i) in DEMO_DAYS"
      :key="d"
      class="ap-wk-day"
      :class="{ blocked: blocked.includes(i), today: today === i }"
      :style="rows ? { top: `calc(${i} * var(--wk-row))` } : { left: `calc(${i} * 100% / 7)` }"
    >
      <div class="ap-wk-dh"><span>{{ d }}</span><b>{{ i + 2 }}</b></div>
      <div class="ap-wk-foot">
        <span>{{ minutes[i] ? fmtMin(minutes[i]!) : 'rest' }}</span>
        <i><em :style="{ width: `${(minutes[i]! / maxMin) * 100}%` }" /></i>
      </div>
    </div>
    <div v-for="g in ghostList" :key="'g' + g.id" class="ap-wk-ghost" :style="pos(g.d, g.s)" />
    <div
      v-for="s in sessions"
      :key="s.id"
      class="ap-wk-s"
      :class="{ changed: s.changed && !s.dropped, dropped: s.dropped }"
      :data-intensity="s.intensity"
      :style="{ ...pos(s.d, s.s), '--sc': `var(--ap-${s.sport})` }"
    >
      <div class="m"><span class="sp">{{ s.sport }}</span><i v-if="s.intensity === 'hard'" class="key" /><span class="min">{{ fmtMin(s.min) }}</span></div>
      <div class="t">{{ s.title }}</div>
    </div>
  </div>
</template>

<style scoped>
.ap-wk {
  --wk-head: 40px;
  --wk-slot: 62px;
  --wk-row: 64px;
  --wk-label: 58px;
  position: relative;
  height: calc(var(--wk-head) + 2 * var(--wk-slot) + 40px);
  font-family: 'Sora', system-ui, sans-serif;
  color: var(--ap-ink);
  text-align: left;
}
.ap-wk.rows {
  height: calc(7 * var(--wk-row));
}
.ap-wk-day {
  position: absolute;
  top: 0;
  bottom: 0;
  width: calc(100% / 7 - 6px);
  margin-left: 3px;
  border: 1px solid var(--ap-line);
  border-radius: 14px;
  background: var(--ap-card);
  transition:
    background 0.5s,
    border-color 0.5s;
}
.ap-wk-day.today {
  border-color: var(--ap-ink);
}
.ap-wk-day.blocked {
  background: repeating-linear-gradient(-45deg, var(--ap-card) 0 7px, color-mix(in srgb, var(--ap-warn) 9%, var(--ap-card)) 7px 14px);
  border-color: color-mix(in srgb, var(--ap-warn) 50%, var(--ap-line));
}
.rows .ap-wk-day {
  left: 0 !important;
  right: 0;
  bottom: auto;
  width: auto;
  margin: 0;
  height: calc(var(--wk-row) - 4px);
}
.ap-wk-dh {
  display: flex;
  justify-content: space-between;
  padding: 10px 10px 0;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.ap-wk-dh b {
  font-family: 'Anybody', sans-serif;
  font-size: 15px;
  color: var(--ap-ink);
}
.today .ap-wk-dh span {
  color: var(--ap-accent);
}
.rows .ap-wk-dh {
  flex-direction: column;
  width: var(--wk-label);
  padding: 9px 0 0 10px;
  gap: 2px;
}
.ap-wk-foot {
  position: absolute;
  left: 10px;
  right: 10px;
  bottom: 8px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  color: var(--ap-mute);
}
.ap-wk-foot i {
  display: block;
  height: 3px;
  margin-top: 4px;
  border-radius: 2px;
  background: var(--ap-line);
  overflow: hidden;
}
.ap-wk-foot em {
  display: block;
  height: 100%;
  background: var(--ap-ink);
  transition: width 0.8s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.rows .ap-wk-foot {
  display: none;
}
.ap-wk-s,
.ap-wk-ghost {
  position: absolute;
  height: calc(var(--wk-slot) - 8px);
  border-radius: 8px;
}
.rows .ap-wk-s,
.rows .ap-wk-ghost {
  height: calc(var(--wk-row) - 14px);
}
.ap-wk-ghost {
  border: 1.5px dashed color-mix(in srgb, var(--ap-mute) 60%, transparent);
  animation: ap-ghost 0.6s 0.4s both;
}
@keyframes ap-ghost {
  from {
    opacity: 0;
  }
}
.ap-wk-s {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 4px;
  padding: 0 8px 0 10px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
  border-left: 3px solid var(--sc);
  overflow: hidden;
  z-index: 1;
  transition:
    left 0.9s cubic-bezier(0.7, 0, 0.2, 1),
    top 0.9s cubic-bezier(0.7, 0, 0.2, 1),
    opacity 0.5s,
    box-shadow 0.5s,
    border-color 0.5s;
}
.ap-wk-s.changed {
  box-shadow: 0 0 0 2px var(--ap-hi, var(--ap-accent));
}
.ap-wk-s.dropped {
  opacity: 0.35;
  border-style: dashed;
}
.ap-wk-s.dropped .t {
  text-decoration: line-through;
}
.m {
  display: flex;
  align-items: center;
  gap: 5px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.m .sp {
  color: var(--sc);
  font-weight: 600;
}
.m .key {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--ap-accent);
}
.m .min {
  margin-left: auto;
}
.t {
  font-size: 12px;
  line-height: 1.2;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
@media (max-width: 900px) {
  .ap-wk:not(.rows) .m .min {
    display: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .ap-wk-s,
  .ap-wk-day,
  .ap-wk-foot em {
    transition: none;
  }
}
</style>

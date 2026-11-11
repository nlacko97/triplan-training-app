<script setup lang="ts">
/**
 * The Sunday re-plan as the Plan page's banner shows it: last week reviewed,
 * next week drafted, and the "why" lines behind the draft. Nothing changes
 * until the athlete accepts. `play` reveals the parts in order.
 */
import { SUNDAY } from '~/utils/landing-more'
const props = withDefaults(defineProps<{ play?: boolean }>(), { play: true })
const step = ref(props.play ? 0 : 5)
const accepted = ref(false)
let timers: ReturnType<typeof setTimeout>[] = []
function run() {
  timers.forEach(clearTimeout)
  step.value = 0
  accepted.value = false
  timers = [1, 2, 3, 4, 5].map((n) => setTimeout(() => (step.value = n), n * 650))
}
watch(() => props.play, (p) => p && run())
onMounted(() => props.play && run())
onBeforeUnmount(() => timers.forEach(clearTimeout))
const r = SUNDAY.review
</script>

<template>
  <div class="ap-sun">
    <div class="top">
      <svg viewBox="0 0 24 24"><path d="M12 3v2M5.6 5.6 7 7M3 12h2M19 12h2M17 7l1.4-1.4M7 17a5 5 0 1 1 10 0M3 20h18" /></svg>
      <div>
        <small>Sunday, 18:00</small>
        <b>Next week is drafted</b>
      </div>
    </div>
    <div class="rev" :class="{ in: step >= 1 }">
      <small>Last week</small>
      <div class="nums">
        <span><b>{{ r.done }}</b>/{{ r.planned }} sessions</span>
        <span><b>{{ r.hours }}</b>/{{ r.plannedHours }} h</span>
        <span><b>{{ r.load }}</b> load</span>
      </div>
      <div class="meter"><i :style="{ width: step >= 1 ? `${(r.done / r.planned) * 100}%` : '0%' }" /></div>
      <p>Missed: {{ r.missed }}</p>
    </div>
    <ul class="why">
      <li v-for="(w, i) in SUNDAY.why" :key="i" :class="{ in: step >= i + 2 }"><i>→</i>{{ w }}</li>
    </ul>
    <div class="act" :class="{ in: step >= 5 }">
      <span>{{ SUNDAY.next.sessions }} sessions · {{ SUNDAY.next.hours }} h · load {{ SUNDAY.next.load }}</span>
      <button :class="{ ok: accepted }" @click="accepted = true">{{ accepted ? 'Accepted ✓' : 'Review & accept' }}</button>
    </div>
  </div>
</template>

<style scoped>
.ap-sun {
  padding: 20px;
  border-radius: 22px;
  background: linear-gradient(160deg, color-mix(in srgb, var(--ap-warn) 14%, var(--ap-card)), var(--ap-card) 55%);
  border: 1px solid var(--ap-line);
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  text-align: left;
}
small {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.top {
  display: flex;
  align-items: center;
  gap: 12px;
}
.top svg {
  width: 34px;
  height: 34px;
  padding: 7px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--ap-warn) 20%, transparent);
  fill: none;
  stroke: var(--ap-warn);
  stroke-width: 1.8;
  stroke-linecap: round;
}
.top b {
  display: block;
  font-family: 'Anybody', sans-serif;
  font-variation-settings: 'wdth' 90;
  font-weight: 800;
  font-size: 20px;
  letter-spacing: -0.02em;
}
.rev,
.why li,
.act {
  opacity: 0;
  transform: translateY(8px);
  transition:
    opacity 0.5s,
    transform 0.5s;
}
.in {
  opacity: 1 !important;
  transform: none !important;
}
.rev {
  margin-top: 16px;
  padding: 14px;
  border-radius: 14px;
  background: color-mix(in srgb, var(--ap-bg) 70%, transparent);
  border: 1px solid var(--ap-line);
}
.nums {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  margin: 6px 0 8px;
  font-size: 12px;
  color: var(--ap-mute);
}
.nums b {
  font-family: 'Anybody', sans-serif;
  font-weight: 800;
  font-size: 18px;
  color: var(--ap-ink);
}
.meter {
  height: 5px;
  border-radius: 3px;
  background: var(--ap-line);
  overflow: hidden;
}
.meter i {
  display: block;
  height: 100%;
  background: var(--ap-pos);
  transition: width 1s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.rev p {
  margin: 8px 0 0;
  font-size: 12px;
  color: var(--ap-mute);
}
.why {
  margin: 14px 0;
  padding: 0;
  list-style: none;
}
.why li {
  display: flex;
  gap: 10px;
  padding: 7px 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--ap-ink2);
}
.why i {
  font-style: normal;
  color: var(--ap-warn);
}
.act {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-top: 12px;
  border-top: 1px solid var(--ap-line);
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  color: var(--ap-mute);
}
.act button {
  padding: 8px 16px;
  border-radius: 99px;
  background: var(--ap-ink);
  color: var(--ap-bg);
  font-family: 'Sora', sans-serif;
  font-size: 12px;
  font-weight: 600;
  transition: background 0.3s;
}
.act button.ok {
  background: var(--ap-pos);
  color: #fff;
}
</style>

<script setup lang="ts">
/**
 * Season Wrapped as the story player shows it: a 9:16 slide with progress
 * ticks on top, auto-advancing (tap to skip). Facts only, no health data.
 */
import { WRAPPED } from '~/utils/landing-more'
const props = withDefaults(defineProps<{ width?: number; autoplay?: boolean; interval?: number }>(), { width: 260, autoplay: true, interval: 2800 })
const i = ref(0)
let t: ReturnType<typeof setInterval> | undefined
function start() {
  clearInterval(t)
  if (props.autoplay) t = setInterval(() => (i.value = (i.value + 1) % WRAPPED.length), props.interval)
}
function next() {
  i.value = (i.value + 1) % WRAPPED.length
  start()
}
onMounted(start)
onBeforeUnmount(() => clearInterval(t))
const s = computed(() => WRAPPED[i.value]!)
const tone = computed(() => (s.value.tone === 'pos' ? 'var(--ap-pos)' : `var(--ap-${s.value.tone})`))
</script>

<template>
  <button class="ap-wr" :style="{ width: `${width}px`, '--tone': tone }" aria-label="Next slide" @click="next">
    <div class="ticks">
      <span v-for="(_, k) in WRAPPED" :key="k"><i :class="{ done: k < i, now: k === i }" :style="{ animationDuration: `${interval}ms` }" /></span>
    </div>
    <small class="brand">Season Wrapped · 2026</small>
    <Transition name="ap-wr" mode="out-in">
      <div :key="i" class="sl">
        <small>{{ s.k }}</small>
        <b>{{ s.big }}</b>
        <em v-if="s.unit">{{ s.unit }}</em>
        <p>{{ s.line }}</p>
      </div>
    </Transition>
    <span class="share">Share</span>
  </button>
</template>

<style scoped>
.ap-wr {
  position: relative;
  display: flex;
  flex-direction: column;
  max-width: 100%;
  aspect-ratio: 9 / 16;
  padding: 16px 18px 18px;
  border-radius: 24px;
  background:
    radial-gradient(120% 70% at 80% 100%, color-mix(in srgb, var(--tone) 55%, transparent), transparent 70%),
    radial-gradient(90% 50% at 0% 0%, color-mix(in srgb, var(--tone) 25%, transparent), transparent 70%),
    var(--ap-bg);
  border: 1px solid var(--ap-line);
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  text-align: left;
  overflow: hidden;
  transition: background 0.8s;
}
.ticks {
  display: flex;
  gap: 4px;
}
.ticks span {
  flex: 1;
  height: 3px;
  border-radius: 2px;
  background: color-mix(in srgb, var(--ap-ink) 20%, transparent);
  overflow: hidden;
}
.ticks i {
  display: block;
  height: 100%;
  width: 0;
  background: var(--ap-ink);
}
.ticks i.done {
  width: 100%;
}
.ticks i.now {
  animation: ap-tick linear forwards;
}
@keyframes ap-tick {
  to {
    width: 100%;
  }
}
small {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.brand {
  margin-top: 12px;
}
.sl {
  margin-top: auto;
  margin-bottom: auto;
}
.sl b {
  display: block;
  margin-top: 8px;
  font-family: 'Anybody', sans-serif;
  font-variation-settings: 'wdth' 80;
  font-weight: 800;
  font-size: 78px;
  line-height: 0.85;
  letter-spacing: -0.04em;
  color: var(--tone);
}
.sl em {
  display: block;
  font-style: normal;
  font-family: 'Anybody', sans-serif;
  font-weight: 700;
  font-size: 20px;
}
.sl p {
  margin: 12px 0 0;
  font-size: 13px;
  line-height: 1.45;
  color: var(--ap-ink2);
}
.share {
  align-self: flex-start;
  padding: 6px 14px;
  border-radius: 99px;
  background: var(--ap-ink);
  color: var(--ap-bg);
  font-size: 11px;
  font-weight: 600;
}
.ap-wr-enter-active,
.ap-wr-leave-active {
  transition:
    opacity 0.35s,
    transform 0.45s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.ap-wr-enter-from {
  opacity: 0;
  transform: translateY(24px) scale(0.96);
}
.ap-wr-leave-to {
  opacity: 0;
  transform: translateY(-16px);
}
</style>

<script setup lang="ts">
/**
 * "Train with…": one shared session, the same intervals text for both
 * athletes, each target resolved against that athlete's own threshold. When
 * `resolved` turns on, the targets drop out of the shared text into each lane.
 */
import { SHARED_SESSION } from '~/utils/landing-more'
const props = withDefaults(defineProps<{ resolved?: boolean; autoplay?: boolean }>(), { resolved: true, autoplay: false })
const on = ref(props.resolved)
watch(() => props.resolved, (v) => (on.value = v))
let t: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  if (props.autoplay) t = setInterval(() => (on.value = !on.value), 3200)
})
onBeforeUnmount(() => clearInterval(t))
const s = SHARED_SESSION
</script>

<template>
  <div class="ap-sh" :class="{ on }">
    <div class="ap-sh-head">
      <small>Train with…</small>
      <b>{{ s.title }}</b>
      <span>{{ s.when }}</span>
    </div>
    <pre class="txt"><code>{{ s.text }}</code><i class="hl" /></pre>
    <div class="lanes">
      <div v-for="(a, i) in s.athletes" :key="a.who" class="lane" :style="{ transitionDelay: `${i * 0.12}s` }">
        <i :style="{ background: `hsl(${a.hue} 60% 55%)` }">{{ a.initials }}</i>
        <div>
          <b>{{ a.who }}</b>
          <small>Threshold {{ a.threshold }}</small>
        </div>
        <span class="tgt">{{ a.target }}</span>
        <em :class="{ ok: a.status === 'Accepted' }">{{ a.status }}</em>
      </div>
    </div>
    <p class="foot">Same session, your own paces. It lands on both plans; clashes with a hard day show as a warning.</p>
  </div>
</template>

<style scoped>
.ap-sh {
  padding: 20px;
  border-radius: 22px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  text-align: left;
}
.ap-sh-head small,
.ap-sh-head span,
.lane small,
.lane em {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.ap-sh-head b {
  display: block;
  margin: 4px 0 2px;
  font-family: 'Anybody', sans-serif;
  font-variation-settings: 'wdth' 90;
  font-weight: 800;
  font-size: 22px;
  letter-spacing: -0.02em;
}
.txt {
  position: relative;
  margin: 14px 0;
  padding: 12px 14px;
  border-radius: 12px;
  background: var(--ap-bg);
  border: 1px solid var(--ap-line);
  font-family: 'JetBrains Mono', monospace;
  font-size: 12px;
  line-height: 1.6;
  color: var(--ap-ink2);
  white-space: pre;
  overflow: hidden;
}
.hl {
  position: absolute;
  left: calc(14px + 6ch);
  top: calc(12px + 1.6em * 3);
  width: 12.4ch;
  height: 1.6em;
  border-radius: 4px;
  background: color-mix(in srgb, var(--ap-run) 22%, transparent);
  outline: 1px solid var(--ap-run);
  transition: opacity 0.4s;
}
.on .hl {
  opacity: 0.35;
}
.lanes {
  display: grid;
  gap: 8px;
}
.lane {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 4px 10px;
  padding: 10px 12px;
  border-radius: 14px;
  border: 1px solid var(--ap-line);
}
.lane > i {
  grid-row: span 2;
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  font-style: normal;
  font-size: 11px;
  font-weight: 700;
  color: #fff;
}
.lane b {
  display: block;
  font-size: 14px;
}
.tgt {
  font-family: 'Anybody', sans-serif;
  font-weight: 800;
  font-size: 17px;
  color: var(--ap-run);
  opacity: 0;
  transform: translateX(-30px);
  transition:
    opacity 0.5s,
    transform 0.6s cubic-bezier(0.2, 0.8, 0.2, 1);
  transition-delay: inherit;
}
.on .tgt {
  opacity: 1;
  transform: none;
}
.lane em {
  grid-column: 2 / -1;
  font-style: normal;
}
.lane em.ok {
  color: var(--ap-pos);
}
.foot {
  margin: 12px 0 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--ap-mute);
}
</style>

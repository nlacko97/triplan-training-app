<script setup lang="ts">
/**
 * The app's workout builder: intervals.icu text on the left, the structure
 * it parses to on the right, then "Send to watch". With `play` it types the
 * demo workout line by line and the blocks appear as each line completes.
 */
import { BUILDER_TEXT, BUILDER_BLOCKS } from '~/utils/landing-more'
const props = withDefaults(defineProps<{ play?: boolean }>(), { play: true })
const typed = ref<string[]>([])
const sent = ref(false)
let timers: ReturnType<typeof setTimeout>[] = []
function run() {
  timers.forEach(clearTimeout)
  timers = []
  typed.value = []
  sent.value = false
  let at = 300
  BUILDER_TEXT.forEach((line, li) => {
    for (let c = 0; c <= line.length; c++) {
      timers.push(setTimeout(() => {
        const next = [...typed.value]
        next[li] = line.slice(0, c)
        typed.value = next
      }, at))
      at += 28
    }
    at += 180
  })
  timers.push(setTimeout(() => (sent.value = true), at + 900))
}
watch(() => props.play, (p) => p && run())
onMounted(() => (props.play ? run() : (typed.value = [...BUILDER_TEXT])))
onBeforeUnmount(() => timers.forEach(clearTimeout))
const doneLines = computed(() => typed.value.filter((l, i) => l === BUILDER_TEXT[i]).length)
const blocks = computed(() => BUILDER_BLOCKS.filter((b) => b.line < doneLines.value))
const total = BUILDER_BLOCKS.reduce((a, b) => a + b.min, 0)
const mins = computed(() => Math.round(blocks.value.reduce((a, b) => a + b.min, 0)))
const km = computed(() => (blocks.value.length ? (blocks.value.reduce((a, b) => a + (b.z >= 4 ? 1 : b.min / 5.6), 0)).toFixed(1) : '0.0'))
</script>

<template>
  <div class="ap-bd">
    <div class="ed">
      <div class="bar"><span>Workout text</span><em>Run</em></div>
      <pre><code><span v-for="(l, i) in BUILDER_TEXT" :key="i" class="ln"><i>{{ i + 1 }}</i>{{ typed[i] ?? '' }}<b v-if="typed.length - 1 === i && typed[i] !== l" class="caret" />
</span></code></pre>
    </div>
    <div class="out">
      <div class="bar"><span>Structure</span><em>{{ mins }}′ · {{ km }} km</em></div>
      <div class="chart">
        <TransitionGroup name="ap-blk">
          <span
            v-for="(b, i) in blocks"
            :key="i"
            class="blk"
            :title="b.label"
            :style="{ flexGrow: b.min, height: `${24 + b.z * 12}%`, background: `var(--ap-z${b.z})`, flexBasis: `${(b.min / total) * 100}%` }"
          />
        </TransitionGroup>
      </div>
      <ul>
        <li v-for="(b, i) in blocks.filter((x) => x.z !== 1 || x.label === 'Cool-down').slice(-3)" :key="b.label + i"><i :style="{ background: `var(--ap-z${b.z})` }" />{{ b.label }}</li>
      </ul>
      <span class="send" :class="{ sent }">
        <svg viewBox="0 0 24 24"><rect x="7" y="6" width="10" height="12" rx="3" /><path d="M9 6V3h6v3M9 18v3h6v-3" /></svg>
        {{ sent ? 'On your watch ✓' : 'Send to watch' }}
      </span>
    </div>
  </div>
</template>

<style scoped>
.ap-bd {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  border-radius: 22px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  text-align: left;
  overflow: hidden;
}
.ed {
  background: var(--ap-bg);
  border-right: 1px solid var(--ap-line);
}
.bar {
  display: flex;
  justify-content: space-between;
  padding: 12px 16px;
  border-bottom: 1px solid var(--ap-line);
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.bar em {
  font-style: normal;
  color: var(--ap-ink2);
}
pre {
  margin: 0;
  padding: 12px 0;
  min-height: 230px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 12.5px;
  line-height: 1.75;
  white-space: pre;
  overflow: hidden;
}
.ln {
  display: block;
  padding-right: 10px;
}
.ln i {
  display: inline-block;
  width: 34px;
  padding-right: 12px;
  text-align: right;
  font-style: normal;
  color: var(--ap-mute);
  opacity: 0.6;
}
.caret {
  display: inline-block;
  width: 7px;
  height: 1.1em;
  vertical-align: -2px;
  background: var(--ap-accent);
  animation: ap-blink 0.8s steps(2) infinite;
}
@keyframes ap-blink {
  50% {
    opacity: 0;
  }
}
.out {
  display: flex;
  flex-direction: column;
}
.chart {
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 120px;
  margin: 16px;
  padding-bottom: 2px;
  border-bottom: 1px solid var(--ap-line);
}
.blk {
  display: block;
  min-width: 4px;
  border-radius: 4px 4px 1px 1px;
}
.ap-blk-enter-active {
  transition:
    transform 0.5s cubic-bezier(0.3, 1.4, 0.5, 1),
    opacity 0.3s;
  transform-origin: bottom;
}
.ap-blk-enter-from {
  transform: scaleY(0);
  opacity: 0;
}
ul {
  margin: 0;
  padding: 0 16px;
  list-style: none;
  min-height: 78px;
}
li {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 0;
  font-size: 12px;
  color: var(--ap-ink2);
}
li i {
  width: 8px;
  height: 8px;
  border-radius: 2px;
}
.send {
  display: inline-flex;
  align-items: center;
  align-self: flex-start;
  gap: 7px;
  margin: auto 16px 16px;
  padding: 8px 14px;
  border-radius: 99px;
  background: var(--ap-ink);
  color: var(--ap-bg);
  font-size: 12px;
  font-weight: 600;
  transition: background 0.4s;
}
.send.sent {
  background: var(--ap-pos);
  color: #fff;
}
.send svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
}
@media (max-width: 640px) {
  .ap-bd {
    grid-template-columns: minmax(0, 1fr);
  }
  .ed {
    border-right: 0;
    border-bottom: 1px solid var(--ap-line);
  }
  pre {
    min-height: 0;
    font-size: 11.5px;
  }
}
</style>

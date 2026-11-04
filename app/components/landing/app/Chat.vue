<script setup lang="ts">
/**
 * A short coach thread as the app's Coach page shows it, ending in the week
 * draft the athlete accepts on the Plan page. Lines reveal one by one each
 * time the scenario changes. Nothing is applied until "Accept".
 */
import { weekChanges, type DemoEvent, type DemoMode } from '~/utils/landing-demo'
import { coachLines } from '~/utils/landing-app'

const props = withDefaults(defineProps<{ mode?: DemoMode; event: DemoEvent['key']; accepted?: boolean }>(), { mode: 'tri', accepted: false })
const emit = defineEmits<{ accept: [] }>()

const lines = computed(() => coachLines(props.event))
const changes = computed(() => weekChanges(props.mode, props.event))
const shown = ref(0)
let timers: ReturnType<typeof setTimeout>[] = []
function play() {
  timers.forEach(clearTimeout)
  timers = []
  shown.value = 0
  const steps = lines.value.length + 1
  for (let i = 1; i <= steps; i++) timers.push(setTimeout(() => (shown.value = i), i * 750))
}
watch(() => [props.event, props.mode], play)
onMounted(play)
onBeforeUnmount(() => timers.forEach(clearTimeout))
</script>

<template>
  <div class="ap-chat">
    <TransitionGroup name="ap-ln" tag="div" class="ap-chat-list">
      <div v-for="(l, i) in lines.slice(0, shown)" :key="event + i" class="ln" :class="l.who">
        <small v-if="l.who === 'coach'">AI coach</small>
        <small v-else-if="l.who === 'watch'">From your watch · 06:40</small>
        <p>{{ l.text }}</p>
      </div>
      <div v-if="shown > lines.length && changes.length" :key="event + 'draft'" class="draft">
        <div class="dh"><span>Week draft</span><span>{{ changes.length }} changes</span></div>
        <ul><li v-for="c in changes" :key="c">{{ c }}</li></ul>
        <div class="act">
          <button type="button" class="ok" :class="{ done: accepted }" @click="emit('accept')">{{ accepted ? 'Accepted ✓' : 'Accept draft' }}</button>
          <span>Nothing changes until you accept.</span>
        </div>
      </div>
      <div v-if="shown <= lines.length && shown > 0" :key="event + 'typing'" class="typing"><i /><i /><i /></div>
    </TransitionGroup>
  </div>
</template>

<style scoped>
.ap-chat {
  font-family: 'Sora', system-ui, sans-serif;
  color: var(--ap-ink);
  text-align: left;
}
.ap-chat-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.ln {
  max-width: 88%;
}
.ln p {
  margin: 0;
  padding: 11px 15px;
  font-size: 13.5px;
  line-height: 1.5;
  border-radius: 18px;
}
.ln.me {
  align-self: flex-end;
}
.ln.me p {
  background: var(--ap-ink);
  color: var(--ap-bg);
  border-bottom-right-radius: 6px;
}
.ln.coach p {
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
  border-bottom-left-radius: 6px;
}
.ln.watch p {
  background: color-mix(in srgb, var(--ap-warn) 12%, var(--ap-card));
  border: 1px solid color-mix(in srgb, var(--ap-warn) 40%, var(--ap-line));
  font-family: 'JetBrains Mono', monospace;
  font-size: 12px;
}
.ln small {
  display: block;
  margin: 0 0 4px 4px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.draft {
  padding: 14px 16px;
  border-radius: 16px;
  border: 1px solid var(--ap-ink);
  background: var(--ap-card);
}
.dh {
  display: flex;
  justify-content: space-between;
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.dh span:first-child {
  color: var(--ap-accent);
}
.draft ul {
  margin: 10px 0 12px;
  padding-left: 18px;
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--ap-ink2);
}
.act {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.act span {
  font-size: 11px;
  color: var(--ap-mute);
}
.ok {
  padding: 8px 16px;
  border: 0;
  border-radius: 99px;
  background: var(--ap-accent);
  color: #fff;
  font: 600 12px 'Sora', sans-serif;
  cursor: pointer;
  transition: background 0.3s;
}
.ok.done {
  background: var(--ap-pos);
}
.typing {
  display: flex;
  gap: 4px;
  padding: 12px 14px;
  width: max-content;
  border-radius: 16px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
}
.typing i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ap-mute);
  animation: ap-dot 1s infinite;
}
.typing i:nth-child(2) {
  animation-delay: 0.15s;
}
.typing i:nth-child(3) {
  animation-delay: 0.3s;
}
@keyframes ap-dot {
  0%,
  100% {
    opacity: 0.3;
    transform: translateY(0);
  }
  50% {
    opacity: 1;
    transform: translateY(-3px);
  }
}
.ap-ln-enter-active {
  transition:
    opacity 0.4s,
    transform 0.4s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.ap-ln-enter-from {
  opacity: 0;
  transform: translateY(12px) scale(0.98);
}
.ap-ln-leave-active {
  display: none;
}
</style>

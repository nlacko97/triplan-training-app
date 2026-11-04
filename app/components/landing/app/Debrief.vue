<script setup lang="ts">
/**
 * The app's coach debrief on an activity: "How did it feel?" RPE 1–10, one
 * line, save to the notebook, then the coach's short read of the session.
 * Tapping a number works; with `autoplay` it fills itself in.
 */
const props = withDefaults(defineProps<{ autoplay?: boolean; title?: string }>(), { autoplay: true, title: 'Threshold 3×1k' })
const rpe = ref<number | null>(null)
const line = ref('')
const saved = ref(false)
const FULL = 'Legs heavy on rep 3, knee fine.'
let timers: ReturnType<typeof setTimeout>[] = []
function play() {
  timers.forEach(clearTimeout)
  timers = []
  rpe.value = null
  line.value = ''
  saved.value = false
  timers.push(setTimeout(() => (rpe.value = 7), 900))
  for (let i = 1; i <= FULL.length; i++) timers.push(setTimeout(() => (line.value = FULL.slice(0, i)), 1500 + i * 35))
  timers.push(setTimeout(() => (saved.value = true), 1700 + FULL.length * 35))
}
function pick(n: number) {
  timers.forEach(clearTimeout)
  rpe.value = n
  line.value = line.value || FULL
  saved.value = true
}
defineExpose({ play })
onMounted(() => props.autoplay && play())
watch(
  () => props.autoplay,
  (v) => v && play(),
)
onBeforeUnmount(() => timers.forEach(clearTimeout))
</script>

<template>
  <div class="ap-db">
    <div class="h"><span>Coach debrief</span><span>Ask the coach →</span></div>
    <p class="q"><span>How did it feel?</span><span>1 very easy · 10 max</span></p>
    <div class="nums">
      <button v-for="n in 10" :key="n" type="button" :class="{ on: rpe === n }" @click="pick(n)">{{ n }}</button>
    </div>
    <p class="line">{{ line || 'One line: legs heavy, knee fine, felt easy…' }}</p>
    <p class="save"><i :class="{ on: saved }">✓</i>Save to my coach’s notebook</p>
    <Transition name="ap-db">
      <div v-if="saved" class="read">
        <small>{{ title }} · coach’s read</small>
        <p>RPE 7 matches the numbers: all three reps in range, heart rate drift 3.1%. Heavy legs on rep 3 is normal after Sunday’s long ride. Tomorrow stays easy.</p>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.ap-db {
  padding: 18px 20px;
  border-radius: 20px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  text-align: left;
}
.h,
.q {
  display: flex;
  justify-content: space-between;
  margin: 0;
  font-family: 'JetBrains Mono', monospace;
  font-size: 9.5px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.q {
  margin: 14px 0 8px;
  text-transform: none;
  letter-spacing: 0.02em;
}
.q span:first-child {
  text-transform: uppercase;
  letter-spacing: 0.12em;
}
.nums {
  display: grid;
  grid-template-columns: repeat(10, minmax(0, 1fr));
  gap: 4px;
}
.nums button {
  padding: 7px 0;
  border-radius: 8px;
  border: 1px solid var(--ap-line);
  font: 500 12px 'Sora', sans-serif;
  color: var(--ap-ink2);
  transition: all 0.25s;
}
.nums button.on {
  background: var(--ap-ink);
  border-color: var(--ap-ink);
  color: var(--ap-bg);
  transform: scale(1.08);
}
.line {
  margin: 10px 0 8px;
  padding: 9px 14px;
  border-radius: 99px;
  background: color-mix(in srgb, var(--ap-line) 45%, transparent);
  font-size: 12px;
  color: var(--ap-ink2);
  min-height: 1.4em;
}
.save {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  font-size: 11.5px;
  color: var(--ap-ink2);
}
.save i {
  display: grid;
  place-items: center;
  width: 15px;
  height: 15px;
  border-radius: 4px;
  border: 1.5px solid var(--ap-line);
  font-size: 10px;
  font-style: normal;
  color: transparent;
  transition: all 0.3s;
}
.save i.on {
  background: var(--ap-pos);
  border-color: var(--ap-pos);
  color: #fff;
}
.read {
  margin-top: 14px;
  padding-top: 14px;
  border-top: 1px solid var(--ap-line);
}
.read small {
  font-family: 'JetBrains Mono', monospace;
  font-size: 9.5px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.read p {
  margin: 6px 0 0;
  font-size: 13px;
  line-height: 1.55;
}
.ap-db-enter-active {
  transition:
    opacity 0.5s,
    transform 0.5s;
}
.ap-db-enter-from {
  opacity: 0;
  transform: translateY(8px);
}
</style>

<script setup lang="ts">
/**
 * A coach action card from the in-app chat: the athlete's ask, the proposed
 * plan change with the rule checks it passed, then Apply → Applied · Undo.
 * Nothing changes until Apply.
 */
import { PROPOSAL } from '~/utils/landing-more'
const props = withDefaults(defineProps<{ ask?: boolean; autoplay?: boolean }>(), { ask: true, autoplay: false })
const state = ref<'idle' | 'applied'>('idle')
const checks = ref(0)
let timers: ReturnType<typeof setTimeout>[] = []
function run() {
  timers.forEach(clearTimeout)
  state.value = 'idle'
  checks.value = 0
  timers = PROPOSAL.checks.map((_, i) => setTimeout(() => (checks.value = i + 1), 500 + i * 450))
  if (props.autoplay) timers.push(setTimeout(() => (state.value = 'applied'), 3200))
}
onMounted(run)
onBeforeUnmount(() => timers.forEach(clearTimeout))
defineExpose({ run })
</script>

<template>
  <div class="ap-pr">
    <p v-if="ask" class="me">{{ PROPOSAL.ask }}</p>
    <div class="card" :class="state">
      <div class="h">
        <small>Proposed change</small>
        <b>{{ PROPOSAL.title }}</b>
      </div>
      <div v-for="c in PROPOSAL.changes" :key="c.what" class="mv" :style="{ '--sc': `var(--ap-${c.sport})` }">
        <span class="d">{{ c.from }}</span><i>→</i><span class="d to">{{ c.to }}</span><span class="w">{{ c.what }}</span>
      </div>
      <ul>
        <li v-for="(c, i) in PROPOSAL.checks" :key="c" :class="{ ok: checks > i }"><i>{{ checks > i ? '✓' : '·' }}</i>{{ c }}</li>
      </ul>
      <div class="btns">
        <template v-if="state === 'idle'">
          <button class="go" @click="state = 'applied'">Apply</button>
          <button class="no">Not now</button>
        </template>
        <template v-else>
          <span class="done">Applied to your plan</span>
          <button class="no" @click="state = 'idle'">Undo</button>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ap-pr {
  display: flex;
  flex-direction: column;
  gap: 10px;
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  text-align: left;
}
.me {
  align-self: flex-end;
  max-width: 85%;
  margin: 0;
  padding: 10px 14px;
  border-radius: 18px 18px 4px 18px;
  background: var(--ap-accent);
  color: #fff;
  font-size: 13px;
  line-height: 1.45;
}
.card {
  padding: 16px;
  border-radius: 18px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
  transition:
    border-color 0.4s,
    box-shadow 0.4s;
}
.card.applied {
  border-color: var(--ap-pos);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--ap-pos) 18%, transparent);
}
small {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.h b {
  display: block;
  margin: 3px 0 10px;
  font-size: 15px;
  font-weight: 600;
}
.mv {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  margin-bottom: 6px;
  border-radius: 10px;
  border-left: 3px solid var(--sc);
  background: var(--ap-bg);
  font-size: 12px;
}
.mv .d {
  font-family: 'JetBrains Mono', monospace;
  color: var(--ap-mute);
  text-decoration: line-through;
}
.mv .d.to {
  text-decoration: none;
  color: var(--ap-ink);
  font-weight: 600;
}
.mv i {
  font-style: normal;
  color: var(--ap-mute);
}
.mv .w {
  margin-left: 6px;
  color: var(--ap-ink2);
}
ul {
  margin: 10px 0;
  padding: 0;
  list-style: none;
}
li {
  display: flex;
  gap: 8px;
  padding: 3px 0;
  font-size: 12px;
  color: var(--ap-mute);
  transition: color 0.3s;
}
li i {
  width: 14px;
  font-style: normal;
}
li.ok {
  color: var(--ap-ink2);
}
li.ok i {
  color: var(--ap-pos);
}
.btns {
  display: flex;
  align-items: center;
  gap: 8px;
}
.btns button {
  padding: 7px 14px;
  border-radius: 99px;
  font-size: 12px;
  font-weight: 600;
}
.go {
  background: var(--ap-ink);
  color: var(--ap-bg);
}
.no {
  border: 1px solid var(--ap-line);
  color: var(--ap-ink2);
}
.done {
  margin-right: auto;
  font-size: 12px;
  font-weight: 600;
  color: var(--ap-pos);
}
</style>

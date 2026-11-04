<script setup lang="ts">
/**
 * The coach's notebook (Settings → What my coach knows): notes grouped by
 * kind, each with its date and Edit / Archive. `writing` adds the demo note
 * the coach takes from a line the athlete said, typed in live.
 */
import { NOTES, NEW_NOTE } from '~/utils/landing-app'

const props = withDefaults(defineProps<{ writing?: boolean; count?: number }>(), { writing: false, count: 3 })
const typed = ref('')
let t: ReturnType<typeof setInterval> | undefined
watch(
  () => props.writing,
  (w) => {
    clearInterval(t)
    typed.value = ''
    if (!w) return
    let i = 0
    t = setInterval(() => {
      typed.value = NEW_NOTE.body.slice(0, ++i)
      if (i >= NEW_NOTE.body.length) clearInterval(t)
    }, 22)
  },
  { immediate: true },
)
onBeforeUnmount(() => clearInterval(t))
</script>

<template>
  <div class="ap-nb">
    <TransitionGroup name="ap-nb" tag="div" class="list">
      <article v-if="writing" key="new" class="note new">
        <p class="cat">{{ NEW_NOTE.cat }} <span class="tag">just added</span></p>
        <h4>{{ NEW_NOTE.title }}</h4>
        <p class="since">since {{ NEW_NOTE.since }}</p>
        <p class="body">{{ typed }}<i class="caret" /></p>
        <p class="act"><span>Edit</span><span>Archive</span></p>
      </article>
      <article v-for="n in NOTES.slice(0, count)" :key="n.title" class="note">
        <p class="cat">{{ n.cat }}</p>
        <h4>{{ n.title }}</h4>
        <p class="since">since {{ n.since }}</p>
        <p class="body">{{ n.body }}</p>
        <p class="act"><span>Edit</span><span>Archive</span></p>
      </article>
    </TransitionGroup>
  </div>
</template>

<style scoped>
.ap-nb {
  font-family: 'Sora', system-ui, sans-serif;
  color: var(--ap-ink);
  text-align: left;
}
.list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.note {
  padding: 14px 16px;
  border-radius: 16px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
}
.note.new {
  border-color: var(--ap-accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--ap-accent) 14%, transparent);
}
.cat,
.since,
.act {
  margin: 0;
  font-family: 'JetBrains Mono', monospace;
  font-size: 9.5px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.tag {
  margin-left: 6px;
  padding: 2px 7px;
  border-radius: 99px;
  background: color-mix(in srgb, var(--ap-accent) 14%, transparent);
  color: var(--ap-accent);
}
h4 {
  margin: 6px 0 2px;
  font-family: 'Anybody', sans-serif;
  font-variation-settings: 'wdth' 90;
  font-weight: 800;
  font-size: 15px;
}
.body {
  margin: 8px 0 10px;
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--ap-ink2);
  min-height: 1.5em;
}
.caret {
  display: inline-block;
  width: 1.5px;
  height: 1em;
  margin-left: 1px;
  vertical-align: -2px;
  background: var(--ap-accent);
  animation: ap-caret 0.9s steps(1) infinite;
}
@keyframes ap-caret {
  50% {
    opacity: 0;
  }
}
.act {
  display: flex;
  justify-content: flex-end;
  gap: 16px;
}
.ap-nb-enter-active {
  transition:
    opacity 0.5s,
    transform 0.5s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.ap-nb-enter-from {
  opacity: 0;
  transform: translateY(-14px) scale(0.97);
}
.ap-nb-move {
  transition: transform 0.5s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.ap-nb-leave-active {
  display: none;
}
</style>

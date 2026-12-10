<script setup lang="ts">
/**
 * An app-style phone screen for one answer: the question as the page title,
 * a verdict pill, the short answer, the chart and the "how we work this out"
 * row. App palette tokens (--ap-*), app display face.
 */
import { answerOf, type AnswerKey } from '~/utils/landing-answers'

const props = withDefaults(defineProps<{ kind: AnswerKey; section?: string }>(), { section: 'Progress' })
const a = computed(() => answerOf(props.kind))
</script>

<template>
  <div class="as">
    <p class="as-k">{{ section }}</p>
    <Transition name="as-fade" mode="out-in">
      <div :key="kind" class="as-body">
        <h3>{{ a.q }}</h3>
        <span class="as-pill" :class="a.tone"><i />{{ a.verdict }}</span>
        <p class="as-a">{{ a.short }}</p>
        <div class="as-card">
          <LandingAnswerChart :kind="kind" narrow />
        </div>
        <p class="as-why">How we work this out<b>{{ a.why.title }} ›</b></p>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.as {
  padding: 16px 16px 20px;
  font-family: 'Sora', system-ui, sans-serif;
  text-align: left;
}
.as-k {
  margin: 0 4px 4px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.as-body {
  display: grid;
  gap: 10px;
}
h3 {
  margin: 0 4px;
  font-family: 'Anybody', sans-serif;
  font-variation-settings: 'wdth' 90;
  font-weight: 800;
  font-size: 24px;
  line-height: 1.05;
  letter-spacing: -0.02em;
}
.as-pill {
  justify-self: start;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0 4px;
  padding: 4px 10px;
  border-radius: 99px;
  font-size: 12px;
  font-weight: 600;
}
.as-pill i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: currentColor;
}
.as-pill.pos {
  color: var(--ap-pos);
  background: color-mix(in srgb, var(--ap-pos) 14%, transparent);
}
.as-pill.warn {
  color: var(--ap-warn);
  background: color-mix(in srgb, var(--ap-warn) 14%, transparent);
}
.as-a {
  margin: 0 4px;
  font-size: 14px;
  line-height: 1.5;
  color: var(--ap-ink2);
}
.as-card {
  padding: 14px 10px 8px 4px;
  border-radius: 20px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
}
.as-why {
  display: grid;
  gap: 2px;
  margin: 4px 4px 0;
  font-size: 11px;
  color: var(--ap-mute);
}
.as-why b {
  font-size: 13px;
  font-weight: 500;
  color: var(--ap-ink);
}
.as-fade-enter-active,
.as-fade-leave-active {
  transition: opacity 0.3s;
}
.as-fade-enter-from,
.as-fade-leave-to {
  opacity: 0;
}
</style>

<script setup lang="ts">
/**
 * Landing: the questions athletes ask of their data as tabs, each answered
 * with one chart, one plain sentence and a link to the Learn article behind
 * the method. `v-model` is the open question; it rotates on its own until
 * the visitor picks one (not with reduced motion). The chart switches to its
 * narrow geometry when the card is narrow (measured on the client).
 */
import { ANSWERS, answerOf, type AnswerKey } from '~/utils/landing-answers'

const active = defineModel<AnswerKey>({ default: 'fitter' })
withDefaults(defineProps<{ autoplay?: boolean }>(), { autoplay: true })
const current = computed(() => answerOf(active.value))

const box = ref<HTMLElement | null>(null)
const narrow = ref(false)
const touched = ref(false)
function pick(k: AnswerKey) {
  touched.value = true
  active.value = k
}
let t: ReturnType<typeof setInterval> | undefined
let ro: ResizeObserver | undefined
onMounted(() => {
  if (box.value) {
    ro = new ResizeObserver(([e]) => (narrow.value = (e?.contentRect.width ?? 600) < 460))
    ro.observe(box.value)
  }
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  t = setInterval(() => {
    if (touched.value) return clearInterval(t)
    const i = ANSWERS.findIndex((q) => q.key === active.value)
    active.value = ANSWERS[(i + 1) % ANSWERS.length]!.key
  }, 6500)
})
onBeforeUnmount(() => {
  clearInterval(t)
  ro?.disconnect()
})
</script>

<template>
  <div class="an">
    <div class="an-qs" role="tablist" aria-label="Questions about your training">
      <button
        v-for="q in ANSWERS"
        :id="`an-tab-${q.key}`"
        :key="q.key"
        role="tab"
        :aria-selected="active === q.key"
        aria-controls="an-panel"
        :class="{ on: active === q.key }"
        @click="pick(q.key)"
      >
        {{ q.q }}
      </button>
    </div>

    <div id="an-panel" ref="box" class="an-panel" role="tabpanel" :aria-labelledby="`an-tab-${active}`">
      <Transition name="an-fade" mode="out-in">
        <div :key="active">
          <p class="an-a">{{ current.a }}</p>
          <LandingAnswerChart :kind="active" :narrow="narrow" />
          <NuxtLink :to="`/learn/${current.why.slug}`" class="an-why">
            <span>How we work this out</span>
            <b>{{ current.why.title }} →</b>
          </NuxtLink>
        </div>
      </Transition>
    </div>
  </div>
</template>

<style scoped>
.an {
  display: grid;
  gap: 14px;
  min-width: 0;
}
.an-qs {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.an-qs button {
  padding: 10px 16px;
  border-radius: 99px;
  border: 1px solid var(--ap-line);
  background: color-mix(in srgb, var(--ap-bg) 50%, transparent);
  backdrop-filter: blur(8px);
  font-size: 14px;
  color: var(--ap-ink2);
  transition:
    background 0.3s,
    color 0.3s,
    border-color 0.3s;
}
.an-qs button.on {
  border-color: var(--hi, var(--ap-pos));
  background: color-mix(in srgb, var(--hi, var(--ap-pos)) 14%, var(--ap-bg));
  color: var(--ap-ink);
}
.an-qs button:focus-visible,
.an-why:focus-visible {
  outline: 2px solid var(--hi, var(--ap-pos));
  outline-offset: 3px;
}
.an-panel {
  padding: 26px 26px 20px;
  border-radius: 26px;
  border: 1px solid var(--ap-line);
  background: color-mix(in srgb, var(--ap-card) 90%, transparent);
  backdrop-filter: blur(14px);
  box-shadow: 0 40px 120px -40px rgba(0, 0, 0, 0.5);
}
.an-a {
  min-height: 2.6em;
  margin: 0 0 18px;
  font-family: var(--display, 'Sora'), sans-serif;
  font-size: clamp(20px, 2vw, 26px);
  line-height: 1.3;
  letter-spacing: -0.015em;
  text-wrap: pretty;
}
.an-why {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 10px;
  margin-top: 16px;
  padding-top: 14px;
  border-top: 1px solid var(--ap-line);
  font-size: 15px;
  color: var(--ap-mute);
}
.an-why b {
  font-weight: 500;
  color: var(--ap-ink);
}
.an-why:hover b {
  color: var(--hi, var(--ap-pos));
}
.an-fade-enter-active,
.an-fade-leave-active {
  transition:
    opacity 0.3s,
    transform 0.3s;
}
.an-fade-enter-from,
.an-fade-leave-to {
  opacity: 0;
  transform: translateY(6px);
}
@media (max-width: 560px) {
  .an-panel {
    padding: 20px 16px 16px;
  }
  .an-qs button {
    padding: 9px 13px;
    font-size: 13px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .an-fade-enter-active,
  .an-fade-leave-active {
    transition: none;
  }
}
</style>

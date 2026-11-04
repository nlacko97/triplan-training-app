<script setup lang="ts">
/**
 * The chrome every slide shares: background wash in a sport colour, topographic
 * contours, an eyebrow label, and a footer. `ink` slides invert the theme.
 */
import { WRAPPED_HOST } from './format'

const props = withDefaults(
  defineProps<{ tone?: 'paper' | 'ink'; tint?: string; label: string; seed?: number; year: number; cx?: number; cy?: number; compact?: boolean }>(),
  { tone: 'paper', tint: 'accent', seed: 1, cx: 820, cy: 330 },
)
const host = inject(WRAPPED_HOST, { active: ref(true), exporting: false })

const tintVar = computed(() => (props.tint === 'accent' ? 'var(--c-accent)' : `var(--c-sport-${props.tint})`))
const wash = computed(() => {
  const a = props.tone === 'ink' ? 0.34 : 0.2
  return `radial-gradient(1100px 900px at 88% 4%, rgb(${tintVar.value} / ${a}), transparent 68%), radial-gradient(900px 900px at -6% 104%, rgb(var(--c-accent) / ${props.tone === 'ink' ? 0.2 : 0.1}), transparent 70%)`
})
</script>

<template>
  <section
    class="wr-frame relative w-full h-full overflow-hidden font-sans"
    :class="[tone === 'ink' ? 'bg-ink text-bg' : 'bg-bg text-ink', host.active.value ? 'wr-on' : '', host.exporting ? 'wr-static' : '']"
  >
    <div class="absolute inset-0" :style="{ background: wash }" />
    <WrappedContours class="absolute inset-0 w-full h-full" :seed="seed" :cx="cx" :cy="cy" />
    <div class="relative w-full h-full flex justify-center">
      <div class="w-[1080px] h-full flex flex-col px-[84px]" :class="compact ? 'pt-[72px] pb-[64px]' : 'pt-[128px] pb-[132px]'">
        <header class="flex items-center gap-[22px] wr-in" style="--i: 0">
          <span class="w-[78px] h-[8px] rounded-full" :style="{ background: `rgb(${tintVar})` }" />
          <span class="font-mono text-[28px] font-semibold uppercase tracking-[0.22em]" :style="{ color: `rgb(${tintVar})` }">{{ label }}</span>
        </header>
        <div class="flex-1 min-h-0 flex flex-col justify-center" :class="compact ? 'py-[24px]' : 'py-[40px]'">
          <slot />
        </div>
        <footer class="flex items-center justify-between font-mono text-[24px] uppercase tracking-[0.2em] opacity-60 wr-in" style="--i: 9">
          <span class="flex items-center gap-[16px]">
            <span class="w-[44px] h-[44px] rounded-[12px] flex items-center justify-center font-display font-bold text-[18px] tracking-normal" :class="tone === 'ink' ? 'bg-bg text-ink' : 'bg-ink text-bg'">TP</span>
            TriPlan
          </span>
          <span>Season Wrapped {{ year }}</span>
        </footer>
      </div>
    </div>
  </section>
</template>

<style>
.wr-frame .wr-in {
  opacity: 0;
}
.wr-frame.wr-on .wr-in {
  animation: wr-rise 0.8s cubic-bezier(0.16, 1, 0.3, 1) both;
  animation-delay: calc(var(--i, 0) * 85ms + 60ms);
}
.wr-frame .wr-bar {
  transform-origin: left center;
  transform: scaleX(0);
}
.wr-frame.wr-on .wr-bar {
  animation: wr-grow 1.1s cubic-bezier(0.16, 1, 0.3, 1) both;
  animation-delay: calc(var(--i, 0) * 85ms + 260ms);
}
.wr-frame .wr-draw {
  stroke-dasharray: 1;
  stroke-dashoffset: 1;
}
.wr-frame.wr-on .wr-draw {
  animation: wr-draw 1.8s cubic-bezier(0.45, 0, 0.2, 1) both;
  animation-delay: calc(var(--i, 0) * 85ms + 200ms);
}
.wr-frame.wr-static .wr-in {
  opacity: 1;
  animation: none;
}
.wr-frame.wr-static .wr-bar {
  transform: none;
  animation: none;
}
.wr-frame.wr-static .wr-draw {
  stroke-dashoffset: 0;
  animation: none;
}
@keyframes wr-rise {
  from { opacity: 0; transform: translateY(44px); }
  to { opacity: 1; transform: translateY(0); }
}
@keyframes wr-grow {
  from { transform: scaleX(0); }
  to { transform: scaleX(1); }
}
@keyframes wr-draw {
  from { stroke-dashoffset: 1; }
  to { stroke-dashoffset: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .wr-frame .wr-in { opacity: 1; animation: none !important; }
  .wr-frame .wr-bar { transform: none; animation: none !important; }
  .wr-frame .wr-draw { stroke-dashoffset: 0; animation: none !important; }
}
</style>

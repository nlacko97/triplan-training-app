<script setup lang="ts">
/**
 * The story player. Phone: full-screen slides, tap or swipe to move, progress
 * ticks on top. Desktop: a centred 9:16 card with arrow keys. "See all" shows
 * every slide as a grid. Owners get the share sheet; public viewers a sign-up call.
 */
import type { ApiWrapped } from '~~/shared/schemas/wrapped'
import { buildSlides, STORY_H, STORY_W, SQUARE, type SlideCtx } from './format'
import { renderPng, shareOrDownload, type ExportSpec } from './export'

const props = defineProps<{ ctx: SlideCtx; owner?: ApiWrapped | null }>()
const emit = defineEmits<{ close: []; changed: [ApiWrapped] }>()

const slides = computed(() => buildSlides(props.ctx.data, props.ctx.story))
const cur = ref(0)
const dir = ref(1)
const grid = ref(false)
const sharing = ref(false)
const exportSpec = ref<ExportSpec | null>(null)
const exportEl = ref<HTMLElement | null>(null)
const busyImage = ref(false)
const toast = ref<string | null>(null)
const last = computed(() => slides.value.length - 1)
const isOutro = computed(() => cur.value === last.value)

function go(i: number) {
  const n = Math.max(0, Math.min(last.value, i))
  if (n === cur.value) return
  dir.value = n > cur.value ? 1 : -1
  cur.value = n
}
const next = () => go(cur.value + 1)
const prev = () => go(cur.value - 1)

function onKey(e: KeyboardEvent) {
  if (sharing.value) return
  if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'Enter') {
    e.preventDefault()
    next()
  } else if (e.key === 'ArrowLeft') {
    e.preventDefault()
    prev()
  } else if (e.key === 'Escape') {
    if (grid.value) grid.value = false
    else emit('close')
  } else if (e.key === 'g') grid.value = !grid.value
}
onMounted(() => {
  window.addEventListener('keydown', onKey)
  document.documentElement.classList.add('overflow-hidden')
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  document.documentElement.classList.remove('overflow-hidden')
})

// Tap left 30% = back, elsewhere = forward; a horizontal swipe also moves.
let down: { x: number; y: number; t: number } | null = null
function onDown(e: PointerEvent) {
  down = { x: e.clientX, y: e.clientY, t: Date.now() }
}
function onUp(e: PointerEvent) {
  if (!down) return
  const dx = e.clientX - down.x
  const dy = e.clientY - down.y
  const el = e.currentTarget as HTMLElement
  const rect = el.getBoundingClientRect()
  if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.3) {
    if (dx < 0) next()
    else prev()
  } else if (Math.abs(dx) < 12 && Math.abs(dy) < 12) {
    if ((e.clientX - rect.left) / rect.width < 0.3) prev()
    else next()
  }
  down = null
}

async function exportImage(spec: ExportSpec | 'current') {
  const s: ExportSpec = spec === 'current' ? { kind: 'slide', index: cur.value } : spec
  busyImage.value = true
  try {
    exportSpec.value = s
    await nextTick()
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    const node = exportEl.value
    if (!node) throw new Error('not ready')
    const w = s.kind === 'summary' && s.format === 'square' ? SQUARE : STORY_W
    const h = s.kind === 'summary' && s.format === 'square' ? SQUARE : STORY_H
    const blob = await renderPng(node, w, h)
    const name = s.kind === 'summary' ? `triplan-wrapped-${props.ctx.data.year}-${s.format}.png` : `triplan-wrapped-${props.ctx.data.year}-${slides.value[s.index]!.kind}.png`
    const res = await shareOrDownload(blob, name, `${props.ctx.firstName}'s ${props.ctx.data.year} on TriPlan`)
    toast.value = res === 'downloaded' ? 'Image saved' : res === 'shared' ? 'Shared' : null
  } catch (e) {
    console.error('[wrapped] export failed', e)
    toast.value = 'Could not make the image'
  } finally {
    exportSpec.value = null
    busyImage.value = false
    if (toast.value) setTimeout(() => (toast.value = null), 2600)
  }
}
defineExpose({ exportImage, go })
</script>

<template>
  <div class="fixed inset-0 z-[60] bg-bg text-ink flex items-center justify-center overflow-hidden select-none" role="region" aria-roledescription="carousel" :aria-label="`${ctx.firstName}'s ${ctx.data.year} Wrapped`">
    <!-- desktop ambience -->
    <div class="hidden md:block absolute inset-0 pointer-events-none" aria-hidden="true" style="background: radial-gradient(900px 700px at 15% 10%, rgb(var(--c-accent) / 0.14), transparent 65%), radial-gradient(800px 700px at 90% 95%, rgb(var(--c-sport-swim) / 0.16), transparent 65%)" />

    <button v-if="cur > 0" type="button" class="hidden md:flex absolute left-[max(1rem,calc(50%-340px))] z-10 w-12 h-12 rounded-full border border-line bg-surface items-center justify-center hover:border-ink focus-coral" aria-label="Previous slide" @click="prev">
      <svg viewBox="0 0 24 24" class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m15 18-6-6 6-6" /></svg>
    </button>
    <button v-if="cur < last" type="button" class="hidden md:flex absolute right-[max(1rem,calc(50%-340px))] z-10 w-12 h-12 rounded-full border border-line bg-surface items-center justify-center hover:border-ink focus-coral" aria-label="Next slide" @click="next">
      <svg viewBox="0 0 24 24" class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m9 6 6 6-6 6" /></svg>
    </button>

    <div class="relative w-full h-full md:w-auto md:h-[min(94dvh,1180px)] md:aspect-[9/16] md:rounded-[36px] overflow-hidden md:shadow-hero md:border md:border-line bg-bg">
      <!-- slides -->
      <Transition :name="dir > 0 ? 'wr-fwd' : 'wr-back'">
        <div :key="cur" class="absolute inset-0" aria-live="polite">
          <WrappedStage>
            <WrappedHost :kind="slides[cur]!.kind" :ctx="ctx" :active="true" />
          </WrappedStage>
        </div>
      </Transition>

      <!-- gestures -->
      <div class="absolute inset-0 z-10 cursor-pointer touch-pan-y" @pointerdown="onDown" @pointerup="onUp" @pointercancel="down = null" />

      <!-- progress -->
      <div class="absolute top-0 inset-x-0 z-20 px-3 pt-[max(0.6rem,env(safe-area-inset-top))] pointer-events-none">
        <div class="flex gap-1 rounded-full bg-ink/55 backdrop-blur px-2 py-[7px]" role="tablist" aria-label="Slides">
          <button
            v-for="(s, i) in slides" :key="s.kind" type="button" role="tab" :aria-selected="i === cur" :aria-label="`${i + 1}: ${s.label}`"
            class="flex-1 h-[14px] -my-[5px] pointer-events-auto flex items-center focus-coral rounded-full" @click.stop="go(i)"
          >
            <span class="block w-full h-[3px] rounded-full transition-colors duration-300" :class="i <= cur ? 'bg-bg' : 'bg-bg/30'" />
          </button>
        </div>
      </div>

      <!-- controls -->
      <div class="absolute z-20 right-3 top-[calc(max(0.6rem,env(safe-area-inset-top))+2.4rem)] flex gap-2">
        <button v-if="owner" type="button" class="w-10 h-10 rounded-full bg-ink/65 text-bg backdrop-blur flex items-center justify-center focus-coral" aria-label="Share" @click.stop="sharing = true">
          <svg viewBox="0 0 24 24" class="w-[18px] h-[18px]" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3M7.5 7.5 12 3l4.5 4.5M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" /></svg>
        </button>
        <button type="button" class="w-10 h-10 rounded-full bg-ink/65 text-bg backdrop-blur flex items-center justify-center focus-coral" aria-label="See all slides" @click.stop="grid = true">
          <svg viewBox="0 0 24 24" class="w-[18px] h-[18px]" fill="currentColor"><rect x="3" y="3" width="8" height="8" rx="2" /><rect x="13" y="3" width="8" height="8" rx="2" /><rect x="3" y="13" width="8" height="8" rx="2" /><rect x="13" y="13" width="8" height="8" rx="2" /></svg>
        </button>
        <button v-if="!ctx.publicView" type="button" class="w-10 h-10 rounded-full bg-ink/65 text-bg backdrop-blur flex items-center justify-center focus-coral" aria-label="Close" @click.stop="emit('close')">
          <svg viewBox="0 0 24 24" class="w-[18px] h-[18px]" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M6 18 18 6" /></svg>
        </button>
      </div>

      <!-- outro actions -->
      <Transition name="wr-fade">
        <div v-if="isOutro" class="absolute z-20 inset-x-4 bottom-[max(1.4rem,env(safe-area-inset-bottom))] flex gap-2">
          <template v-if="owner">
            <button type="button" class="flex-1 h-12 rounded-full bg-accent text-white text-[12px] font-mono uppercase tracking-mono shadow-pop disabled:opacity-60 focus-coral" :disabled="busyImage" @click.stop="exportImage({ kind: 'summary', format: 'story' })">{{ busyImage ? 'Working…' : 'Share image' }}</button>
            <button type="button" class="flex-1 h-12 rounded-full bg-bg text-ink border border-line text-[12px] font-mono uppercase tracking-mono focus-coral" @click.stop="sharing = true">Link &amp; more</button>
          </template>
          <NuxtLink v-else to="/" class="flex-1 h-12 rounded-full bg-accent text-white text-[12px] font-mono uppercase tracking-mono shadow-pop flex items-center justify-center focus-coral">Build your own season</NuxtLink>
        </div>
      </Transition>

      <Transition name="wr-fade">
        <p v-if="toast" class="absolute z-30 left-1/2 -translate-x-1/2 bottom-24 px-4 py-2 rounded-full bg-ink text-bg text-[12px] font-mono" role="status">{{ toast }}</p>
      </Transition>
    </div>

    <!-- see all -->
    <div v-if="grid" class="absolute inset-0 z-40 bg-bg overflow-y-auto" role="dialog" aria-label="All slides">
      <div class="max-w-[1100px] mx-auto px-4 py-5">
        <div class="flex items-center justify-between mb-4">
          <h2 class="font-display font-extrabold text-[22px] tracking-tight">All slides</h2>
          <button type="button" class="h-10 px-4 rounded-full border border-line text-[11px] font-mono uppercase tracking-mono hover:border-ink focus-coral" @click="grid = false">Back</button>
        </div>
        <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          <button v-for="(s, i) in slides" :key="s.kind" type="button" class="text-left group focus-coral rounded-card-tight" @click="(go(i), (grid = false))">
            <span class="block aspect-[9/16] rounded-card-tight overflow-hidden border border-line group-hover:border-ink transition" :class="i === cur ? 'ring-2 ring-accent' : ''">
              <WrappedStage><WrappedHost :kind="s.kind" :ctx="ctx" :active="true" exporting /></WrappedStage>
            </span>
            <span class="block mt-1.5 text-[11px] font-mono uppercase tracking-mono text-mute">{{ i + 1 }} · {{ s.label }}</span>
          </button>
        </div>
      </div>
    </div>

    <WrappedSharePanel
      v-if="sharing && owner" :wrapped="owner" :busy-image="busyImage" :slide-label="slides[cur]!.label"
      @close="sharing = false" @changed="emit('changed', $event)" @image="exportImage"
    />

    <!-- off-screen render target for PNG export -->
    <div v-if="exportSpec" class="fixed top-0 pointer-events-none" style="left: -12000px" aria-hidden="true">
      <div ref="exportEl" :style="{ width: (exportSpec.kind === 'summary' && exportSpec.format === 'square' ? SQUARE : STORY_W) + 'px' }">
        <WrappedExportSurface :spec="exportSpec" :ctx="ctx" :slides="slides" />
      </div>
    </div>
  </div>
</template>

<style>
.wr-fwd-enter-active, .wr-fwd-leave-active, .wr-back-enter-active, .wr-back-leave-active { transition: opacity 0.38s ease, transform 0.5s cubic-bezier(0.16, 1, 0.3, 1); }
.wr-fwd-enter-from { opacity: 0; transform: translateX(7%); }
.wr-fwd-leave-to { opacity: 0; transform: translateX(-4%); }
.wr-back-enter-from { opacity: 0; transform: translateX(-7%); }
.wr-back-leave-to { opacity: 0; transform: translateX(4%); }
.wr-fade-enter-active, .wr-fade-leave-active { transition: opacity 0.3s ease; }
.wr-fade-enter-from, .wr-fade-leave-to { opacity: 0; }
@media (prefers-reduced-motion: reduce) {
  .wr-fwd-enter-active, .wr-fwd-leave-active, .wr-back-enter-active, .wr-back-leave-active { transition: opacity 0.15s ease; }
  .wr-fwd-enter-from, .wr-fwd-leave-to, .wr-back-enter-from, .wr-back-leave-to { transform: none; }
}
</style>

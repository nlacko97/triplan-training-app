<script setup lang="ts">
/**
 * The original Exhale's aurora: four slow colour blobs that breathe, blending
 * from `calm` to `hot` while `warm` is on (a rough night). Fills its
 * positioned parent; drawn at a third of the size and blurred. One still
 * frame with reduced motion.
 */
type RGB = [number, number, number]
const props = withDefaults(defineProps<{ warm?: boolean; calm?: RGB[]; hot?: RGB[]; ground?: string; strength?: number }>(), {
  warm: false,
  calm: () => [[47, 165, 138], [61, 127, 184], [88, 178, 120], [40, 90, 130]],
  hot: () => [[255, 84, 66], [232, 146, 56], [196, 58, 85], [150, 60, 40]],
  ground: '#0b0a09',
  strength: 1,
})
const canvas = ref<HTMLCanvasElement | null>(null)
let raf = 0
let onResize: (() => void) | undefined
onMounted(() => {
  const c = canvas.value
  if (!c) return
  const ctx = c.getContext('2d')!
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  onResize = () => {
    c.width = Math.max(1, Math.round(c.clientWidth / 3))
    c.height = Math.max(1, Math.round(c.clientHeight / 3))
  }
  onResize()
  window.addEventListener('resize', onResize)
  const blobs = [
    { x: 0.2, y: 0.3, r: 0.55, sx: 0.07, sy: 0.05 },
    { x: 0.75, y: 0.25, r: 0.5, sx: 0.05, sy: 0.08 },
    { x: 0.55, y: 0.8, r: 0.6, sx: 0.06, sy: 0.04 },
    { x: 0.1, y: 0.85, r: 0.45, sx: 0.04, sy: 0.07 },
  ]
  let mix = props.warm ? 1 : 0
  let phase = 0
  let prev = performance.now()
  const frame = (now: number) => {
    const dt = Math.min(64, now - prev) / 1000
    prev = now
    mix += ((props.warm ? 1 : 0) - mix) * Math.min(1, dt * 1.2)
    phase += dt * (2 * Math.PI) * (0.1 + mix * 0.17)
    const breath = 0.5 + 0.5 * Math.sin(phase)
    const t = now / 1000
    ctx.globalCompositeOperation = 'source-over'
    ctx.fillStyle = props.ground
    ctx.fillRect(0, 0, c.width, c.height)
    ctx.globalCompositeOperation = 'lighter'
    blobs.forEach((b, i) => {
      const from = props.calm[i % props.calm.length]!
      const to = props.hot[i % props.hot.length]!
      const col = from.map((v, k) => Math.round(v + (to[k]! - v) * mix))
      const x = (b.x + Math.sin(t * b.sx + i) * 0.12) * c.width
      const y = (b.y + Math.cos(t * b.sy + i * 2) * 0.1) * c.height
      const r = b.r * Math.max(c.width, c.height) * (0.75 + breath * 0.3)
      const g = ctx.createRadialGradient(x, y, 0, x, y, r)
      g.addColorStop(0, `rgba(${col.join(',')},${(0.22 + breath * 0.12) * props.strength})`)
      g.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, c.width, c.height)
    })
    if (!reduce) raf = requestAnimationFrame(frame)
  }
  frame(performance.now())
})
onBeforeUnmount(() => {
  cancelAnimationFrame(raf)
  if (onResize) window.removeEventListener('resize', onResize)
})
</script>

<template>
  <div class="au" aria-hidden="true">
    <canvas ref="canvas" />
  </div>
</template>

<style scoped>
.au {
  position: absolute;
  inset: 0;
  z-index: 0;
  pointer-events: none;
}
.au::after {
  content: '';
  position: absolute;
  inset: auto 0 0;
  height: 200px;
  background: linear-gradient(transparent, var(--lo-bg, #0b0a09));
}
canvas {
  width: 100%;
  height: 100%;
  filter: blur(30px);
}
</style>

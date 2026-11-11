/**
 * Width of a chart's container in CSS px, for SVGs whose viewBox should match
 * the screen 1:1 (so 10px labels stay 10px on a phone). SSR and the first
 * client render use `fallback`; a ResizeObserver keeps it current.
 */
export function useChartWidth(el: Ref<HTMLElement | null>, fallback: number, min = 280, max = 1100) {
  const width = ref(fallback)
  let ro: ResizeObserver | null = null
  onMounted(() => {
    const update = () => {
      const w = el.value?.clientWidth
      if (w && w > 0) width.value = Math.round(Math.max(min, Math.min(max, w)))
    }
    update()
    if (typeof ResizeObserver !== 'undefined' && el.value) {
      ro = new ResizeObserver(update)
      ro.observe(el.value)
    }
  })
  onBeforeUnmount(() => ro?.disconnect())
  return width
}

<script setup lang="ts">
/**
 * Route map for the analysis canvas. MapLibre + OpenFreeMap no-key vector tiles
 * (light or dark to match the theme), the route painted by one metric on a
 * neutral→metric-colour sequential ramp, a replay dot (and ghost dot) placed
 * by `progress` — the fraction of route LENGTH covered — and the selected lap
 * highlighted. Clicking near the route seeks there.
 *
 * Colours come from the design tokens at runtime (getComputedStyle), so the
 * map follows light/dark mode like the rest of the page.
 */
import 'maplibre-gl/dist/maplibre-gl.css'
import { cumulativeLength } from '~~/server/services/replay/similarity'

export type MapMetric = { key: string; label: string; series: (number | null)[]; color: string; invert?: boolean; format: (v: number) => string }

const props = defineProps<{
  latlng: [number, number][]
  metrics: MapMetric[]
  progress: number | null
  ghostProgress?: number | null
  /** Highlighted lap as a [start, end] progress range. */
  lap?: { start: number; end: number } | null
  follow?: boolean
}>()

const emit = defineEmits<{ seek: [progress: number] }>()

const container = ref<HTMLElement | null>(null)
const failed = ref(false)
const selected = ref<string>(props.metrics[0]?.key ?? '')
const active = computed(() => props.metrics.find((m) => m.key === selected.value) ?? props.metrics[0] ?? null)

/* eslint-disable @typescript-eslint/no-explicit-any */
let map: any = null
let maplibre: any = null
let marker: any = null
let ghostMarker: any = null
/* eslint-enable @typescript-eslint/no-explicit-any */
let ready = false

// ── colours from tokens ────────────────────────────────────────────────
type RGB = [number, number, number]
function resolve(color: string): RGB {
  if (typeof document === 'undefined') return [128, 128, 128]
  const probe = document.createElement('span')
  probe.style.color = color
  probe.style.display = 'none'
  document.body.appendChild(probe)
  const c = getComputedStyle(probe).color
  probe.remove()
  const m = c.match(/[\d.]+/g)
  return m && m.length >= 3 ? [Number(m[0]), Number(m[1]), Number(m[2])] : [128, 128, 128]
}
function rgb(c: RGB): string {
  return `rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})`
}
function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}

function isDark(): boolean {
  const bg = resolve('var(--bg)')
  return bg[0] + bg[1] + bg[2] < 300
}

function stats(series: (number | null)[]) {
  const v = series.filter((x): x is number => x != null && Number.isFinite(x) && x > 0).sort((a, b) => a - b)
  if (!v.length) return { lo: 0, hi: 1 }
  const lo = v[Math.floor(v.length * 0.05)]!
  const hi = v[Math.floor(v.length * 0.95)]!
  return { lo, hi: hi > lo ? hi : lo + 1 }
}

function routeGeoJSON() {
  const pts = props.latlng
  const m = active.value
  const features: unknown[] = []
  if (!m) {
    features.push({ type: 'Feature', properties: { color: rgb(resolve('var(--ink)')) }, geometry: { type: 'LineString', coordinates: pts.map(([a, b]) => [b, a]) } })
    return { type: 'FeatureCollection', features }
  }
  const lowC = resolve('var(--mute-2)')
  const highC = resolve(m.color)
  const { lo, hi } = stats(m.series)
  const n = pts.length
  const len = m.series.length
  // Group consecutive segments with the same colour bucket → far fewer features.
  const BUCKETS = 12
  let cur: number[][] = []
  let curB = -1
  const flush = () => {
    if (cur.length >= 2) {
      const t = curB / (BUCKETS - 1)
      features.push({ type: 'Feature', properties: { color: rgb(mix(lowC, highC, 0.15 + 0.85 * t)) }, geometry: { type: 'LineString', coordinates: cur } })
    }
  }
  for (let i = 0; i < n; i++) {
    const v = m.series[Math.min(len - 1, Math.round((i / Math.max(1, n - 1)) * (len - 1)))]
    let t = v == null ? 0 : (v - lo) / (hi - lo)
    if (m.invert) t = 1 - t
    const b = Math.max(0, Math.min(BUCKETS - 1, Math.round(t * (BUCKETS - 1))))
    const p = [pts[i]![1], pts[i]![0]]
    if (curB === -1) {
      curB = b
      cur = [p]
      continue
    }
    cur.push(p)
    if (b !== curB) {
      flush()
      cur = [p]
      curB = b
    }
  }
  flush()
  return { type: 'FeatureCollection', features }
}

// ── progress ↔ position ────────────────────────────────────────────────
const cum = computed(() => cumulativeLength(props.latlng))
const total = computed(() => cum.value[cum.value.length - 1] || 1)

function pointAt(progress: number): [number, number] | null {
  const pts = props.latlng
  if (!pts.length) return null
  const target = Math.max(0, Math.min(1, progress)) * total.value
  let lo = 0
  let hi = cum.value.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (cum.value[mid]! < target) lo = mid + 1
    else hi = mid
  }
  if (lo === 0) return pts[0]!
  const a = pts[lo - 1]!
  const b = pts[lo]!
  const seg = cum.value[lo]! - cum.value[lo - 1]!
  const f = seg > 0 ? (target - cum.value[lo - 1]!) / seg : 0
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]
}

function lapCoords(): number[][] {
  const l = props.lap
  if (!l) return []
  const s = l.start * total.value
  const e = l.end * total.value
  const out: number[][] = []
  const a = pointAt(l.start)
  if (a) out.push([a[1], a[0]])
  props.latlng.forEach((p, i) => {
    if (cum.value[i]! > s && cum.value[i]! < e) out.push([p[1], p[0]])
  })
  const b = pointAt(l.end)
  if (b) out.push([b[1], b[0]])
  return out
}

/* eslint-disable-next-line @typescript-eslint/no-explicit-any */
function place(current: any, progress: number | null | undefined, cls: string, text?: string) {
  if (progress == null) {
    if (current) current.getElement().style.opacity = '0'
    return current
  }
  const p = pointAt(progress)
  if (!p) return current
  if (!current) {
    const el = document.createElement('div')
    el.className = cls
    if (text) el.textContent = text
    return new maplibre.Marker({ element: el }).setLngLat([p[1], p[0]]).addTo(map)
  }
  current.setLngLat([p[1], p[0]])
  current.getElement().style.opacity = '1'
  return current
}

function updateMarkers() {
  if (!ready) return
  ghostMarker = place(ghostMarker, props.ghostProgress, 'tp-map-ghost', 'G')
  marker = place(marker, props.progress, 'tp-map-dot')
  if (props.follow && props.progress != null) {
    const p = pointAt(props.progress)
    if (p && !map.getBounds().contains([p[1], p[0]])) map.easeTo({ center: [p[1], p[0]], duration: 400 })
  }
}

function boundsOf(coords: number[][]): [[number, number], [number, number]] | null {
  if (coords.length < 2) return null
  const xs = coords.map((c) => c[0]!)
  const ys = coords.map((c) => c[1]!)
  return [[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]]
}

function updateLap(fit = false) {
  if (!ready) return
  const coords = lapCoords()
  map.getSource('lap')?.setData({
    type: 'FeatureCollection',
    features: coords.length >= 2 ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } }] : [],
  })
  if (fit) {
    const b = boundsOf(coords.length >= 2 ? coords : props.latlng.map((p) => [p[1], p[0]]))
    if (b) map.fitBounds(b, { padding: 40, duration: 500, maxZoom: 16 })
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function onClick(e: any) {
  let best = -1
  let bestD = Infinity
  props.latlng.forEach((p, i) => {
    const sp = map.project([p[1], p[0]])
    const d = (sp.x - e.point.x) ** 2 + (sp.y - e.point.y) ** 2
    if (d < bestD) {
      bestD = d
      best = i
    }
  })
  if (best >= 0 && bestD <= 28 * 28) emit('seek', cum.value[best]! / total.value)
}

// OpenFreeMap: free, no API key, OSM vector tiles. Positron (light) / dark
// keep the basemap quiet so the metric-painted route carries the colour.
function styleUrl(dark: boolean) {
  return `https://tiles.openfreemap.org/styles/${dark ? 'dark' : 'positron'}`
}

onMounted(async () => {
  if (!container.value || props.latlng.length < 2) return
  try {
    maplibre = (await import('maplibre-gl')).default
  } catch {
    failed.value = true
    return
  }
  const dark = isDark()
  const b = boundsOf(props.latlng.map((p) => [p[1], p[0]]))!
  map = new maplibre.Map({
    container: container.value,
    style: styleUrl(dark),
    bounds: b,
    fitBoundsOptions: { padding: 32 },
    attributionControl: { compact: true },
    dragRotate: false,
    pitchWithRotate: false,
    cooperativeGestures: true,
  })
  map.addControl(new maplibre.NavigationControl({ showCompass: false }), 'top-right')
  map.on('load', () => {
    const ink = rgb(resolve('var(--ink)'))
    const surface = rgb(resolve('var(--surface)'))
    map.addSource('route', { type: 'geojson', data: routeGeoJSON() })
    map.addSource('lap', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
    map.addLayer({ id: 'route-casing', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': surface, 'line-width': 6.5, 'line-opacity': 0.95 } })
    map.addLayer({ id: 'route', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 3.5 } })
    map.addLayer({ id: 'lap-line', type: 'line', source: 'lap', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ink, 'line-width': 5 } })
    const pin = (cls: string) => {
      const el = document.createElement('div')
      el.className = cls
      return el
    }
    const s = props.latlng[0]!
    const e = props.latlng[props.latlng.length - 1]!
    new maplibre.Marker({ element: pin('tp-map-start') }).setLngLat([s[1], s[0]]).addTo(map)
    new maplibre.Marker({ element: pin('tp-map-end') }).setLngLat([e[1], e[0]]).addTo(map)
    map.on('click', onClick)
    ready = true
    updateLap()
    updateMarkers()
  })
})

watch(selected, () => {
  if (ready) map.getSource('route')?.setData(routeGeoJSON())
})
watch(() => [props.progress, props.ghostProgress], updateMarkers)
watch(() => props.lap, () => updateLap(true))
onBeforeUnmount(() => map?.remove())

const legend = computed(() => {
  const m = active.value
  if (!m) return null
  const { lo, hi } = stats(m.series)
  return m.invert ? { lo: m.format(hi), hi: m.format(lo), color: m.color } : { lo: m.format(lo), hi: m.format(hi), color: m.color }
})
</script>

<template>
  <div class="relative h-full min-h-[240px] overflow-hidden rounded-card-tight border border-line bg-bg">
    <div ref="container" class="!absolute inset-0" role="region" aria-label="Route map — click the route to move the replay there" />
    <div v-if="metrics.length > 1" class="absolute top-2.5 left-2.5 z-10 inline-flex rounded-full border border-line bg-card/95 p-0.5 shadow-soft backdrop-blur" role="group" aria-label="Colour route by">
      <button
        v-for="m in metrics"
        :key="m.key"
        type="button"
        class="rounded-full px-2.5 py-1 text-[11px] font-mono uppercase tracking-mono transition"
        :class="selected === m.key ? 'bg-ink text-bg' : 'text-mute hover:text-ink'"
        :aria-pressed="selected === m.key"
        @click="selected = m.key"
      >
        {{ m.label }}
      </button>
    </div>
    <div v-if="legend" class="absolute bottom-2.5 left-2.5 z-10 flex items-center gap-2 rounded-full border border-line bg-card/95 px-3 py-1.5 shadow-soft backdrop-blur" aria-hidden="true">
      <span class="text-[11px] font-mono text-mute tnum">{{ legend.lo }}</span>
      <span class="h-1.5 w-16 rounded-full" :style="{ background: `linear-gradient(90deg, var(--mute-2), ${legend.color})` }" />
      <span class="text-[11px] font-mono text-mute tnum">{{ legend.hi }}</span>
    </div>
    <div v-if="failed" class="absolute inset-0 flex items-center justify-center text-[12px] font-mono text-mute-2">Map failed to load</div>
  </div>
</template>

<style>
.tp-map-dot {
  z-index: 3;
  width: 16px;
  height: 16px;
  border-radius: 9999px;
  background: var(--accent);
  border: 3px solid var(--surface);
  box-shadow: 0 1px 6px rgb(0 0 0 / 0.35);
  transition: opacity 0.15s ease;
}
.tp-map-ghost {
  z-index: 2;
  width: 18px;
  height: 18px;
  border-radius: 9999px;
  background: var(--mute);
  color: var(--surface);
  border: 2px solid var(--surface);
  font: 700 9px/14px 'JetBrains Mono', ui-monospace, monospace;
  text-align: center;
  opacity: 0.9;
  transition: opacity 0.15s ease;
}
.tp-map-start,
.tp-map-end {
  width: 11px;
  height: 11px;
  border-radius: 9999px;
  border: 2px solid var(--surface);
  box-shadow: 0 1px 3px rgb(0 0 0 / 0.3);
}
.tp-map-start {
  background: var(--positive);
}
.tp-map-end {
  background: var(--ink);
}
.maplibregl-ctrl-attrib {
  font-size: 9px;
}
</style>

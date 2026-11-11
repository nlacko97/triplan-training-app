/**
 * A GPS track → a small, coordinate-free drawing of its shape for the
 * friends timeline: points resampled evenly along the distance, projected
 * (equirectangular, fine at route scale), then scaled into a box. Only the
 * shape leaves the server; no latitude, longitude, scale or orientation
 * reference does.
 */
export type LatLngPoint = [number, number]

export type RouteShape = {
  /** Box size; the longer side is 1000. */
  w: number
  h: number
  /** SVG path data in that box. */
  d: string
  start: [number, number]
  end: [number, number]
}

const R = 6371000

function stepM(a: LatLngPoint, b: LatLngPoint): number {
  const toRad = Math.PI / 180
  const x = (b[1] - a[1]) * toRad * Math.cos(((a[0] + b[0]) / 2) * toRad)
  const y = (b[0] - a[0]) * toRad
  return Math.sqrt(x * x + y * y) * R
}

/** Null when there's too little movement to draw (indoor, a few metres of drift). */
export function routeShape(latlngs: LatLngPoint[], samples = 160): RouteShape | null {
  const pts = latlngs.filter(
    (p) => Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180 && !(p[0] === 0 && p[1] === 0),
  )
  if (pts.length < 2) return null

  // Resample evenly by distance so dense stops don't dominate.
  const cum = [0]
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1]! + stepM(pts[i - 1]!, pts[i]!))
  const total = cum.at(-1)!
  if (total < 200) return null
  const out: LatLngPoint[] = []
  let j = 0
  for (let k = 0; k < samples; k++) {
    const target = (total * k) / (samples - 1)
    while (j < cum.length - 2 && cum[j + 1]! < target) j++
    const span = cum[j + 1]! - cum[j]! || 1
    const f = Math.min(1, Math.max(0, (target - cum[j]!) / span))
    const a = pts[j]!
    const b = pts[j + 1]!
    out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f])
  }

  const meanLat = (out.reduce((s, p) => s + p[0], 0) / out.length) * (Math.PI / 180)
  const xy = out.map(([la, lo]) => [lo * Math.cos(meanLat), -la] as [number, number])
  const xs = xy.map((p) => p[0])
  const ys = xy.map((p) => p[1])
  const minX = Math.min(...xs)
  const minY = Math.min(...ys)
  const spanX = Math.max(...xs) - minX
  const spanY = Math.max(...ys) - minY
  const span = Math.max(spanX, spanY) || 1
  const w = Math.max(1, Math.round((spanX / span) * 1000))
  const h = Math.max(1, Math.round((spanY / span) * 1000))
  const scaled = xy.map(([x, y]) => [Math.round(((x - minX) / span) * 1000), Math.round(((y - minY) / span) * 1000)] as [number, number])
  const d = scaled.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join('')
  return { w, h, d, start: scaled[0]!, end: scaled.at(-1)! }
}

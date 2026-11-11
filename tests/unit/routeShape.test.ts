import { describe, expect, it } from 'vitest'
import { routeShape } from '../../shared/routeShape'

describe('routeShape', () => {
  // ~1.1 km east, then ~1.1 km north, around Cluj.
  const line: [number, number][] = [
    ...Array.from({ length: 50 }, (_, i) => [46.77, 23.59 + i * 0.0003] as [number, number]),
    ...Array.from({ length: 50 }, (_, i) => [46.77 + i * 0.0002, 23.6047] as [number, number]),
  ]
  it('returns a box-scaled path with no coordinates in it', () => {
    const s = routeShape(line, 60)!
    expect(Math.max(s.w, s.h)).toBe(1000)
    expect(s.d.startsWith('M0 ')).toBe(true)
    expect(s.d).not.toMatch(/46\.|23\./)
    expect(s.start[1]).toBeGreaterThan(s.end[1]) // north is up
    expect(s.d.match(/[ML]/g)).toHaveLength(60)
  })
  it('is null for indoor drift or junk points', () => {
    expect(routeShape([[46.77, 23.59], [46.77001, 23.59001]])).toBeNull()
    expect(routeShape([[0, 0], [0, 0], [0, 0]])).toBeNull()
  })
})

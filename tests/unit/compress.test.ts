import { brotliDecompressSync, gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { bodyBytes, compressBytes, isCompressibleType, pickEncoding } from '../../server/services/http/compress'

describe('pickEncoding', () => {
  it('prefers brotli, falls back to gzip', () => {
    expect(pickEncoding('gzip, deflate, br, zstd')).toBe('br')
    expect(pickEncoding('gzip, deflate')).toBe('gzip')
    expect(pickEncoding('identity')).toBeNull()
    expect(pickEncoding(undefined)).toBeNull()
  })
  it('respects q=0', () => {
    expect(pickEncoding('br;q=0, gzip')).toBe('gzip')
    expect(pickEncoding('br;q=0, gzip;q=0.0')).toBeNull()
    expect(pickEncoding('br;q=0.5')).toBe('br')
  })
  it('does not match lookalike names', () => {
    expect(pickEncoding('x-gzip-ish, brotli')).toBeNull()
  })
})

describe('bodyBytes', () => {
  it('serialises like h3', () => {
    expect(bodyBytes('<p>hi</p>')?.defaultType).toMatch(/^text\/html/)
    expect(bodyBytes({ a: 1 })?.buf.toString()).toBe('{"a":1}')
    expect(bodyBytes([1, 2])?.defaultType).toBe('application/json')
  })
  it('skips streams, errors and class instances', () => {
    expect(bodyBytes(new Error('x'))).toBeNull()
    expect(bodyBytes(new ReadableStream())).toBeNull()
    expect(bodyBytes(new Date())).toBeNull()
  })
})

describe('compressBytes', () => {
  const text = Buffer.from(JSON.stringify(Array.from({ length: 200 }, (_, i) => ({ day: i, load: i * 3 }))))
  it('round-trips and shrinks', () => {
    const br = compressBytes(text, 'br')
    const gz = compressBytes(text, 'gzip')
    expect(brotliDecompressSync(br).equals(text)).toBe(true)
    expect(gunzipSync(gz).equals(text)).toBe(true)
    expect(br.byteLength).toBeLessThan(text.byteLength / 3)
  })
})

describe('isCompressibleType', () => {
  it('covers text, json, svg; not images or SSE', () => {
    expect(isCompressibleType('text/html; charset=utf-8')).toBe(true)
    expect(isCompressibleType('application/json')).toBe(true)
    expect(isCompressibleType('image/svg+xml')).toBe(true)
    expect(isCompressibleType('image/png')).toBe(false)
    expect(isCompressibleType('text/event-stream')).toBe(false)
  })
})

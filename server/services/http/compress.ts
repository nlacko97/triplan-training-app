import { brotliCompressSync, constants, gzipSync } from 'node:zlib'

/** Response bodies below this size aren't worth the CPU. */
export const MIN_COMPRESS_BYTES = 1024

const COMPRESSIBLE = /^(?:text\/|application\/(?:json|javascript|xml|manifest\+json|ld\+json)|image\/svg\+xml)/i

export type Encoding = 'br' | 'gzip'

/** Brotli if the client accepts it, else gzip, else nothing (q=0 means "not acceptable"). */
export function pickEncoding(acceptEncoding: string | undefined | null): Encoding | null {
  if (!acceptEncoding) return null
  const q = new Map<string, number>()
  for (const part of acceptEncoding.toLowerCase().split(',')) {
    const [name, ...params] = part.split(';').map(s => s.trim())
    if (!name) continue
    let weight = 1
    for (const p of params) {
      const m = /^q=([\d.]+)$/.exec(p)
      if (m) weight = Number(m[1])
    }
    q.set(name, weight)
  }
  if ((q.get('br') ?? 0) > 0) return 'br'
  if ((q.get('gzip') ?? 0) > 0) return 'gzip'
  return null
}

export function isCompressibleType(type: string | undefined | null): boolean {
  // Never buffer a server-sent event stream (the coach reply streams this way).
  return !!type && COMPRESSIBLE.test(type) && !/^text\/event-stream/i.test(type)
}

function isPlainJson(body: unknown): body is object {
  if (typeof body !== 'object' || body === null) return false
  if (Array.isArray(body)) return true
  const proto = Object.getPrototypeOf(body)
  return proto === Object.prototype || proto === null
}

/**
 * The bytes h3 would send for this body, and the content type it would default to.
 * null for bodies h3 streams or serialises specially (streams, Response, errors).
 */
export function bodyBytes(body: unknown): { buf: Buffer, defaultType?: string } | null {
  if (typeof body === 'string') return { buf: Buffer.from(body), defaultType: 'text/html; charset=utf-8' }
  if (Buffer.isBuffer(body)) return { buf: body }
  if (body instanceof Uint8Array) return { buf: Buffer.from(body.buffer, body.byteOffset, body.byteLength) }
  if (isPlainJson(body)) return { buf: Buffer.from(JSON.stringify(body)), defaultType: 'application/json' }
  return null
}

/** Brotli quality 4 costs about as much CPU as gzip -6 and is still smaller. */
export function compressBytes(buf: Buffer, encoding: Encoding): Buffer {
  return encoding === 'br'
    ? brotliCompressSync(buf, {
        params: {
          [constants.BROTLI_PARAM_QUALITY]: 4,
          [constants.BROTLI_PARAM_SIZE_HINT]: buf.byteLength,
        },
      })
    : gzipSync(buf, { level: 6 })
}

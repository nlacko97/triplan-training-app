import zlib from 'node:zlib'

/**
 * Minimal ZIP reader for Garmin's activity downloads (one .fit per archive).
 * Reads the central directory, so archives written with data descriptors
 * (sizes zeroed in the local header) work too. Stored and deflated entries only.
 */
export function unzipEntries(buf: Buffer): Array<{ name: string; data: Buffer }> {
  const EOCD = 0x06054b50
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === EOCD) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('not a zip archive')
  const count = buf.readUInt16LE(eocd + 10)
  let p = buf.readUInt32LE(eocd + 16)
  const out: Array<{ name: string; data: Buffer }> = []
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('corrupt zip central directory')
    const method = buf.readUInt16LE(p + 10)
    const compressedSize = buf.readUInt32LE(p + 20)
    const nameLen = buf.readUInt16LE(p + 28)
    const extraLen = buf.readUInt16LE(p + 30)
    const commentLen = buf.readUInt16LE(p + 32)
    const localOffset = buf.readUInt32LE(p + 42)
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8')
    const localNameLen = buf.readUInt16LE(localOffset + 26)
    const localExtraLen = buf.readUInt16LE(localOffset + 28)
    const start = localOffset + 30 + localNameLen + localExtraLen
    const raw = buf.subarray(start, start + compressedSize)
    if (method === 0) out.push({ name, data: Buffer.from(raw) })
    else if (method === 8) out.push({ name, data: zlib.inflateRawSync(raw) })
    else throw new Error(`unsupported zip compression method ${method}`)
    p += 46 + nameLen + extraLen + commentLen
  }
  return out
}

export function isZip(buf: Buffer): boolean {
  return buf.length > 4 && buf.readUInt32LE(0) === 0x04034b50
}

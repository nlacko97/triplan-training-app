import {
  MIN_COMPRESS_BYTES,
  bodyBytes,
  compressBytes,
  isCompressibleType,
  pickEncoding,
} from '../services/http/compress'

/**
 * Compresses dynamic responses (server-rendered HTML, API JSON).
 *
 * Nitro's node server sends them uncompressed and the host (Northflank) doesn't
 * compress either, so phones downloaded every page and payload at full size.
 * Static files are precompressed at build time (`nitro.compressPublicAssets`) and
 * already carry a content-encoding, so they pass through. So do streams (coach
 * SSE), errors and HEAD requests.
 */
export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('beforeResponse', (event, response) => {
    if (response.body == null || event.method === 'HEAD') return
    const res = event.node.res
    if (res.headersSent || res.getHeader('content-encoding')) return
    if (res.statusCode < 200 || res.statusCode === 204 || res.statusCode === 304) return

    const encoding = pickEncoding(getRequestHeader(event, 'accept-encoding'))
    if (!encoding) return

    const bytes = bodyBytes(response.body)
    if (!bytes) return
    const type = (res.getHeader('content-type') as string | undefined) ?? bytes.defaultType
    if (!isCompressibleType(type) || bytes.buf.byteLength < MIN_COMPRESS_BYTES) return

    const out = compressBytes(bytes.buf, encoding)
    res.setHeader('content-type', type!)
    res.setHeader('content-encoding', encoding)
    res.setHeader('content-length', out.byteLength)
    const vary = res.getHeader('vary')
    if (!vary) res.setHeader('vary', 'Accept-Encoding')
    else if (!/accept-encoding/i.test(String(vary))) res.setHeader('vary', `${vary}, Accept-Encoding`)
    response.body = out
  })
})

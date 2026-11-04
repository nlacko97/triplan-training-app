import { eq } from 'drizzle-orm'
import { requireAuth } from '../../utils/require-auth'
import { useDb, schema } from '../../db/client'

// The browser downsizes to a ~160 px WebP before upload (a few KB). The server
// only checks that what arrives really is a small image, then stores the data
// URL on `user.image` so every page gets it with the session and needs no file
// storage.
const MAX_DATA_URL_CHARS = 28_000
const PREFIX = /^data:image\/(webp|jpeg);base64,/

export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const body = await readBody<{ image?: unknown }>(event)
  const image = body?.image

  if (image === null) {
    await useDb().update(schema.user).set({ image: null, updatedAt: new Date() }).where(eq(schema.user.id, user.id))
    return { image: null }
  }
  if (typeof image !== 'string' || !PREFIX.test(image) || image.length > MAX_DATA_URL_CHARS) {
    throw createError({ statusCode: 400, statusMessage: 'Send a small WebP or JPEG picture.' })
  }
  const bytes = Buffer.from(image.slice(image.indexOf(',') + 1), 'base64')
  const isWebp = bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP'
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8
  if (!isWebp && !isJpeg) throw createError({ statusCode: 400, statusMessage: 'That is not an image.' })

  await useDb().update(schema.user).set({ image, updatedAt: new Date() }).where(eq(schema.user.id, user.id))
  return { image }
})

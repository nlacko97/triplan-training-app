import { readFile, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { requireAdmin } from '../../../utils/require-admin'

// Where the analyze-training skill writes its reports. Override with
// ANALYSES_DIR (absolute, or relative to the server's cwd) in deployments
// where tmp/ isn't the right place.
const ANALYSES_DIR = resolve(process.cwd(), process.env.ANALYSES_DIR || join('tmp', 'analyses'))
const VALID_NAME = /^[A-Za-z0-9._-]+\.md$/

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const name = getRouterParam(event, 'name') ?? ''
  if (!VALID_NAME.test(name)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid filename' })
  }
  const path = join(ANALYSES_DIR, name)
  try {
    const [content, s] = await Promise.all([readFile(path, 'utf8'), stat(path)])
    return { name, content, size: s.size, mtime: s.mtime.toISOString() }
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      throw createError({ statusCode: 404, statusMessage: 'Report not found' })
    }
    throw err
  }
})

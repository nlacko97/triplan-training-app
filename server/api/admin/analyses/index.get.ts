import { readdir, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { requireAdmin } from '../../../utils/require-admin'

// Where the analyze-training skill writes its reports. Override with
// ANALYSES_DIR (absolute, or relative to the server's cwd) in deployments
// where tmp/ isn't the right place.
const ANALYSES_DIR = resolve(process.cwd(), process.env.ANALYSES_DIR || join('tmp', 'analyses'))

export default defineEventHandler(async (event) => {
  requireAdmin(event)

  let entries: string[]
  try {
    entries = await readdir(ANALYSES_DIR)
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { items: [] }
    throw err
  }

  const mdFiles = entries.filter((f) => f.endsWith('.md'))
  const items = await Promise.all(
    mdFiles.map(async (name) => {
      const s = await stat(join(ANALYSES_DIR, name))
      return { name, size: s.size, mtime: s.mtime.toISOString() }
    }),
  )
  items.sort((a, b) => b.mtime.localeCompare(a.mtime))
  return { items }
})

import fs from 'node:fs'
import path from 'node:path'
import type { LearnFile } from './build'

/** content/learn read straight from disk, for the unit tests and scripts (the API uses Nitro server assets). */
export const LEARN_CONTENT_DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../../content/learn')

export function readLearnFiles(dir = LEARN_CONTENT_DIR): LearnFile[] {
  const out: LearnFile[] = []
  const walk = (rel: string) => {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const p = rel ? `${rel}/${e.name}` : e.name
      if (e.isDirectory()) walk(p)
      else if (e.name.endsWith('.md') || e.name.endsWith('.yaml')) out.push({ path: p, src: fs.readFileSync(path.join(dir, p), 'utf8') })
    }
  }
  walk('')
  return out
}

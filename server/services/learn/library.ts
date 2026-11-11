import { buildLibraryInput, type LearnFile } from './build'
import type { LearnLibraryInput } from '../../../shared/learn/check'

/**
 * The Learn library as the API sees it: content/learn, mounted as the Nitro
 * server asset `assets:learn` (nuxt.config). Storage keys use ':' for '/'.
 * Dev re-reads on every call so edited articles show on refresh; production
 * builds once (the assets are bundled and never change).
 */
let cached: Promise<LearnLibraryInput> | null = null

async function load(): Promise<LearnLibraryInput> {
  const storage = useStorage('assets:learn')
  const keys = (await storage.getKeys()).filter((k) => k.endsWith('.md') || k.endsWith('.yaml'))
  const files: LearnFile[] = await Promise.all(
    keys.map(async (k) => {
      // Raw: getItem would destr-parse the text.
      const raw: unknown = await storage.getItemRaw(k)
      const src = typeof raw === 'string' ? raw : raw instanceof Uint8Array ? new TextDecoder().decode(raw) : String(raw ?? '')
      return { path: k.replace(/:/g, '/'), src }
    }),
  )
  return buildLibraryInput(files)
}

/**
 * Library for code that also runs outside Nitro (coach tools under tsx/vitest,
 * coach-eval): Nitro server assets when available, the files on disk otherwise.
 */
export async function getLearnLibrary(): Promise<LearnLibraryInput> {
  if (typeof useStorage === 'function') return loadLearnLibrary()
  const { readLearnFiles } = await import('./disk')
  return buildLibraryInput(readLearnFiles())
}

export function loadLearnLibrary(): Promise<LearnLibraryInput> {
  if (import.meta.dev) return load()
  cached ??= load().catch((e) => {
    cached = null
    throw e
  })
  return cached
}

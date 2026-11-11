import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readLearnFiles } from '../../server/services/learn/disk'
import { buildIndex, buildLibraryInput } from '../../server/services/learn/build'

/** Every hard-coded "Why?" link in the app points at a published article. */
function vueFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    return statSync(p).isDirectory() ? vueFiles(p) : p.endsWith('.vue') ? [p] : []
  })
}

describe('Learn "Why?" links', () => {
  const published = new Set(buildIndex(buildLibraryInput(readLearnFiles())).articles.map((a) => a.slug))
  const found: Array<{ file: string; slug: string }> = []
  for (const file of vueFiles('app')) {
    const src = readFileSync(file, 'utf8')
    for (const m of src.matchAll(/<LearnWhy[^>]*\sslug="([a-z0-9-]+)"/g)) found.push({ file, slug: m[1]! })
    for (const m of src.matchAll(/<ActivityInsightCard[^>]*\swhy="([a-z0-9-]+)"/g)) found.push({ file, slug: m[1]! })
    // Slug maps inside scripts (Hero's verdict, Technique rows).
    for (const block of src.matchAll(/(?:WHY[A-Z_]*|verdictWhy)[\s\S]{0,600}?(?:\}|\})\)?\n/g)) {
      for (const m of block[0].matchAll(/'([a-z0-9]+(?:-[a-z0-9]+)+|pacing|readiness)'/g)) found.push({ file, slug: m[1]! })
    }
  }

  it('finds the links', () => {
    expect(found.length).toBeGreaterThan(10)
  })

  it.each(found.map((f) => [f.slug, f.file]))('%s (%s) is published', (slug) => {
    expect(published.has(slug)).toBe(true)
  })
})

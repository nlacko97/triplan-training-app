import { describe, expect, it } from 'vitest'
import { readLearnFiles } from '../../server/services/learn/disk'
import { buildLibraryInput } from '../../server/services/learn/build'
import { robotsTxt, sitemapEntries, sitemapXml } from '../../server/services/learn/sitemap'

const lib = buildLibraryInput(readLearnFiles())
const published = lib.articles.map((a) => a.article.frontMatter).filter((fm) => fm?.status === 'published')

describe('Learn sitemap and robots.txt', () => {
  const entries = sitemapEntries(lib, 'https://triplan.example/')

  it('lists every published article once, with its lastReviewed date', () => {
    for (const fm of published) {
      const hits = entries.filter((e) => e.loc === `https://triplan.example/learn/${fm!.slug}`)
      expect(hits).toHaveLength(1)
      expect(hits[0]!.lastmod).toBe(fm!.lastReviewed)
    }
  })

  it('lists the hub, glossary, legal pages and only topics that have articles', () => {
    const locs = entries.map((e) => e.loc)
    expect(locs).toContain('https://triplan.example/learn')
    expect(locs).toContain('https://triplan.example/learn/glossary')
    expect(locs).toContain('https://triplan.example/privacy')
    const topics = locs.filter((l) => l.includes('/learn/topic/'))
    for (const t of topics) expect(published.some((fm) => t.endsWith(`/topic/${fm!.section}`))).toBe(true)
    expect(new Set(locs).size).toBe(locs.length)
  })

  it('never lists app pages or private share links', () => {
    for (const e of entries) expect(e.loc).toMatch(/^https:\/\/triplan\.example\/(learn|privacy|terms)/)
  })

  it('renders valid-looking XML and a robots.txt that points at it', () => {
    const xml = sitemapXml(entries)
    expect(xml.startsWith('<?xml')).toBe(true)
    expect((xml.match(/<url>/g) ?? []).length).toBe(entries.length)
    const robots = robotsTxt('https://triplan.example/')
    expect(robots).toContain('Allow: /learn')
    expect(robots).toContain('Disallow: /')
    expect(robots).toContain('Sitemap: https://triplan.example/sitemap.xml')
  })
})

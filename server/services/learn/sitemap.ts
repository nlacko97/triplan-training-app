import type { LearnLibraryInput } from '../../../shared/learn/check'
import { LEARN_SECTIONS } from '../../../shared/learn/schema'

/**
 * The public pages search engines may index: the Learn hub, every published
 * article, every topic page, the glossary, and the legal pages. Everything
 * else is signed-in app or private share links and stays out (robots.txt).
 * Pure, so it's unit-tested without Nitro.
 */
export type SitemapEntry = { loc: string; lastmod?: string }

export function sitemapEntries(lib: LearnLibraryInput, appUrl: string): SitemapEntry[] {
  const base = appUrl.replace(/\/+$/, '')
  const articles = lib.articles
    .map((a) => a.article.frontMatter)
    .filter((fm): fm is NonNullable<typeof fm> => !!fm && fm.status === 'published')
    .sort((a, b) => a.slug.localeCompare(b.slug))
  const newest = articles.reduce((m, a) => (a.lastReviewed > m ? a.lastReviewed : m), '')
  const sections = LEARN_SECTIONS.filter((s) => articles.some((a) => a.section === s.id))
  return [
    { loc: `${base}/learn`, lastmod: newest || undefined },
    ...sections.map((s) => ({
      loc: `${base}/learn/topic/${s.id}`,
      lastmod: articles.filter((a) => a.section === s.id).reduce((m, a) => (a.lastReviewed > m ? a.lastReviewed : m), ''),
    })),
    ...articles.map((a) => ({ loc: `${base}/learn/${a.slug}`, lastmod: a.lastReviewed })),
    { loc: `${base}/learn/glossary` },
    { loc: `${base}/privacy` },
    { loc: `${base}/terms` },
  ]
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function sitemapXml(entries: SitemapEntry[]): string {
  const urls = entries.map((e) => `  <url><loc>${esc(e.loc)}</loc>${e.lastmod ? `<lastmod>${e.lastmod}</lastmod>` : ''}</url>`).join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`
}

/** Index only the public pages; the app itself is behind sign-in. */
export function robotsTxt(appUrl: string): string {
  const base = appUrl.replace(/\/+$/, '')
  return ['User-agent: *', 'Allow: /learn', 'Allow: /privacy', 'Allow: /terms', 'Disallow: /', '', `Sitemap: ${base}/sitemap.xml`, ''].join('\n')
}

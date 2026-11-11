import { loadLearnLibrary } from '../services/learn/library'
import { sitemapEntries, sitemapXml } from '../services/learn/sitemap'

/** Public sitemap: Learn hub, topics, articles, glossary and legal pages. */
export default defineEventHandler(async (event) => {
  const { appUrl } = useRuntimeConfig(event).public
  setHeader(event, 'content-type', 'application/xml; charset=utf-8')
  setHeader(event, 'cache-control', 'public, max-age=3600')
  return sitemapXml(sitemapEntries(await loadLearnLibrary(), appUrl))
})

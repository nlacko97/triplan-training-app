import { robotsTxt } from '../services/learn/sitemap'

/** Search engines may index the public Learn and legal pages only. */
export default defineEventHandler((event) => {
  const { appUrl } = useRuntimeConfig(event).public
  setHeader(event, 'content-type', 'text/plain; charset=utf-8')
  setHeader(event, 'cache-control', 'public, max-age=3600')
  return robotsTxt(appUrl)
})

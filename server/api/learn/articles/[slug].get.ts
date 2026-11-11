import { loadLearnLibrary } from '../../../services/learn/library'
import { buildArticle } from '../../../services/learn/build'

/** One rendered Learn article. Public: no personal data here; "In your data" loads separately for the owner. */
export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug') ?? ''
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const article = buildArticle(await loadLearnLibrary(), slug)
  if (!article) throw createError({ statusCode: 404, statusMessage: 'Article not found' })
  return article
})

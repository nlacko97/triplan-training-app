import { z } from 'zod/v4'
import { defineTool } from '../types'
import { compact } from '../format'
import { getLearnLibrary } from '../../learn/library'
import { buildIndex } from '../../learn/build'
import { searchLearn } from '../../../../shared/learn/search'
import { EXPLAINER_GRADES, START_HERE_PATH, type EvidenceGrade } from '../../../../shared/learn/schema'

/**
 * Learn (the knowledge bank) for the coach: find the article that explains a
 * concept, so answers stay consistent with it and can link it. Returns slugs,
 * titles, TL;DRs and evidence grades only (no article bodies), well under 2k tokens.
 */
export const searchLearnTool = defineTool({
  name: 'search_learn',
  kind: 'read',
  description:
    "Search TriPlan's Learn articles (short, evidence-graded explainers of training science and of every metric the app shows: " +
    'CTL/ATL/TSB, training load, FTP, thresholds, HRV, readiness, sleep, fuelling, taper, pacing, illness, REDs and more). ' +
    'Returns matching articles (slug, title, one-sentence TL;DR, evidence grade A/B/C/debated; on metric explainers it grades how solid the number is, link) and glossary definitions. ' +
    'Use it when the athlete asks what a metric means or why something works, keep your answer consistent with the TL;DR, ' +
    'and link the article as /learn/<slug>. Without a query, lists the "Start here" path.',
  input: z.object({
    query: z.string().max(120).optional().describe('Keywords, e.g. "HRV trend", "carbs per hour", "taper", "form TSB".'),
    limit: z.number().int().min(1).max(8).optional().describe('Max articles (default 5).'),
  }),
  async handler(input) {
    const index = buildIndex(await getLearnLibrary())
    const link = (slug: string) => `/learn/${slug}`
    if (!input.query?.trim()) {
      return compact({
        startHere: START_HERE_PATH.map((s) => {
          const a = index.articles.find((x) => x.startHere === s.n)
          return a ? { slug: a.slug, title: a.title, tldr: a.tldr, url: link(a.slug) } : { title: s.title, status: 'not written yet' }
        }),
        articleCount: index.articles.length,
      })
    }
    const res = searchLearn(index.articles, input.query, input.limit ?? 5)
    return compact({
      query: input.query,
      articles: res.articles.map((a) => ({ slug: a.slug, title: a.title, tldr: a.tldr, evidence: a.gradeScale === 'explainer' ? `${a.evidence} (how solid the number is: ${EXPLAINER_GRADES[a.evidence as EvidenceGrade].short.toLowerCase()})` : a.evidence, url: link(a.slug) })),
      glossary: res.terms.map((t) => ({ term: t.term, definition: t.short, url: t.article ? link(t.article) : null })),
      note: res.articles.length ? null : 'No article matches; answer from your own knowledge and say no Learn article covers it yet.',
    })
  },
})

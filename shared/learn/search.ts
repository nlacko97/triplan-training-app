import type { ApiLearnArticleCard } from './schema'
import { GLOSSARY } from './glossary'

/**
 * Plain keyword search over Learn articles and the glossary (title, TL;DR,
 * metric keys and terms). Slug words and title words count most. Pure: the coach's search_learn tool and any UI can
 * share it. Scores: title words count most, then glossary terms, then TL;DR.
 */
const STOP = new Set(['the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'on', 'for', 'is', 'my', 'how', 'what', 'why', 'do', 'i', 'it', 'should', 'with', 'about', 'per'])

export function tokens(s: string): string[] {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9₂\s-]/g, ' ')
    .split(/[\s-]+/)
    .map((t) => t.replace(/₂/g, '2'))
    .filter((t) => t.length > 1 && !STOP.has(t))
}

export type LearnHit = { slug: string; title: string; tldr: string; evidence: string; gradeScale: ApiLearnArticleCard['gradeScale']; score: number }
export type GlossaryHit = { key: string; term: string; short: string; article: string | null }

export function searchLearn(articles: ApiLearnArticleCard[], query: string, limit = 5): { articles: LearnHit[]; terms: GlossaryHit[] } {
  const q = tokens(query)
  if (!q.length) return { articles: [], terms: [] }
  const has = (text: string, t: string) => tokens(text).some((w) => w === t || (t.length >= 4 && w.startsWith(t)) || (w.length >= 4 && t.startsWith(w)))
  const scored = articles.map((a) => {
    const termText = a.metrics.map((m) => `${m} ${GLOSSARY[m]?.term ?? ''}`).join(' ')
    let score = 0
    for (const t of q) {
      if (has(a.slug.replace(/-/g, ' '), t)) score += 3
      if (has(a.title, t)) score += 3
      if (has(termText, t)) score += 2
      if (has(a.tldr, t)) score += 1
    }
    return { slug: a.slug, title: a.title, tldr: a.tldr, evidence: a.evidence, gradeScale: a.gradeScale, score }
  })
  const terms = Object.entries(GLOSSARY)
    .map(([key, g]) => ({ key, term: g.term, short: g.short, article: g.article, score: q.filter((t) => has(`${key} ${g.term}`, t)).length }))
    .filter((g) => g.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map(({ score: _s, ...g }) => g)
  return {
    articles: scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score).slice(0, limit),
    terms,
  }
}

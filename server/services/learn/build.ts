import { parseArticle, parseSources } from '../../../shared/learn/parse'
import { bodyWords, type LearnLibraryInput } from '../../../shared/learn/check'
import { renderArticleSections, sourceHref } from '../../../shared/learn/render'
import {
  gradeScaleOf,
  LEARN_SECTIONS,
  PENDING_REVIEW,
  type ApiLearnArticle,
  type ApiLearnArticleCard,
  type ApiLearnIndex,
  type ApiLearnSourceRef,
  type ArticleFrontMatter,
} from '../../../shared/learn/schema'

/**
 * Pure Learn library builder: raw files in, API shapes out. No Nitro imports,
 * so the unit tests and the check script build exactly what the API serves.
 */

export type LearnFile = { path: string; src: string }
export const SOURCES_FILE = '_sources.yaml'

export function buildLibraryInput(files: LearnFile[]): LearnLibraryInput {
  const sourcesFile = files.find((f) => f.path === SOURCES_FILE)
  const { sources, error } = sourcesFile ? parseSources(sourcesFile.src) : { sources: {}, error: `${SOURCES_FILE} not found` }
  const articles = files
    .filter((f) => f.path.endsWith('.md') && !f.path.split('/').pop()!.startsWith('_'))
    .sort((a, b) => a.path.localeCompare(b.path))
    .map((f) => ({ path: f.path, article: parseArticle(f.path, f.src) }))
  return { articles, sources, sourcesError: error }
}

function published(lib: LearnLibraryInput): ArticleFrontMatter[] {
  return lib.articles.map((a) => a.article.frontMatter).filter((fm): fm is ArticleFrontMatter => fm?.status === 'published')
}

export function articleCard(fm: ArticleFrontMatter): ApiLearnArticleCard {
  return {
    slug: fm.slug,
    title: fm.title,
    section: fm.section,
    tldr: fm.tldr,
    level: fm.level,
    evidence: fm.evidence,
    gradeScale: gradeScaleOf(fm),
    readMinutes: fm.readMinutes,
    metrics: fm.metrics,
    startHere: fm.startHere,
    pendingReview: fm.reviewer === PENDING_REVIEW,
  }
}

export function buildIndex(lib: LearnLibraryInput): ApiLearnIndex {
  const arts = published(lib)
  const sectionOrder = LEARN_SECTIONS.map((s) => s.id)
  return {
    sections: LEARN_SECTIONS.map((s) => ({ id: s.id, title: s.title, blurb: s.blurb, count: arts.filter((a) => a.section === s.id).length })),
    articles: arts
      .slice()
      .sort((a, b) => sectionOrder.indexOf(a.section) - sectionOrder.indexOf(b.section) || a.title.localeCompare(b.title))
      .map(articleCard),
  }
}

export function buildArticle(lib: LearnLibraryInput, slug: string): ApiLearnArticle | null {
  const entry = lib.articles.find((a) => a.article.frontMatter?.slug === slug && a.article.frontMatter.status === 'published')
  if (!entry) return null
  const a = entry.article
  const fm = a.frontMatter!
  const { sections, order } = renderArticleSections(a)
  // Sources in citation order; anything listed but never cited goes last.
  for (const k of fm.sources) if (!order.has(k)) order.set(k, order.size + 1)
  const sources: ApiLearnSourceRef[] = [...order.entries()]
    .filter(([k]) => lib.sources[k])
    .map(([key, n]) => {
      const s = lib.sources[key]!
      return { key, n, citation: s.citation, year: s.year, kind: s.kind, tier: s.tier, href: sourceHref(s), doi: s.doi ?? null, path: s.path ?? null, note: s.note.trim(), why: s.why?.trim() ?? null }
    })
  const bySlug = new Map(published(lib).map((p) => [p.slug, p]))
  return {
    ...articleCard(fm),
    lastReviewed: fm.lastReviewed,
    reviewer: fm.reviewer,
    reviewBy: fm.reviewer === PENDING_REVIEW ? (fm.reviewBy ?? []) : [],
    reviewWhy: fm.reviewer === PENDING_REVIEW ? (fm.reviewWhy?.trim() ?? null) : null,
    sections,
    sources,
    related: fm.related.map((r) => bySlug.get(r)).filter((r): r is ArticleFrontMatter => !!r).map(articleCard),
    words: bodyWords(a),
  }
}

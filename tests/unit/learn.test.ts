import { describe, expect, it } from 'vitest'
import { readLearnFiles } from '../../server/services/learn/disk'
import { buildArticle, buildIndex, buildLibraryInput } from '../../server/services/learn/build'
import { checkLibrary, unsupportedArticleNumbers } from '../../shared/learn/check'
import { citationKeys, numbersIn, parseArticle, proseText } from '../../shared/learn/parse'
import { GLOSSARY } from '../../shared/learn/glossary'
import { carbGuideline, formReading } from '../../shared/learn/yourData'
import { searchLearn } from '../../shared/learn/search'
import { runTool } from '../../server/services/coachTools/registry'
import type { ToolContext } from '../../server/services/coachTools/types'
import { READINESS_BASELINE_DAYS, READINESS_MIN_BASELINE_POINTS, READINESS_NORMAL_BAND_SD, READINESS_ROLLING_DAYS, READINESS_WEIGHTS } from '../../shared/readiness'
import { TAU_ATL_DAYS, TAU_CTL_DAYS } from '../../server/services/insights/fitness'

/**
 * Learn content checks (plan §6 step 4). The first test runs every editorial
 * rule over content/learn and fails with the full list of problems, the same
 * list `npx tsx server/scripts/learn-check.ts` prints.
 */

const lib = buildLibraryInput(readLearnFiles())

describe('learn content', () => {
  it('passes every editorial check', () => {
    const problems = checkLibrary(lib).map((p) => `${p.file} [${p.rule}] ${p.message}`)
    expect(problems).toEqual([])
  })

  it('has the three pilot articles', () => {
    const slugs = lib.articles.map((a) => a.article.frontMatter?.slug)
    expect(slugs).toEqual(expect.arrayContaining(['ctl-atl-tsb', 'hrv', 'carbs-per-hour']))
  })

  it('renders an article with numbered citations and its sources in order', () => {
    const a = buildArticle(lib, 'ctl-atl-tsb')!
    expect(a.sections.map((s) => s.id)).toEqual(['the-idea', 'what-the-science-says', 'in-your-data', 'what-to-do-with-it', 'go-deeper'])
    const html = a.sections.flatMap((s) => s.segments).map((s) => (s.type === 'html' ? s.html : '')).join('')
    expect(html).toContain('href="#src-triplan-fitness"')
    expect(html).not.toContain('[@')
    expect(a.sources.map((s) => s.n)).toEqual(a.sources.map((_, i) => i + 1))
    expect(a.sections.find((s) => s.id === 'in-your-data')!.segments.some((s) => s.type === 'component' && s.name === 'your-fitness')).toBe(true)
  })

  it('index lists published articles with section counts', () => {
    const idx = buildIndex(lib)
    expect(idx.sections).toHaveLength(9)
    expect(idx.sections.find((s) => s.id === 'your-data')!.count).toBeGreaterThanOrEqual(2)
    expect(idx.articles.every((a) => a.tldr.length > 0)).toBe(true)
  })
})

describe('app-source notes match the code they describe', () => {
  it('readiness note quotes the readiness constants', () => {
    const note = lib.sources['triplan-readiness']!.note
    const nums = numbersIn(note)
    for (const n of [READINESS_ROLLING_DAYS, READINESS_BASELINE_DAYS, READINESS_NORMAL_BAND_SD, READINESS_MIN_BASELINE_POINTS]) expect(nums).toContain(n)
    for (const w of Object.values(READINESS_WEIGHTS)) expect(nums).toContain(Math.round(w * 100))
  })
  it('fitness note quotes the CTL/ATL time constants', () => {
    const nums = numbersIn(lib.sources['triplan-fitness']!.note)
    expect(nums).toContain(TAU_CTL_DAYS)
    expect(nums).toContain(TAU_ATL_DAYS)
  })
})

describe('glossary', () => {
  const published = new Set(lib.articles.filter((a) => a.article.frontMatter?.status === 'published').map((a) => a.article.frontMatter!.slug))
  it.each(Object.entries(GLOSSARY))('%s links to a published article or is marked pending', (_key, g) => {
    if (g.article) expect(published.has(g.article)).toBe(true)
    else expect(g.pending).toBeTruthy()
  })
  it('keeps definitions to one short sentence or two', () => {
    for (const g of Object.values(GLOSSARY)) expect(g.short.split(/\s+/).length).toBeLessThanOrEqual(30)
  })
})

describe('checks catch broken articles', () => {
  const sources = lib.sources
  const base = (body: string, fm = '') => `---
title: Test article
slug: test-article
section: your-data
tldr: A short summary.
level: starter
evidence: B
readMinutes: 2
metrics: [ctl]
sources: [hellard-2006]
lastReviewed: 2026-11-09
${fm}---
${body}`

  it('extracts citations', () => {
    expect(citationKeys('a [@x] b [@y; @z] [@x]')).toEqual(['x', 'y', 'z'])
  })

  it('flags numbers that are in no cited source note, but not derived ones or list markers', () => {
    const a = parseArticle('your-data/test-article.md', base('## The idea\n\n1. Nine swimmers, 38 days, 95% range 17 to 59 [@hellard-2006].\n2. About {=6} weeks, and 1234 made up.\n'))
    expect(unsupportedArticleNumbers(a, sources)).toEqual([1234])
  })

  it('reports missing keys, bad structure, unknown metrics and related slugs', () => {
    const src = base('## The idea\n\nSomething [@nope].\n', 'related: [does-not-exist]\n').replace('metrics: [ctl]', 'metrics: [made-up]')
    const problems = checkLibrary({ articles: [{ path: 'your-data/test-article.md', article: parseArticle('your-data/test-article.md', src) }], sources, sourcesError: null })
    const rules = new Set(problems.filter((p) => p.file.startsWith('your-data')).map((p) => p.rule))
    for (const r of ['citation-exists', 'structure', 'metric-exists', 'related-exists', 'word-count', 'source-cited']) expect(rules).toContain(r)
  })

  it('long TL;DRs fail', () => {
    const long = Array.from({ length: 30 }, (_, i) => `word${i}`).join(' ')
    const a = parseArticle('your-data/test-article.md', base('## The idea\n\nx\n').replace('tldr: A short summary.', `tldr: ${long}`))
    const problems = checkLibrary({ articles: [{ path: 'your-data/test-article.md', article: a }], sources, sourcesError: null })
    expect(problems.some((p) => p.rule === 'tldr-length')).toBe(true)
  })

  it('prose text drops citations, grades and link targets', () => {
    expect(proseText('See [this](https://x.org/2024) [@a] [grade: C] now').replace(/\s+/g, ' ').trim()).toBe('See this now')
  })
})

describe('your-data readings', () => {
  it('uses the same form bands as the activity card', () => {
    expect(formReading(8).tone).toBe('positive')
    expect(formReading(-1).tone).toBe('ink')
    expect(formReading(-20).tone).toBe('warn')
    expect(formReading(-35).tone).toBe('danger')
  })
  it('follows the position-stand duration bands', () => {
    expect(carbGuideline(40 * 60).high).toBe(0)
    expect(carbGuideline(100 * 60)).toMatchObject({ low: 30, high: 60 })
    expect(carbGuideline(200 * 60).high).toBe(90)
  })
})

describe('search_learn', () => {
  const idx = buildIndex(lib)
  it('finds the article for a metric question', () => {
    expect(searchLearn(idx.articles, 'what is HRV').articles[0]?.slug).toBe('hrv')
    expect(searchLearn(idx.articles, 'how should I taper').articles[0]?.slug).toBe('taper')
    expect(searchLearn(idx.articles, 'carbs per hour').articles.map((a) => a.slug)).toContain('carbs-per-hour')
    expect(searchLearn(idx.articles, 'TSB form').terms.map((t) => t.key)).toContain('tsb')
  })
  it('runs as a read-only coach tool with short, linkable output', async () => {
    const res = await runTool('search_learn', { query: 'normalized power' }, {} as ToolContext)
    expect(res.ok).toBe(true)
    const out = (res as { ok: true; output: { articles: Array<{ slug: string; url: string }> } }).output
    expect(out.articles[0]!.slug).toBe('normalized-power')
    expect(out.articles[0]!.url).toBe('/learn/normalized-power')
    expect(JSON.stringify(out).length / 4).toBeLessThan(2000)
    const start = await runTool('search_learn', {}, {} as ToolContext)
    expect(start.ok && JSON.stringify(start.output)).toContain('how-training-works')
  })
})

describe('one idea a day', () => {
  it('walks the Start-here path first, then starter articles, for the first 30 days only', async () => {
    const { ideaForDay, ideaOrder, IDEA_DAYS } = await import('../../shared/learn/idea')
    const arts = buildIndex(lib).articles
    expect(ideaOrder(arts).slice(0, 5).map((a) => a.slug)).toEqual(['how-training-works', 'intensity-zones', 'training-load', 'ctl-atl-tsb', 'hrv'])
    expect(ideaForDay(arts, 0)?.slug).toBe('how-training-works')
    expect(ideaForDay(arts, IDEA_DAYS)).toBeNull()
    expect(ideaForDay(arts, -1)).toBeNull()
    expect(new Set(ideaOrder(arts).map((a) => a.slug)).size).toBe(ideaOrder(arts).length)
  })
  it('renders in the morning brief with a link', async () => {
    const { buildMorningBrief } = await import('../../server/services/morningBrief/build')
    const b = buildMorningBrief({
      date: '2026-11-10', firstName: 'Ana', baseUrl: 'https://app.test', nowHour: 7, readiness: null, hasPlan: false, sessions: [],
      weather: null, race: null, pending: { weekDraft: false, debriefTitle: null },
      idea: { slug: 'hrv', title: 'HRV', tldr: 'Read the trend.', readMinutes: 3 },
    })
    expect(b.text).toContain('ONE IDEA · HRV')
    expect(b.html).toContain('https://app.test/learn/hrv')
  })
})

describe('grade scales', () => {
  it('uses the explainer scale for "Your data explained" unless an article says otherwise', async () => {
    const { gradeScaleOf } = await import('../../shared/learn/schema')
    expect(gradeScaleOf({ section: 'your-data' })).toBe('explainer')
    expect(gradeScaleOf({ section: 'nutrition' })).toBe('evidence')
    expect(gradeScaleOf({ section: 'start-here', gradeScale: 'explainer' })).toBe('explainer')
  })

  it('serves the scale on every card', async () => {
    const { readLearnFiles } = await import('../../server/services/learn/disk')
    const { buildLibraryInput, buildIndex } = await import('../../server/services/learn/build')
    const index = buildIndex(buildLibraryInput(readLearnFiles()))
    expect(index.articles.find((a) => a.slug === 'ctl-atl-tsb')?.gradeScale).toBe('explainer')
    expect(index.articles.find((a) => a.slug === 'reading-triplan')?.gradeScale).toBe('explainer')
    expect(index.articles.find((a) => a.slug === 'taper')?.gradeScale).toBe('evidence')
  })
})

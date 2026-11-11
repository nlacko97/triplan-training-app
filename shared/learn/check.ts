import {
  articleProse,
  isKnownComponent,
  numberSupported,
  numbersIn,
  proseText,
  requiredSectionTitles,
  wordCount,
  type ParsedArticle,
} from './parse'
import { HEALTH_SECTIONS, LEARN_COMPONENTS, LEARN_LIMITS, MYTH_SECTIONS, PENDING_REVIEW, START_HERE_PATH, type LearnSource } from './schema'
import { GLOSSARY } from './glossary'

/**
 * The automated editorial checks (plan §6 step 4). Pure: the vitest suite and
 * `server/scripts/learn-check.ts` both run this over the files on disk, so a
 * broken article fails CI the same way it fails locally. DOI resolution is a
 * separate opt-in network pass (`learn-check.ts --doi`).
 */

export type LearnProblem = { file: string; rule: string; message: string }

export type LearnLibraryInput = {
  /** path relative to content/learn → parsed article */
  articles: Array<{ path: string; article: ParsedArticle }>
  sources: Record<string, LearnSource>
  sourcesError: string | null
}

export function bodyWords(a: ParsedArticle): number {
  return articleProse(a).reduce((n, md) => n + wordCount(proseText(md, { keepDerived: true })), 0)
}

export function expectedReadMinutes(words: number): number {
  return Math.max(1, Math.round(words / LEARN_LIMITS.wordsPerMinute))
}

/** Numbers in an article's prose that appear in none of its cited sources' notes (and aren't marked {=derived}). */
export function unsupportedArticleNumbers(a: ParsedArticle, sources: Record<string, LearnSource>): number[] {
  const keys = new Set([...(a.frontMatter?.sources ?? []), ...a.citations])
  const evidence: number[] = []
  for (const k of keys) {
    const s = sources[k]
    if (s) evidence.push(s.year, ...numbersIn(s.note))
  }
  const bad: number[] = []
  for (const md of articleProse(a)) {
    for (const n of numbersIn(proseText(md))) {
      if (!numberSupported(n, evidence) && !bad.includes(n)) bad.push(n)
    }
  }
  return bad
}

export function checkLibrary(lib: LearnLibraryInput): LearnProblem[] {
  const problems: LearnProblem[] = []
  const push = (file: string, rule: string, message: string) => problems.push({ file, rule, message })
  if (lib.sourcesError) push('_sources.yaml', 'sources-schema', lib.sourcesError)

  for (const [key, s] of Object.entries(lib.sources)) {
    if (s.note.length > LEARN_LIMITS.sourceNoteMaxChars) push('_sources.yaml', 'source-note-length', `${key}: note is ${s.note.length} chars (max ${LEARN_LIMITS.sourceNoteMaxChars}); keep it to 2–3 lines`)
  }

  const slugs = new Map<string, string>()
  for (const { path, article } of lib.articles) {
    const fm = article.frontMatter
    if (!fm) {
      push(path, 'front-matter', article.frontMatterError ?? 'invalid front-matter')
      continue
    }
    if (slugs.has(fm.slug)) push(path, 'slug-unique', `slug "${fm.slug}" also used by ${slugs.get(fm.slug)}`)
    slugs.set(fm.slug, path)
  }
  const published = new Set(
    lib.articles.filter((a) => a.article.frontMatter?.status === 'published').map((a) => a.article.frontMatter!.slug),
  )

  for (const { path, article } of lib.articles) {
    const fm = article.frontMatter
    if (!fm) continue
    const [folder, file] = path.split('/')
    if (file !== `${fm.slug}.md`) push(path, 'slug-filename', `file name must be ${fm.slug}.md`)
    if (folder !== fm.section) push(path, 'section-folder', `section "${fm.section}" must live in content/learn/${fm.section}/`)

    // Structure: the five sections, in order, nothing before the first.
    if (article.preamble) push(path, 'structure', 'text before the first "## The idea" heading')
    const titles = article.sections.map((s) => s.title)
    if (titles.join('|') !== requiredSectionTitles.join('|')) {
      push(path, 'structure', `sections must be exactly: ${requiredSectionTitles.join(' → ')} (found: ${titles.join(' → ') || 'none'})`)
    }

    // Length.
    const tldrWords = proseText(fm.tldr).split(/\s+/).filter(Boolean).length
    if (tldrWords > LEARN_LIMITS.tldrMaxWords) push(path, 'tldr-length', `TL;DR is ${tldrWords} words (max ${LEARN_LIMITS.tldrMaxWords})`)
    const words = bodyWords(article)
    if (words < LEARN_LIMITS.bodyMinWords || words > LEARN_LIMITS.bodyMaxWords) {
      push(path, 'word-count', `body is ${words} words (allowed ${LEARN_LIMITS.bodyMinWords}–${LEARN_LIMITS.bodyMaxWords})`)
    }
    const expected = expectedReadMinutes(words)
    if (Math.abs(fm.readMinutes - expected) > 1) push(path, 'read-minutes', `readMinutes ${fm.readMinutes} but ${words} words ≈ ${expected} min`)

    // Sources and citations.
    for (const k of fm.sources) if (!lib.sources[k]) push(path, 'source-exists', `front-matter source "${k}" is not in _sources.yaml`)
    for (const k of article.citations) {
      if (!lib.sources[k]) push(path, 'citation-exists', `[@${k}] is not in _sources.yaml`)
      else if (!fm.sources.includes(k)) push(path, 'citation-listed', `[@${k}] is cited but missing from front-matter sources`)
    }
    for (const k of fm.sources) if (!article.citations.includes(k)) push(path, 'source-cited', `source "${k}" is listed but never cited with [@${k}]`)
    const science = article.sections.find((s) => s.id === 'what-the-science-says')
    if (science && !science.segments.some((seg) => seg.type === 'md' && /\[@/.test(seg.text))) {
      push(path, 'science-cited', '"What the science says" has no citations')
    }

    // Numbers must come from the cited sources' notes, or be marked {=derived}.
    const bad = unsupportedArticleNumbers(article, lib.sources)
    if (bad.length) push(path, 'numbers', `numbers not found in cited source notes (cite them, or mark {=derived}): ${bad.join(', ')}`)

    // Links.
    for (const m of fm.metrics) {
      if (!GLOSSARY[m]) push(path, 'metric-exists', `metric "${m}" is not in shared/learn/glossary.ts`)
    }
    for (const r of fm.related) {
      if (r === fm.slug) push(path, 'related-self', 'an article cannot be related to itself')
      else if (!slugs.has(r)) push(path, 'related-exists', `related slug "${r}" does not exist`)
    }

    if (fm.startHere !== undefined) {
      const step = START_HERE_PATH.find((s) => s.n === fm.startHere)
      if (!step || step.slug !== fm.slug) push(path, 'start-here', `startHere: ${fm.startHere} doesn't match START_HERE_PATH in shared/learn/schema.ts`)
    }

    // Components.
    const components = article.sections.flatMap((s) => s.segments.filter((x) => x.type === 'component'))
    for (const c of components) {
      if (c.type !== 'component') continue
      if (!isKnownComponent(c.name)) {
        push(path, 'component-known', `unknown component ::${c.name} (line ${c.line})`)
        continue
      }
      const allowed = LEARN_COMPONENTS[c.name].props as Record<string, readonly string[]>
      for (const [k, v] of Object.entries(c.props)) {
        if (!allowed[k]) push(path, 'component-props', `::${c.name} has no prop "${k}" (line ${c.line})`)
        else if (!allowed[k].includes(v)) push(path, 'component-props', `::${c.name}{${k}="${v}"} must be one of ${allowed[k].join(', ')} (line ${c.line})`)
      }
    }
    const myths = components.filter((x) => x.type === 'component' && x.name === 'myth')
    if (MYTH_SECTIONS.includes(fm.section)) {
      const first = article.sections.find((s) => s.id === 'the-idea')?.segments[0]
      if (!first || first.type !== 'component' || first.name !== 'myth' || !first.body || !first.props.verdict) {
        push(path, 'myth', 'myths articles open "The idea" with a ::myth{verdict="…"} … :: block (the claim, then a one-line verdict)')
      }
    }
    if (myths.length > 1) push(path, 'myth', 'one ::myth block per article')
    const yourData = article.sections.find((s) => s.id === 'in-your-data')
    if (yourData && !yourData.segments.some((x) => x.type === 'component' && x.name.startsWith('your-'))) {
      push(path, 'your-data', '"In your data" needs a ::your-… component')
    }
    if (HEALTH_SECTIONS.includes(fm.section) || fm.metrics.includes('hrv')) {
      const note = components.find((c) => c.type === 'component' && c.name === 'medical-note')
      if (!note || note.type !== 'component' || !note.body) push(path, 'medical-note', 'health and nutrition articles need a ::medical-note … :: block with concrete red flags')
    }
    const hasNote = components.some((c) => c.type === 'component' && c.name === 'medical-note')
    if ((HEALTH_SECTIONS.includes(fm.section) || hasNote) && !fm.reviewer) {
      push(path, 'reviewer', `health and nutrition articles need a reviewer (a name, or "${PENDING_REVIEW}")`)
    }
    if (fm.reviewer === PENDING_REVIEW && (!fm.reviewWhy || !fm.reviewBy?.length)) {
      push(path, 'review-why', 'pending articles need reviewBy (which expert) and reviewWhy (what they must check), shown to readers')
    }
    if (fm.reviewer !== PENDING_REVIEW && (fm.reviewWhy || fm.reviewBy)) {
      push(path, 'review-why', 'reviewBy / reviewWhy belong only on articles still pending expert review')
    }
  }

  // Glossary: every entry points at a published article, or says the article is pending.
  for (const [key, g] of Object.entries(GLOSSARY)) {
    if (g.article) {
      if (!published.has(g.article)) push('shared/learn/glossary.ts', 'glossary-article', `${key} → "${g.article}" is not a published article (use pending instead)`)
      else {
        const target = lib.articles.find((a) => a.article.frontMatter?.slug === g.article)?.article.frontMatter
        if (target && !target.metrics.includes(key)) push('shared/learn/glossary.ts', 'glossary-metric', `${key} links to "${g.article}", whose front-matter metrics don't list "${key}"`)
      }
    } else if (!g.pending) push('shared/learn/glossary.ts', 'glossary-article', `${key} has no article and is not marked pending`)
    else if (published.has(g.pending)) push('shared/learn/glossary.ts', 'glossary-pending', `${key} is pending "${g.pending}", which is now published: link it`)
  }

  return problems
}

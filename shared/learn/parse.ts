import { parse as parseYaml } from 'yaml'
import {
  articleFrontMatterSchema,
  BODY_SECTIONS,
  LEARN_COMPONENTS,
  sourcesFileSchema,
  type ArticleFrontMatter,
  type LearnComponentName,
  type LearnSource,
} from './schema'

/**
 * Learn article parsing: front-matter, H2 sections, `::component` blocks and the
 * inline marks the checks and the renderer share.
 *
 * Article markdown, beyond plain GFM:
 *   [@key] / [@a; @b]   citation (key in content/learn/_sources.yaml)
 *   [grade: C]          a claim whose grade differs from the article's
 *   {=…}                a derived number (arithmetic on cited numbers or a
 *                       plain-language rounding), exempt from the number check
 *   ::name{a="b"}       leaf component on its own line
 *   ::name … ::         component with a markdown body
 */

export type RawSegment =
  | { type: 'md'; text: string }
  | { type: 'component'; name: string; props: Record<string, string>; body: string | null; line: number }

export type RawSection = { id: string; title: string; segments: RawSegment[]; line: number }

export type ParsedArticle = {
  file: string
  frontMatter: ArticleFrontMatter | null
  frontMatterError: string | null
  body: string
  sections: RawSection[]
  /** Text before the first H2 (should be empty). */
  preamble: string
  citations: string[]
}

export const CITE_RE = /\[(@[a-z0-9-]+(?:\s*;\s*@[a-z0-9-]+)*)\]/g
export const GRADE_RE = /\[grade:\s*(A|B|C|debated)\]/g
export const DERIVED_RE = /\{=([^}]+)\}/g
const COMPONENT_RE = /^::([a-z][a-z0-9-]*)(?:\{([^}]*)\})?\s*$/
const PROP_RE = /([a-zA-Z][\w-]*)="([^"]*)"/g

export function citationKeys(text: string): string[] {
  const out: string[] = []
  for (const m of text.matchAll(CITE_RE)) {
    for (const k of m[1]!.split(';')) {
      const key = k.trim().replace(/^@/, '')
      if (!out.includes(key)) out.push(key)
    }
  }
  return out
}

export function splitFrontMatter(src: string): { yaml: string; body: string } | null {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(src)
  return m ? { yaml: m[1]!, body: m[2]! } : null
}

export const sectionId = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

function parseSegments(lines: string[], startLine: number): RawSegment[] {
  const out: RawSegment[] = []
  let md: string[] = []
  const flush = () => {
    const text = md.join('\n').trim()
    if (text) out.push({ type: 'md', text })
    md = []
  }
  for (let i = 0; i < lines.length; i++) {
    const m = COMPONENT_RE.exec(lines[i]!)
    if (!m) {
      md.push(lines[i]!)
      continue
    }
    flush()
    const props: Record<string, string> = {}
    for (const p of (m[2] ?? '').matchAll(PROP_RE)) props[p[1]!] = p[2]!
    // A block runs to the next bare `::` line, unless another component starts first.
    let end = -1
    for (let j = i + 1; j < lines.length; j++) {
      if (lines[j]!.trim() === '::') {
        end = j
        break
      }
      if (COMPONENT_RE.test(lines[j]!)) break
    }
    const body = end > 0 ? lines.slice(i + 1, end).join('\n').trim() : null
    out.push({ type: 'component', name: m[1]!, props, body, line: startLine + i })
    if (end > 0) i = end
  }
  flush()
  return out
}

export function parseArticle(file: string, src: string): ParsedArticle {
  const split = splitFrontMatter(src)
  const empty: ParsedArticle = { file, frontMatter: null, frontMatterError: 'missing --- front-matter ---', body: src, sections: [], preamble: '', citations: [] }
  if (!split) return empty
  let frontMatter: ArticleFrontMatter | null = null
  let frontMatterError: string | null = null
  try {
    const parsed = articleFrontMatterSchema.safeParse(parseYaml(split.yaml))
    if (parsed.success) frontMatter = parsed.data
    else frontMatterError = parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')
  } catch (e) {
    frontMatterError = `YAML: ${(e as Error).message}`
  }

  const fmLines = split.yaml.split('\n').length + 2
  const lines = split.body.split('\n')
  const sections: RawSection[] = []
  const preamble: string[] = []
  let cur: { title: string; line: number; lines: string[] } | null = null
  const close = () => {
    if (cur) sections.push({ id: sectionId(cur.title), title: cur.title, line: cur.line, segments: parseSegments(cur.lines, cur.line + 1) })
  }
  lines.forEach((line, i) => {
    const h = /^##\s+(.+?)\s*$/.exec(line)
    if (h) {
      close()
      cur = { title: h[1]!, line: fmLines + i + 1, lines: [] }
    } else if (cur) cur.lines.push(line)
    else preamble.push(line)
  })
  close()

  return { file, frontMatter, frontMatterError, body: split.body, sections, preamble: preamble.join('\n').trim(), citations: citationKeys(split.body) }
}

export function parseSources(src: string): { sources: Record<string, LearnSource>; error: string | null } {
  try {
    const parsed = sourcesFileSchema.safeParse(parseYaml(src) ?? {})
    if (parsed.success) return { sources: parsed.data, error: null }
    return { sources: {}, error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') }
  } catch (e) {
    return { sources: {}, error: `YAML: ${(e as Error).message}` }
  }
}

export const isKnownComponent = (name: string): name is LearnComponentName => name in LEARN_COMPONENTS
export const requiredSectionTitles = BODY_SECTIONS.map((s) => s.title)

// ─── Prose helpers (word count, number check) ───────────────────────────────

/** Article prose as a reader sees it: no marks, no link URLs, no markdown syntax. */
export function proseText(md: string, opts: { keepDerived?: boolean } = {}): string {
  return md
    .replace(CITE_RE, ' ')
    .replace(GRADE_RE, ' ')
    .replace(DERIVED_RE, (_m, inner: string) => (opts.keepDerived ? inner : ' '))
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`[^`]*`/g, ' ')
    .replace(/^\s{0,3}(?:#{1,6}|>|[-*+]|\d+[.)])\s+/gm, '')
    .replace(/[*_~|]+/g, ' ')
}

export function wordCount(text: string): number {
  return (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’.,/−-]*/gu) ?? []).length
}

/** Markdown of every body segment that's read as prose (md + component bodies). */
export function articleProse(a: ParsedArticle): string[] {
  const out: string[] = []
  for (const s of a.sections) {
    for (const seg of s.segments) {
      if (seg.type === 'md') out.push(seg.text)
      else if (seg.body) out.push(seg.body)
    }
  }
  return out
}

const NUM_RE = /(?<![\p{L}\d])\d[\d,]*(?:\.\d+)?/gu

export function numbersIn(text: string): number[] {
  return [...text.matchAll(NUM_RE)]
    .map((m) => Number(m[0].replace(/,(?=\d{3}\b)/g, '').replace(/,$/, '')))
    .filter((n) => Number.isFinite(n))
}

/** Same matching rule as Wrapped's unsupportedNumbers: whole numbers may be a rounding/truncation, decimals within 0.05. */
export function numberSupported(n: number, evidence: number[]): boolean {
  return evidence.some((e) =>
    Number.isInteger(n) ? Math.round(e) === n || Math.floor(e) === n : Math.abs(e - n) <= 0.051 || Math.round(e * 10) / 10 === n,
  )
}

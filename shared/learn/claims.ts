import { citationKeys, CITE_RE, GRADE_RE, proseText, type ParsedArticle } from './parse'

/**
 * Claim extraction for the Learn claim review (plan §6 step 5,
 * `server/scripts/learn-claims.ts`). Pure: the model only judges what this
 * finds, so every cited sentence gets a verdict and nothing can be skipped.
 *
 * A claim is a run of sentences inside one paragraph or bullet that ends with a
 * sentence carrying `[@key]`: the uncited sentences before a citation lean on
 * it ("Across a season it fits well. For one person it is loose [@x]."). What's
 * left at the end of a paragraph with no citation after it is an uncited claim;
 * the reviewer decides whether it is advice/definition (fine) or a factual
 * statement that needs a source.
 *
 * "Go deeper" is skipped (it's a reading list), and so are bodiless components
 * and the quoted claim at the top of a ::myth block (only its verdict is judged).
 */

export type LearnClaim = {
  /** `<section>-<n>`, stable while the article's text is unchanged. */
  id: string
  section: string
  /** Markdown as written, marks kept (the model sees which key backs which part). */
  text: string
  /** Reader-facing prose (no marks). */
  prose: string
  keys: string[]
  /** The sentence carries its own `[grade: …]`. */
  grade: string | null
}

const SKIP_SECTIONS = new Set(['go-deeper'])

/** Paragraphs and bullet items of a markdown block, as single-line strings. */
export function blocksOf(md: string): string[] {
  const out: string[] = []
  let cur: string[] = []
  const flush = () => {
    const t = cur.join(' ').replace(/\s+/g, ' ').trim()
    if (t) out.push(t)
    cur = []
  }
  for (const line of md.split('\n')) {
    if (!line.trim()) {
      flush()
      continue
    }
    if (/^\s{0,3}(?:[-*+]|\d+[.)])\s+/.test(line) || /^\s{0,3}#{1,6}\s/.test(line) || /^\s*\|/.test(line)) {
      flush()
      cur.push(line.replace(/^\s{0,3}(?:[-*+]|\d+[.)]|#{1,6}|>)\s+/, ''))
      continue
    }
    cur.push(line.replace(/^\s{0,3}>\s?/, ''))
  }
  flush()
  return out
}

// Abbreviations that end in a period but don't end a sentence.
const ABBREV = /(?:\b(?:e\.g|i\.e|et al|vs|approx|ca|cf|Dr|No|Fig|ch|ed|min|max|etc)\.|\b[A-Z]\.)$/

/** Sentences of one block. Citations right after a full stop stay with their sentence. */
export function sentencesOf(block: string): string[] {
  const out: string[] = []
  let start = 0
  const re = /[.!?](?:\s*\[(?:@[^\]]+|grade:[^\]]+)\])*["”’)*_]*(?=\s+(?=[A-Z0-9"“(*_[−-])|$)/g
  for (const m of block.matchAll(re)) {
    const end = m.index! + m[0].length
    const head = block.slice(start, m.index! + 1)
    if (ABBREV.test(head.trimEnd())) continue
    // A decimal ("1.5") never matches: the lookahead needs whitespace.
    out.push(block.slice(start, end).trim())
    start = end
  }
  const rest = block.slice(start).trim()
  if (rest) out.push(rest)
  return out.filter((s) => proseText(s).trim().length > 0)
}

export function extractClaims(a: ParsedArticle): LearnClaim[] {
  const claims: LearnClaim[] = []
  for (const section of a.sections) {
    if (SKIP_SECTIONS.has(section.id)) continue
    let n = 0
    const push = (parts: string[]) => {
      const text = parts.join(' ').trim()
      const prose = proseText(text).replace(/\s+/g, ' ').trim()
      if (!prose) return
      const grade = [...text.matchAll(GRADE_RE)].at(-1)?.[1] ?? null
      claims.push({ id: `${section.id}-${++n}`, section: section.title, text, prose, keys: citationKeys(text), grade })
    }
    for (const seg of section.segments) {
      const md = seg.type === 'md' ? seg.text : seg.body
      if (!md) continue
      // A ::myth block opens with the claim being tested, in quotes: that's
      // the article's subject, not its assertion, so only the verdict is judged.
      const blocks = seg.type === 'component' && seg.name === 'myth' ? blocksOf(md).slice(1) : blocksOf(md)
      for (const block of blocks) {
        let run: string[] = []
        for (const s of sentencesOf(block)) {
          run.push(s)
          if (new RegExp(CITE_RE.source).test(s)) {
            push(run)
            run = []
          }
        }
        if (run.length) push(run)
      }
    }
  }
  return claims
}

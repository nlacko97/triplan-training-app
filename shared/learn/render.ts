import { Marked } from 'marked'
import { CITE_RE, DERIVED_RE, GRADE_RE, type ParsedArticle } from './parse'
import { EVIDENCE_GRADES, type ApiLearnSection, type ApiLearnSegment, type EvidenceGrade, type LearnComponentName, type LearnSource } from './schema'

/**
 * Article markdown → HTML segments for the article page. Runs on the server.
 * Articles are our own files, but the renderer is still escape-first (raw HTML
 * in markdown is shown as text) with an href allowlist, like the chat markdown.
 * Citations become numbered superscript links to the sources list
 * (#src-<key>), grades become small badges, {=derived} marks are dropped.
 */

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c]!)
const SAFE_HREF = /^(?:https?:\/\/|mailto:|#|\/(?!\/))/i

const md = new Marked({ gfm: true, breaks: false })
md.use({
  renderer: {
    html: ({ text }) => esc(text),
    link({ href, title, tokens }) {
      const inner = this.parser.parseInline(tokens)
      const safe = SAFE_HREF.test(href) ? href : '#'
      const external = /^https?:/i.test(safe)
      return `<a href="${esc(safe)}"${title ? ` title="${esc(title)}"` : ''}${external ? ' target="_blank" rel="noopener noreferrer"' : ''}>${inner}</a>`
    },
    image: ({ text }) => esc(text),
  },
})

// Private-use sentinels survive marked untouched.
const CITE_OPEN = ''
const CITE_CLOSE = ''
const GRADE_OPEN = ''

export type CitationOrder = Map<string, number>

function markInline(text: string): string {
  return text
    .replace(CITE_RE, (_m, keys: string) => `${CITE_OPEN}${keys.split(';').map((k) => k.trim().replace(/^@/, '')).join(',')}${CITE_CLOSE}`)
    .replace(GRADE_RE, (_m, g: string) => `${GRADE_OPEN}${g}${CITE_CLOSE}`)
    .replace(DERIVED_RE, (_m, inner: string) => inner)
}

function finish(html: string, order: CitationOrder): string {
  return html
    .replace(new RegExp(`${CITE_OPEN}([^${CITE_CLOSE}]+)${CITE_CLOSE}`, 'g'), (_m, keys: string) => {
      const links = keys.split(',').map((k) => {
        if (!order.has(k)) order.set(k, order.size + 1)
        const n = order.get(k)!
        return `<a href="#src-${esc(k)}" class="learn-cite" data-src="${esc(k)}" aria-label="Source ${n}">${n}</a>`
      })
      return `<sup class="learn-cites">${links.join('<span aria-hidden="true">,</span>')}</sup>`
    })
    .replace(new RegExp(`${GRADE_OPEN}([^${CITE_CLOSE}]+)${CITE_CLOSE}`, 'g'), (_m, g: string) => {
      const grade = EVIDENCE_GRADES[g as EvidenceGrade]
      return grade ? `<span class="learn-claim-grade" data-grade="${esc(g)}" title="This claim: ${esc(grade.means)}">${esc(grade.label)}</span>` : ''
    })
    .replace(/<table>/g, '<div class="learn-table"><table>')
    .replace(/<\/table>/g, '</table></div>')
}

export function renderMarkdown(text: string, order: CitationOrder): string {
  return finish(md.parse(markInline(text), { async: false }) as string, order)
}

export function renderArticleSections(a: ParsedArticle): { sections: ApiLearnSection[]; order: CitationOrder } {
  const order: CitationOrder = new Map()
  const sections = a.sections.map((s) => ({
    id: s.id,
    title: s.title,
    segments: s.segments.map((seg): ApiLearnSegment =>
      seg.type === 'md'
        ? { type: 'html', html: renderMarkdown(seg.text, order) }
        : { type: 'component', name: seg.name as LearnComponentName, props: seg.props, html: seg.body ? renderMarkdown(seg.body, order) : null },
    ),
  }))
  return { sections, order }
}

export function sourceHref(s: LearnSource): string | null {
  return s.doi ? `https://doi.org/${s.doi}` : (s.url ?? null)
}

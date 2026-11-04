import { Marked } from 'marked'

/*
 * Markdown from untrusted sources (coach replies quoting activity names and
 * notes, analysis reports) rendered for v-html:
 *   1. escape-first — any raw HTML in the markdown (block or inline) is
 *      rendered as escaped text, never as markup;
 *   2. URL allowlist — href/src must be http(s), mailto, a fragment or a
 *      relative path; anything else (javascript:, data:, vbscript:…) → '#'.
 * marked itself only emits a fixed set of tags/attributes and escapes text and
 * attribute values, so after (1) and (2) the output has no script vector.
 */
const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ESCAPES[c]!)
const SAFE_URL = /^(?:https?:|mailto:|#|\/(?!\/)|\.{0,2}\/|[^:/?#]*(?:[/?#]|$))/i

export function sanitizeUrls(html: string): string {
  return html.replace(/\s(href|src)="([^"]*)"/gi, (_m, attr: string, raw: string) => {
    // marked HTML-escapes attribute values; decode entities before checking
    // so "&#106;avascript:" can't sneak past, and strip control/space chars
    // browsers ignore inside schemes.
    const decoded = raw
      .replace(/&#x([0-9a-f]+);?/gi, (_x, h: string) => String.fromCharCode(parseInt(h, 16)))
      .replace(/&#(\d+);?/g, (_x, d: string) => String.fromCharCode(Number(d)))
      .replace(/&(amp|quot|lt|gt|apos|colon|tab|newline);/gi, (_x, n: string) =>
        ({ amp: '&', quot: '"', lt: '<', gt: '>', apos: "'", colon: ':', tab: '', newline: '' })[n.toLowerCase()] ?? '',
      )
      // eslint-disable-next-line no-control-regex -- strip control chars that browsers ignore in URL schemes
      .replace(/[\u0000- \u007f]+/g, '')
    return SAFE_URL.test(decoded) ? ` ${attr}="${raw}"` : ` ${attr}="#"`
  })
}

const md = new Marked({ breaks: false, gfm: true })
md.use({ renderer: { html: ({ text }) => escapeHtml(text) } })

/** Tables get a wrapper so they can scroll and round their corners inside a bubble. */
const wrapTables = (html: string) =>
  html.replace(/<table>/g, '<div class="md-table"><table>').replace(/<\/table>/g, '</table></div>')

export function renderSafeMarkdown(source: string): string {
  return wrapTables(sanitizeUrls(md.parse(source, { async: false }) as string))
}

/**
 * One-line plain text for previews (thread list). Drops markdown markup,
 * including unpaired markers left by a preview cut mid-token ("**Pref").
 */
export function stripMarkdown(source: string): string {
  return source
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s*\|?[\s:|-]{3,}\|?\s*$/gm, ' ')
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+[.)])\s+/gm, '')
    .replace(/[*_`~|#>]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Shared bits for the app's emails. Email clients have no CSS variables, so
 * these mirror the LIGHT theme tokens in app/assets/css/main.css by hand;
 * keep them in step when the palette changes. Inline styles only.
 */

/** --c-accent */
export const ACCENT = '#CE281B'
/** --c-ink (softened a touch for long reads) */
export const INK = '#1a1a1a'
/** --c-mute */
export const MUTE = '#6b6b6b'
/** --c-line */
export const LINE = '#e5e5e5'
/** --c-bg (paper) */
export const PAPER = '#F6F4EE'
/** --c-positive / --c-warn / --c-danger */
export const POSITIVE = '#1F6A3D'
export const WARN = '#A85400'
export const DANGER = '#A81230'

export const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif"

export function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

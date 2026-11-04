import { describe, expect, it } from 'vitest'
import { renderSafeMarkdown, stripMarkdown } from '../../app/utils/markdown'

describe('stripMarkdown', () => {
  it('removes emphasis, headings, list markers and links', () => {
    expect(stripMarkdown('## Plan\n- **Nike Vomero** break-in\n- see [notes](/x)')).toBe('Plan Nike Vomero break-in see notes')
  })
  it('drops unpaired markers from a cut preview', () => {
    expect(stripMarkdown('Yes—**today’s uneven interval con')).toBe('Yes— today’s uneven interval con')
  })
  it('flattens tables', () => {
    expect(stripMarkdown('| Rep | Pace |\n|---|---|\n| 1 | 4:42 |')).toBe('Rep Pace 1 4:42')
  })
})

describe('renderSafeMarkdown tables', () => {
  it('wraps tables so they can scroll', () => {
    const html = renderSafeMarkdown('| a | b |\n|---|---|\n| 1 | 2 |')
    expect(html).toContain('<div class="md-table"><table>')
    expect(html).toContain('</table></div>')
  })
})

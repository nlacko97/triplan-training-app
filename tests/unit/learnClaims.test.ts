import { describe, expect, it } from 'vitest'
import { blocksOf, extractClaims, sentencesOf } from '../../shared/learn/claims'
import { parseArticle } from '../../shared/learn/parse'
import { readLearnFiles } from '../../server/services/learn/disk'
import { buildLibraryInput } from '../../server/services/learn/build'

const ARTICLE = `---
title: Test
slug: test
---

## The idea

Plain idea. It fades in days [@a].

- First bullet, no source.
- Second bullet cites [@b; @c] [grade: C].

## What the science says

Across a season it fits well. For one person it is loose, e.g. one time constant was 38 days [@a]. Treat it as a gauge.

## Go deeper

- A book [@a]. Worth it.
`

describe('learn claims', () => {
  it('splits sentences without breaking on abbreviations or decimals', () => {
    expect(sentencesOf('It was 1.5 h long. See e.g. the review [@a]. Done.')).toEqual(['It was 1.5 h long.', 'See e.g. the review [@a].', 'Done.'])
  })

  it('keeps bullets as separate blocks', () => {
    expect(blocksOf('Lead in:\n\n- one\n- two\ncontinued')).toEqual(['Lead in:', 'one', 'two continued'])
  })

  it('groups sentences up to a citation and leaves uncited tails as their own claim', () => {
    const claims = extractClaims(parseArticle('x/test.md', ARTICLE))
    expect(claims.map((c) => [c.id, c.keys, c.grade])).toEqual([
      ['the-idea-1', ['a'], null],
      ['the-idea-2', [], null],
      ['the-idea-3', ['b', 'c'], 'C'],
      ['what-the-science-says-1', ['a'], null],
      ['what-the-science-says-2', [], null],
    ])
    expect(claims[3]!.prose).toBe('Across a season it fits well. For one person it is loose, e.g. one time constant was 38 days .')
  })

  it('finds every cited sentence in the real library', () => {
    const lib = buildLibraryInput(readLearnFiles())
    for (const { article } of lib.articles) {
      const claims = extractClaims(article)
      expect(claims.length, article.file).toBeGreaterThan(3)
      const keysInClaims = new Set(claims.flatMap((c) => c.keys))
      // Every key cited outside "Go deeper" is attached to some claim.
      const goDeeper = article.sections.find((s) => s.id === 'go-deeper')
      for (const k of article.citations) {
        const elsewhere = article.sections.filter((s) => s !== goDeeper).some((s) => s.segments.some((g) => (g.type === 'md' ? g.text : g.body ?? '').includes(`@${k}`)))
        if (elsewhere) expect(keysInClaims.has(k), `${article.file} @${k}`).toBe(true)
      }
    }
  })
})

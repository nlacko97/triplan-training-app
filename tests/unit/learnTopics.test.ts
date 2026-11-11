import { describe, expect, it } from 'vitest'
import { readLearnFiles } from '../../server/services/learn/disk'
import { buildIndex, buildLibraryInput } from '../../server/services/learn/build'
import { LEARN_SECTIONS, START_HERE_PATH, type ApiLearnArticleCard } from '../../shared/learn/schema'
import { TOPIC_GROUPS, startPath, topicOrder, topicView, upNext } from '../../shared/learn/topics'

const index = buildIndex(buildLibraryInput(readLearnFiles()))
const articles = index.articles

describe('Learn topics: reading order', () => {
  it('lists every published article in its topic groups, so none lands in a catch-all "More"', () => {
    const listed = new Set(Object.values(TOPIC_GROUPS).flatMap((gs) => gs.flatMap((g) => g.slugs)))
    const unlisted = articles.filter((a) => !listed.has(a.slug)).map((a) => a.slug)
    expect(unlisted).toEqual([])
  })

  it('only names articles that exist, in the right topic', () => {
    for (const [section, groups] of Object.entries(TOPIC_GROUPS)) {
      for (const slug of groups.flatMap((g) => g.slugs)) {
        const a = articles.find((x) => x.slug === slug)
        expect(a, `${slug} in ${section}`).toBeDefined()
        expect(a!.section).toBe(section)
      }
    }
  })

  it('keeps big topics in small groups', () => {
    for (const s of LEARN_SECTIONS) {
      for (const g of topicView(articles, s.id).groups) expect(g.articles.length, `${s.id} / ${g.title}`).toBeLessThanOrEqual(7)
    }
  })

  it('appends an unlisted article after the curated ones instead of hiding it', () => {
    const extra: ApiLearnArticleCard = { slug: 'zz-new', title: 'A new one', section: 'racing', tldr: 'x', level: 'starter', evidence: 'B', gradeScale: 'evidence', readMinutes: 2, metrics: [], startHere: undefined, pendingReview: false }
    const order = topicOrder([...articles, extra], 'racing')
    expect(order.at(-1)?.slug).toBe('zz-new')
  })
})

describe('Learn topics: up next', () => {
  it('walks the Start-here path across topics', () => {
    const path = startPath(articles)
    expect(path.map((p) => p.n)).toEqual(START_HERE_PATH.map((p) => p.n))
    const second = path[1]!.article!
    const pos = upNext(articles, second.slug)!
    expect(pos.kind).toBe('path')
    expect(pos.position).toBe(2)
    expect(pos.prev?.slug).toBe(path[0]!.article!.slug)
    expect(pos.next?.slug).toBe(path[2]!.article!.slug)
  })

  it('continues the topic for articles off the path', () => {
    const order = topicOrder(articles, 'nutrition')
    const pos = upNext(articles, order[0]!.slug)!
    expect(pos.kind).toBe('topic')
    expect(pos.label).toBe('Nutrition and fuelling')
    expect(pos.prev).toBeNull()
    expect(pos.next?.slug).toBe(order[1]!.slug)
    expect(upNext(articles, order.at(-1)!.slug)!.next).toBeNull()
  })

  it('returns null for an unknown slug', () => {
    expect(upNext(articles, 'no-such-article')).toBeNull()
  })
})

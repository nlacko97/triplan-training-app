import type { ApiLearnArticleCard, LearnSectionId } from './schema'
import { LEARN_SECTIONS, START_HERE_PATH } from './schema'

/**
 * How Learn is browsed: each section (a "topic" in the UI) has a curated
 * reading order, and bigger topics split into small named groups so nobody
 * faces a wall of 26 articles. Pure; used by the hub, the topic page and the
 * article page's "Up next". Articles not listed here still show, appended
 * after the curated ones (starters first, then by title), so a new article is
 * never hidden — but add it to its group when you write it.
 */
export type TopicGroup = { title: string | null; slugs: readonly string[] }

export const TOPIC_GROUPS: Record<LearnSectionId, readonly TopicGroup[]> = {
  'start-here': [
    { title: null, slugs: ['how-training-works', 'triathlon-distances', 'intensity-zones', 'easy-should-feel-easy', 'normal-week', 'first-season', 'reading-triplan'] },
  ],
  'your-data': [
    { title: 'Load and fitness', slugs: ['training-load', 'ctl-atl-tsb', 'ramp-rate', 'session-rpe'] },
    { title: 'Thresholds and zones', slugs: ['ftp', 'threshold-pace', 'css', 'threshold-hr', 'polarization-index'] },
    { title: 'Recovery signals', slugs: ['hrv', 'resting-hr', 'sleep', 'readiness', 'garmin-metrics', 'watch-vo2max'] },
    { title: 'Reading one session', slugs: ['normalized-power', 'decoupling-durability', 'efficiency-factor', 'grade-adjusted-pace', 'moving-time', 'elevation'] },
    { title: 'Technique, records and curves', slugs: ['running-dynamics', 'running-power', 'swim-metrics', 'power-curves', 'personal-records'] },
  ],
  methodology: [
    { title: 'Building a season', slugs: ['consistency', 'periodization', 'deload-weeks', 'intensity-distribution', 'testing'] },
    { title: 'Measuring effort', slugs: ['power-hr-pace-feel', 'indoor-vs-outdoor', 'cadence'] },
    { title: 'Sessions that matter', slugs: ['long-sessions', 'bricks', 'strength-training', 'swim-technique-first', 'doubles-and-stacking'] },
    { title: 'When the plan meets real life', slugs: ['missed-sessions', 'coming-back-after-illness', 'training-together'] },
  ],
  recovery: [
    { title: 'Rest and recovery', slugs: ['sleep-performance', 'recovery-tools', 'alcohol-caffeine-recovery', 'hrv-guided-training'] },
    { title: 'When training goes wrong', slugs: ['overreaching', 'training-when-sick', 'overuse-injuries'] },
    { title: 'Health checks', slugs: ['energy-availability', 'iron-and-blood-tests', 'menstrual-cycle', 'ageing-and-endurance'] },
  ],
  nutrition: [
    { title: 'Everyday eating', slugs: ['fuel-for-the-work', 'protein', 'supplements', 'fasted-and-low-carb'] },
    { title: 'Fuelling sessions and races', slugs: ['carbs-per-hour', 'gut-training', 'hydration-sodium', 'caffeine'] },
    { title: 'Race week', slugs: ['carb-loading', 'race-week-eating', 'gi-trouble'] },
  ],
  racing: [
    { title: 'Planning your races', slugs: ['choosing-first-long-race', 'abc-races', 'taper', 'after-the-race'] },
    { title: 'Race day', slugs: ['predicting-race-time', 'pacing', 'race-fuel-plan', 'racing-in-heat'] },
    { title: 'Race skills', slugs: ['open-water-skills', 'transitions'] },
  ],
  mind: [
    { title: 'How your mind sets limits', slugs: ['perception-of-effort', 'mental-fatigue', 'self-talk'] },
    { title: 'Race day and after', slugs: ['race-nerves', 'bad-races'] },
    { title: 'Keeping going', slugs: ['motivation-and-habits', 'balancing-training-life'] },
  ],
  gear: [{ title: null, slugs: ['power-meters', 'chest-strap-vs-optical', 'watch-settings', 'bike-fit-aero', 'super-shoes'] }],
  myths: [
    { title: 'Training myths', slugs: ['lactic-acid-soreness', 'fat-burning-zone', 'junk-miles', 'ten-percent-rule'] },
    { title: 'Injury, racing and gadgets', slugs: ['load-ratio-injury', 'stretching-injury', 'cramps-and-salt', 'watch-vo2max-trust'] },
  ],
}

export type TopicView = {
  id: LearnSectionId
  title: string
  blurb: string
  count: number
  minutes: number
  groups: Array<{ title: string | null; articles: ApiLearnArticleCard[] }>
}

const byStarterThenTitle = (a: ApiLearnArticleCard, b: ApiLearnArticleCard) =>
  (a.level === b.level ? 0 : a.level === 'starter' ? -1 : 1) || a.title.localeCompare(b.title)

/** One topic's articles in reading order, grouped. Unlisted articles go into a trailing "More" group (or the only group). */
export function topicView(articles: readonly ApiLearnArticleCard[], id: LearnSectionId): TopicView {
  const meta = LEARN_SECTIONS.find((s) => s.id === id)!
  const inTopic = articles.filter((a) => a.section === id)
  const bySlug = new Map(inTopic.map((a) => [a.slug, a]))
  const used = new Set<string>()
  const groups: TopicView['groups'] = []
  for (const g of TOPIC_GROUPS[id]) {
    const list = g.slugs.map((s) => bySlug.get(s)).filter((a): a is ApiLearnArticleCard => !!a)
    list.forEach((a) => used.add(a.slug))
    if (list.length) groups.push({ title: g.title, articles: list })
  }
  const rest = inTopic.filter((a) => !used.has(a.slug)).sort(byStarterThenTitle)
  if (rest.length) {
    if (groups.length === 1 && groups[0]!.title === null) groups[0]!.articles.push(...rest)
    else groups.push({ title: groups.length ? 'More' : null, articles: rest })
  }
  return {
    id,
    title: meta.title,
    blurb: meta.blurb,
    count: inTopic.length,
    minutes: inTopic.reduce((s, a) => s + a.readMinutes, 0),
    groups,
  }
}

/** The topic's articles flattened in reading order. */
export function topicOrder(articles: readonly ApiLearnArticleCard[], id: LearnSectionId): ApiLearnArticleCard[] {
  return topicView(articles, id).groups.flatMap((g) => g.articles)
}

export type StartPathStep = { n: number; title: string; article: ApiLearnArticleCard | null }

export function startPath(articles: readonly ApiLearnArticleCard[]): StartPathStep[] {
  return START_HERE_PATH.map((s) => {
    const a = articles.find((x) => x.startHere === s.n) ?? articles.find((x) => x.slug === s.slug) ?? null
    return { n: s.n, title: a?.title ?? s.title, article: a }
  })
}

export type UpNext = {
  /** Where the reader is: on the Start-here path, or in a topic. */
  kind: 'path' | 'topic'
  label: string
  position: number
  total: number
  prev: ApiLearnArticleCard | null
  next: ApiLearnArticleCard | null
}

/**
 * What to read after `slug`. Articles on the Start-here path continue the path
 * (it crosses topics on purpose); everything else continues its topic.
 */
export function upNext(articles: readonly ApiLearnArticleCard[], slug: string): UpNext | null {
  const path = startPath(articles).filter((s) => s.article)
  const pi = path.findIndex((s) => s.article!.slug === slug)
  if (pi >= 0) {
    return {
      kind: 'path',
      label: 'Start here',
      position: pi + 1,
      total: path.length,
      prev: path[pi - 1]?.article ?? null,
      next: path[pi + 1]?.article ?? null,
    }
  }
  const self = articles.find((a) => a.slug === slug)
  if (!self) return null
  const order = topicOrder(articles, self.section)
  const i = order.findIndex((a) => a.slug === slug)
  return {
    kind: 'topic',
    label: LEARN_SECTIONS.find((s) => s.id === self.section)!.title,
    position: i + 1,
    total: order.length,
    prev: order[i - 1] ?? null,
    next: order[i + 1] ?? null,
  }
}

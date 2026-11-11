import { LEARN_SECTIONS, type ApiLearnArticleCard } from './schema'

/**
 * "One idea a day" for the morning brief (plan §7): during an athlete's first
 * IDEA_DAYS days, one short Learn article per day, starting with the Start-here
 * path in order, then the other starter articles by section. Pure and
 * deterministic, so the same day always gets the same idea.
 */
export const IDEA_DAYS = 30

export type BriefIdea = { slug: string; title: string; tldr: string; readMinutes: number }

export function ideaOrder(articles: ApiLearnArticleCard[]): ApiLearnArticleCard[] {
  const startHere = articles.filter((a) => a.startHere !== undefined).sort((a, b) => a.startHere! - b.startHere!)
  const sectionRank = (id: string) => LEARN_SECTIONS.findIndex((s) => s.id === id)
  const rest = articles
    .filter((a) => a.startHere === undefined && a.level === 'starter')
    .sort((a, b) => sectionRank(a.section) - sectionRank(b.section) || a.title.localeCompare(b.title))
  return [...startHere, ...rest]
}

/** `dayIndex` = whole days since sign-up (0 = the sign-up day). Null outside the window or past the list. */
export function ideaForDay(articles: ApiLearnArticleCard[], dayIndex: number): BriefIdea | null {
  if (dayIndex < 0 || dayIndex >= IDEA_DAYS) return null
  const a = ideaOrder(articles)[dayIndex]
  return a ? { slug: a.slug, title: a.title, tldr: a.tldr, readMinutes: a.readMinutes } : null
}

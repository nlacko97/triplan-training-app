import { randomBytes } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import {
  WRAPPED_DATA_VERSION,
  defaultShareOptions,
  normalizeShareOptions,
  type ApiPublicWrapped,
  type ApiWrapped,
  type ShareOptions,
  type WrappedData,
} from '~~/shared/schemas/wrapped'
import type { SeasonRecap } from '../../db/schema/season'
import { loadWrapped } from './load'
import { generateStory } from './story'

/** A recap that isn't shared is recomputed when it is older than this. */
export const RECAP_MAX_AGE_MS = 6 * 60 * 60_000

const R = schema.seasonRecaps
const inFlight = new Map<string, Promise<SeasonRecap>>()

export function firstNameOf(name: string | null | undefined): string {
  return (name ?? '').trim().split(/\s+/)[0] || 'Athlete'
}

async function findRecap(userId: string, year: number): Promise<SeasonRecap | undefined> {
  return useDb().query.seasonRecaps.findFirst({
    where: and(eq(R.userId, userId), eq(R.kind, 'year'), eq(R.periodStart, `${year}-01-01`)),
  })
}

function isStale(row: SeasonRecap, now = Date.now()): boolean {
  if (row.dataVersion !== WRAPPED_DATA_VERSION) return true
  if (row.shareToken) return false // a shared recap is frozen until the athlete presses "Update"
  return now - row.updatedAt.getTime() > RECAP_MAX_AGE_MS
}

async function rebuild(userId: string, year: number, existing: SeasonRecap | undefined): Promise<SeasonRecap> {
  const data = await loadWrapped(userId, year)
  const same = existing && existing.dataVersion === WRAPPED_DATA_VERSION && JSON.stringify(existing.data) === JSON.stringify(data)
  let story = existing?.story ?? null
  let model = existing?.model ?? null
  let costUsd = existing?.costUsd ?? null
  // Write the story only when the facts changed (or there is none yet).
  if (!same || !story) {
    const s = await generateStory(userId, data)
    story = s.text
    model = s.model
    const prev = same ? Number(existing?.costUsd ?? 0) : 0
    costUsd = s.costUsd !== null || prev ? String(Math.round((prev + (s.costUsd ?? 0)) * 1e6) / 1e6) : null
  }
  const now = new Date()
  const values = {
    userId,
    kind: 'year' as const,
    periodStart: `${year}-01-01`,
    periodEnd: `${year}-12-31`,
    label: String(year),
    data: data as unknown as Record<string, unknown>,
    dataVersion: WRAPPED_DATA_VERSION,
    story,
    model,
    costUsd,
    updatedAt: now,
  }
  const [row] = await useDb()
    .insert(R)
    .values({ ...values, shareOptions: existing?.shareOptions ?? defaultShareOptions() })
    .onConflictDoUpdate({ target: [R.userId, R.kind, R.periodStart], set: values })
    .returning()
  return row!
}

/** The athlete's recap for `year`, built or refreshed as the rules above say. `force` recomputes (the "Update" button). */
export async function getOrBuildRecap(userId: string, year: number, opts: { force?: boolean } = {}): Promise<SeasonRecap> {
  const existing = await findRecap(userId, year)
  if (existing && !opts.force && !isStale(existing)) return existing
  const key = `${userId}:${year}`
  let p = inFlight.get(key)
  if (!p) {
    p = rebuild(userId, year, existing).finally(() => inFlight.delete(key))
    inFlight.set(key, p)
  }
  return p
}

export function toApiWrapped(row: SeasonRecap, name: string | null | undefined): ApiWrapped {
  return {
    year: Number(row.label),
    firstName: firstNameOf(name),
    data: row.data as unknown as WrappedData,
    story: row.story,
    frozen: !!row.shareToken,
    shareToken: row.shareToken,
    shareOptions: normalizeShareOptions(row.shareOptions),
    sharedAt: row.sharedAt?.toISOString() ?? null,
    updatedAt: row.updatedAt.toISOString(),
  }
}

export async function setShare(
  userId: string,
  year: number,
  enabled: boolean,
  options?: Partial<ShareOptions> | null,
): Promise<SeasonRecap> {
  let row = await findRecap(userId, year)
  if (!row) row = await getOrBuildRecap(userId, year)
  const shareOptions = options ? normalizeShareOptions({ ...normalizeShareOptions(row.shareOptions), ...options }) : normalizeShareOptions(row.shareOptions)
  const [updated] = await useDb()
    .update(R)
    .set(
      enabled
        ? {
            // 24 url-safe characters (144 random bits).
            shareToken: row.shareToken ?? randomBytes(18).toString('base64url'),
            sharedAt: row.sharedAt ?? new Date(),
            shareOptions,
          }
        : { shareToken: null, sharedAt: null, shareOptions },
    )
    .where(eq(R.id, row.id))
    .returning()
  return updated!
}

const TOKEN_RE = /^[A-Za-z0-9_-]{20,64}$/

/**
 * Public view: only the sections the athlete switched on, the first name and
 * the year. No ids, no activity titles or links, nothing from health data
 * (it is not in WrappedData to begin with).
 */
export async function getPublicRecap(token: string): Promise<ApiPublicWrapped | null> {
  if (!TOKEN_RE.test(token)) return null
  const row = await useDb().query.seasonRecaps.findFirst({ where: eq(R.shareToken, token) })
  if (!row) return null
  const owner = await useDb().query.user.findFirst({ where: eq(schema.user.id, row.userId), columns: { name: true } })
  const opts = normalizeShareOptions(row.shareOptions)
  return {
    year: Number(row.label),
    firstName: firstNameOf(owner?.name),
    data: publicData(row.data as unknown as WrappedData, opts),
    story: opts.story ? row.story : null,
  }
}

/** Keep the enabled sections; strip activity ids and titles from what stays. */
export function publicData(d: WrappedData, o: ShareOptions): WrappedData {
  const out: WrappedData = { year: d.year, activityCount: d.activityCount, early: d.early }
  if (o.totals && d.totals) out.totals = d.totals
  if (o.biggestWeek && d.biggestWeek) out.biggestWeek = d.biggestWeek
  if (o.longest && d.longest) {
    out.longest = Object.fromEntries(
      Object.entries(d.longest).map(([k, v]) => [k, { ...v, externalId: '', title: '' }]),
    ) as WrappedData['longest']
  }
  if (o.fitness && d.fitness) out.fitness = d.fitness
  if (o.prs && d.prs) out.prs = d.prs.map((p) => ({ ...p, externalId: null }))
  if (o.races && d.races) out.races = d.races.map((r) => ({ ...r, externalId: null }))
  if (o.consistency && d.consistency) out.consistency = d.consistency
  if (o.rhythm && d.rhythm) out.rhythm = d.rhythm
  if (o.fun && d.fun) out.fun = d.fun
  if (o.feel && d.feel) out.feel = { ...d.feel, title: '', externalId: '' }
  return out
}

/** Route param → a plausible calendar year (2000 … next year), or a 400. */
export function parseYear(raw: string | undefined): number {
  const y = Number(raw)
  if (!Number.isInteger(y) || y < 2000 || y > new Date().getUTCFullYear() + 1) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid year' })
  }
  return y
}

import { eq, sql } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'

/**
 * GDPR export and account deletion.
 *
 * Export: every row TriPlan holds for one user, as JSON. Tables with a
 * `user_id` are read directly; plan and coach-thread children through their
 * parent. Secrets never leave: password hash, OAuth/session tokens and the
 * encrypted API keys are dropped, and raw FIT files (binary, re-downloadable
 * from Garmin) are listed but not embedded.
 *
 * Deletion: every user table cascades from `user` (checked against the live
 * schema on 2026-11-03), so deleting the user row deletes everything.
 */

/** Tables keyed by user_id. Fixed list, never user input. */
const USER_TABLES = [
  'account',
  'activity_debriefs',
  'activity_durability',
  'activity_workout_links',
  'ai_insights',
  'ai_usage_log',
  'athlete_metrics',
  'athlete_profiles',
  'athlete_threshold_history',
  'coach_notes',
  'coach_threads',
  'garmin_activities',
  'garmin_config',
  'garmin_daily',
  'garmin_fit_files',
  'intervals_icu_config',
  'intervals_icu_wellness',
  'intervals_icu_workouts',
  'plan_reflow_decisions',
  'plan_week_drafts',
  'race_courses',
  'race_results',
  'races',
  'reconciliation_matches',
  'reconciliation_tasks',
  'session_logs',
  'sync_jobs',
  'testing_history',
  'threshold_suggestions',
  'training_plans',
  'user_consents',
  'weekly_checkins',
  'weekly_reviews',
  'workout_library',
  'workout_pushes',
] as const

/** Children reached through a parent table's ids. */
const CHILD_TABLES = [
  { table: 'plan_sessions', fk: 'plan_id', parent: 'training_plans' },
  { table: 'plan_weeks', fk: 'plan_id', parent: 'training_plans' },
  { table: 'plan_races', fk: 'plan_id', parent: 'training_plans' },
  { table: 'plan_snapshots', fk: 'plan_id', parent: 'training_plans' },
  { table: 'custom_workouts', fk: 'plan_id', parent: 'training_plans' },
  { table: 'session_schedule_overrides', fk: 'plan_id', parent: 'training_plans' },
  { table: 'coach_thread_messages', fk: 'thread_id', parent: 'coach_threads' },
  { table: 'coach_actions', fk: 'thread_id', parent: 'coach_threads' },
] as const

/** Columns that are secrets or binary blobs, per table. */
const OMIT: Record<string, string[]> = {
  account: ['password', 'access_token', 'refresh_token', 'id_token', 'access_token_expires_at', 'refresh_token_expires_at'],
  garmin_config: ['api_key_encrypted'],
  intervals_icu_config: ['api_key_encrypted'],
  garmin_fit_files: ['fit'],
}

type Row = Record<string, unknown>

function strip(table: string, rows: Row[]): Row[] {
  const omit = OMIT[table]
  if (!omit) return rows
  return rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !omit.includes(k))))
}

export async function exportUserData(userId: string) {
  const db = useDb()
  const [user] = await db
    .select({
      id: schema.user.id,
      name: schema.user.name,
      email: schema.user.email,
      createdAt: schema.user.createdAt,
      timezone: schema.user.timezone,
      preferredUnits: schema.user.preferredUnits,
    })
    .from(schema.user)
    .where(eq(schema.user.id, userId))

  const tables: Record<string, Row[]> = {}
  for (const t of USER_TABLES) {
    const res = await db.execute(sql`select * from ${sql.identifier(t)} where user_id = ${userId}`)
    tables[t] = strip(t, res.rows as Row[])
  }
  for (const c of CHILD_TABLES) {
    const ids = (tables[c.parent] ?? []).map((r) => r.id)
    if (!ids.length) {
      tables[c.table] = []
      continue
    }
    const res = await db.execute(
      sql`select * from ${sql.identifier(c.table)} where ${sql.identifier(c.fk)} in (${sql.join(
        ids.map((id) => sql`${id}`),
        sql`, `,
      )})`,
    )
    tables[c.table] = strip(c.table, res.rows as Row[])
  }

  return {
    format: 'triplan-export',
    version: 1,
    exportedAt: new Date().toISOString(),
    notes: [
      'Passwords, sign-in tokens and connected-service API keys are not included.',
      'garmin_fit_files lists your original activity files without their binary content; Garmin Connect keeps the originals.',
    ],
    user: user ?? null,
    tables,
  }
}

/** Deletes the user and, by cascade, every row TriPlan holds for them. */
export async function deleteUserAccount(userId: string): Promise<void> {
  await useDb().delete(schema.user).where(eq(schema.user.id, userId))
}

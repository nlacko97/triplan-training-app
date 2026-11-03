/**
 * Rolling plans from the command line (same services as the API).
 *
 *   npx tsx server/scripts/week-fill.ts --user <id> --outline tmp/plan-seed/plan6-outline.json [--apply] [--overwrite]
 *   npx tsx server/scripts/week-fill.ts --user <id> --fill <week> [--context "travelling Wed"]
 *   npx tsx server/scripts/week-fill.ts --user <id> --accept <draftId> [--push]
 *
 * --outline writes the outline weeks (phase, hours, focus, notes) and the
 * generation input into the user's ACTIVE plan and switches it to rolling.
 * Existing plan_weeks rows are kept unless --overwrite. Without --apply it only
 * prints what it would write. --fill drafts a week (one or two OpenAI calls)
 * and prints it; nothing changes in the plan until --accept.
 */
import 'dotenv/config'

// Services throw h3's createError, a Nitro auto-import that tsx doesn't have.
;(globalThis as Record<string, unknown>).createError = (o: { statusCode?: number; statusMessage?: string }) =>
  Object.assign(new Error(o.statusMessage ?? 'error'), o)

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : undefined
}
const flag = (name: string) => process.argv.includes(name)

type OutlineFile = {
  input: unknown
  weeks: Array<{ week: number; phase: string; hours: number; focus: string; notes: string | null }>
}

async function main() {
  const userId = arg('--user')
  if (!userId) throw new Error('--user is required')
  const { and, eq } = await import('drizzle-orm')
  const { useDb, schema } = await import('../db/client')
  const db = useDb()

  const outlinePath = arg('--outline')
  if (outlinePath) {
    const fs = await import('node:fs')
    const { planGenerationInputSchema } = await import('~~/shared/schemas/plan')
    const file = JSON.parse(fs.readFileSync(outlinePath, 'utf8')) as OutlineFile
    const input = planGenerationInputSchema.parse(file.input)
    const plan = await db.query.trainingPlans.findFirst({
      where: and(eq(schema.trainingPlans.userId, userId), eq(schema.trainingPlans.status, 'active')),
    })
    if (!plan) throw new Error('no active plan')
    const existing = await db.query.planWeeks.findMany({ where: eq(schema.planWeeks.planId, plan.id) })
    const have = new Set(existing.map((w) => w.weekNumber))
    const rows = file.weeks
      .filter((w) => w.week >= 1 && w.week <= plan.weeksCount && (flag('--overwrite') || !have.has(w.week)))
      .map((w) => ({
        planId: plan.id,
        weekNumber: w.week,
        phase: w.phase as 'base' | 'build' | 'peak' | 'taper' | 'race' | 'recovery',
        targetLoad: Math.round(w.hours * 60),
        focus: w.focus,
        notes: w.notes,
      }))
    console.log(`plan ${plan.id} "${plan.name}": ${rows.length} week(s) to write, ${existing.length} already there`)
    for (const r of rows) console.log(`  wk ${String(r.weekNumber).padStart(2)} ${r.phase.padEnd(8)} ${(r.targetLoad / 60).toFixed(1).padStart(4)} h  ${r.focus}`)
    if (!flag('--apply')) {
      console.log('(dry run; add --apply)')
      return
    }
    await db.transaction(async (tx) => {
      for (const r of rows) {
        await tx
          .insert(schema.planWeeks)
          .values(r)
          .onConflictDoUpdate({
            target: [schema.planWeeks.planId, schema.planWeeks.weekNumber],
            set: { phase: r.phase, targetLoad: r.targetLoad, focus: r.focus, notes: r.notes },
          })
      }
      await tx
        .update(schema.trainingPlans)
        .set({
          generationInput: input as unknown as Record<string, unknown>,
          generationMeta: { ...(plan.generationMeta ?? {}), fillMode: 'rolling' },
        })
        .where(eq(schema.trainingPlans.id, plan.id))
    })
    console.log('applied')
    return
  }

  const fillWeekN = arg('--fill')
  if (fillWeekN) {
    const { fillWeek } = await import('../services/plan/weekFill')
    const t0 = Date.now()
    const draft = await fillWeek({ userId, weekNumber: Number(fillWeekN), context: arg('--context') ?? null })
    const s = draft.summary
    console.log(`draft ${draft.id} · week ${draft.weekNumber} (${s.weekOf}) · ${((Date.now() - t0) / 1000).toFixed(0)} s · retried: ${s.retried}`)
    console.log(`${s.minutes} min (target ${s.targetMinutes}) · est load ${s.estLoad} · hard days ${s.hardDays}`)
    console.log(`rationale: ${draft.rationale}`)
    for (const i of s.issues) console.log(`  ! ${i.severity}: ${i.message}`)
    for (const x of draft.sessions) {
      console.log(`\n${x.date} ${x.slot} ${x.type} · ${x.durationMin}' · ${x.intent} · ${x.title}`)
      if (x.description) console.log(`  ${x.description}`)
      if (x.workoutText) console.log(x.workoutText.split('\n').map((l) => `    ${l}`).join('\n'))
      for (const f of x.fixes) console.log(`  fix: ${f.path}: ${f.message}`)
      for (const p of x.problems) console.log(`  PROBLEM: ${p.message}`)
    }
    return
  }

  const acceptId = arg('--accept')
  if (acceptId) {
    const { acceptWeekDraft } = await import('../services/plan/weekDraft')
    const res = await acceptWeekDraft(userId, Number(acceptId), { push: flag('--push') })
    console.log(JSON.stringify({ created: res.created, replaced: res.replaced, kept: res.kept, pushed: res.pushed, warnings: res.warnings }, null, 2))
    return
  }
  throw new Error('nothing to do: pass --outline, --fill or --accept')
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })

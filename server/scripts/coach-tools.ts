/**
 * Call the coaching tools against a real athlete's data, the way an agent would.
 *
 *   npx tsx server/scripts/coach-tools.ts --user <id> --list
 *   npx tsx server/scripts/coach-tools.ts --user <id> get_activities '{"days":7}'
 *   npx tsx server/scripts/coach-tools.ts --user <id> --all        # smoke-run every read tool
 *   npx tsx server/scripts/coach-tools.ts --schemas anthropic|openai
 *
 * Prints each result as JSON with its approximate token count. Read tools only
 * read; propose_* tools return proposals and write nothing.
 */
import 'dotenv/config'
import { createCoachData } from '../services/coachTools/data'
import { COACH_TOOLS, runTool, toolsOfKind } from '../services/coachTools/registry'
import { toAnthropicTools, toOpenAITools } from '../services/coachTools/adapters'
import { approxTokens } from '../services/coachTools/format'

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : undefined
}

async function main() {
  const schemas = arg('--schemas')
  if (schemas) {
    const out = schemas === 'openai' ? toOpenAITools(COACH_TOOLS) : toAnthropicTools(COACH_TOOLS)
    console.log(JSON.stringify(out, null, 2))
    console.error(`~${approxTokens(out)} tokens for ${out.length} tool definitions`)
    return
  }
  if (process.argv.includes('--list')) {
    for (const t of COACH_TOOLS) console.log(`${t.kind.padEnd(7)} ${t.name}`)
    return
  }
  const userId = arg('--user')
  if (!userId) throw new Error('--user <id> is required')
  const data = await createCoachData(userId)
  const ctx = { data }

  const run = async (name: string, args: unknown) => {
    const t0 = Date.now()
    const res = await runTool(name, args, ctx)
    const body = res.ok ? res.output : { error: res.error }
    console.log(`\n=== ${name} ${JSON.stringify(args)}  (~${approxTokens(body)} tokens, ${Date.now() - t0} ms)`)
    console.log(JSON.stringify(body, null, 2))
    return body
  }

  if (process.argv.includes('--all')) {
    const acts = (await run('get_activities', { days: 14 })) as { rows?: (string | number | null)[][] }
    const rows = acts.rows ?? []
    const pick = (sport: string) => rows.filter((r) => r[2] === sport).at(-1)?.[1] as string | undefined
    for (const t of toolsOfKind('read')) {
      if (t.name === 'get_activities') continue
      if (t.name === 'get_activity_detail') {
        for (const s of ['run', 'bike']) if (pick(s)) await run(t.name, { id: pick(s) })
      } else if (t.name === 'get_swim_sets') {
        if (pick('swim')) await run(t.name, { ids: [pick('swim')] })
      } else if (t.name === 'find_similar_sessions') {
        if (pick('run')) await run(t.name, { id: pick('run') })
      } else await run(t.name, {})
    }
    return
  }

  const name = process.argv.slice(2).find((a, i, all) => !a.startsWith('--') && all[i - 1] !== '--user')
  if (!name) throw new Error('give a tool name, --all or --list')
  const rawArgs = process.argv[process.argv.indexOf(name) + 1]
  await run(name, rawArgs && !rawArgs.startsWith('--') ? JSON.parse(rawArgs) : {})
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err)
    process.exit(1)
  })

/**
 * Season Wrapped from the command line.
 *
 *   npx tsx server/scripts/wrapped.ts --user <id> [--year 2026]            # facts only, printed (no DB write, no AI)
 *   npx tsx server/scripts/wrapped.ts --user <id> --build [--force]        # upsert the recap row incl. the story (cheap model)
 */
import 'dotenv/config'
import { loadWrapped } from '../services/wrapped/load'
import { getOrBuildRecap } from '../services/wrapped/service'
import { storyFacts, unsupportedNumbers } from '../services/wrapped/story'
import type { WrappedData } from '~~/shared/schemas/wrapped'

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : undefined
}

async function main() {
  const userId = arg('--user')
  if (!userId) throw new Error('--user <id> required')
  const year = Number(arg('--year') ?? new Date().getFullYear())
  if (process.argv.includes('--build')) {
    const row = await getOrBuildRecap(userId, year, { force: process.argv.includes('--force') })
    console.log(JSON.stringify({ model: row.model, costUsd: row.costUsd, updatedAt: row.updatedAt }, null, 2))
    console.log('\n' + row.story)
    console.log('\nunsupported numbers:', unsupportedNumbers(row.story ?? '', storyFacts(row.data as unknown as WrappedData), year))
  } else {
    console.log(JSON.stringify(await loadWrapped(userId, year), null, 2))
  }
  process.exit(0)
}
main().catch((e) => {
  console.error(e)
  process.exit(1)
})

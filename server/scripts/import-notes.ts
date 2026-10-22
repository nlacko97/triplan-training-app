/**
 * Import notebook notes from a JSON file (an array of NoteCreateInput) as
 * source 'import'. Dry run by default: prints what would be written.
 *
 *   npx tsx server/scripts/import-notes.ts --user <id> --file tmp/notebook-seed-laszlo.json [--apply]
 *
 * Notes whose kind + title already exist for the athlete (any status) are skipped,
 * so re-running is safe.
 */
import 'dotenv/config'
import fs from 'node:fs'
import { z } from 'zod'
import { useDb, schema } from '../db/client'
import { eq } from 'drizzle-orm'
import { noteCreateSchema } from '../../shared/schemas/notes'
import { createNote } from '../services/notes/service'
import { userToday } from '../services/technique/load'

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : undefined
}

async function main() {
  const userId = arg('--user')
  const file = arg('--file')
  if (!userId || !file) throw new Error('usage: --user <id> --file <notes.json> [--apply]')
  const notes = z.array(noteCreateSchema).parse(JSON.parse(fs.readFileSync(file, 'utf8')))
  const existing = await useDb()
    .select({ kind: schema.coachNotes.kind, title: schema.coachNotes.title })
    .from(schema.coachNotes)
    .where(eq(schema.coachNotes.userId, userId))
  const seen = new Set(existing.map((n) => `${n.kind}|${n.title}`))
  const apply = process.argv.includes('--apply')
  const today = await userToday(userId)
  let written = 0
  for (const n of notes) {
    const dup = seen.has(`${n.kind}|${n.title}`)
    console.log(`${dup ? 'skip ' : apply ? 'write' : 'would'} ${n.kind.padEnd(19)} ${n.effectiveDate ?? '          '} ${n.title}`)
    if (dup || !apply) continue
    await createNote(userId, n, 'import', today)
    written++
  }
  console.log(apply ? `\n${written} note(s) written.` : `\nDry run: ${notes.length} note(s). Re-run with --apply to write.`)
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err)
    process.exit(1)
  })

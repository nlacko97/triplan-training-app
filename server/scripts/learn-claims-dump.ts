/**
 * Learn claim review without an API: prints each article's claims (the same
 * split learn-claims.ts sends to the model) next to the notes of the sources
 * it cites, so a reviewer (a person, or Claude in a Claude Code session) can
 * judge every claim with the same rubric (INSTRUCTIONS in learn-claims.ts:
 * supported / advice / needs_source / overreach / contradicted). Free.
 *
 *   npx tsx server/scripts/learn-claims-dump.ts --only self-talk,race-nerves
 *   npx tsx server/scripts/learn-claims-dump.ts --section mind
 */
import { readLearnFiles } from '../services/learn/disk'
import { buildLibraryInput } from '../services/learn/build'
import { extractClaims } from '../../shared/learn/claims'
import { gradeScaleOf } from '../../shared/learn/schema'

const arg = (name: string) => {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : undefined
}
const only = arg('--only')?.split(',').map((s) => s.trim())
const section = arg('--section')
if (!only && !section) {
  console.error('Pass --only slug,slug or --section id')
  process.exit(2)
}

const lib = buildLibraryInput(readLearnFiles())
for (const { article } of lib.articles) {
  const fm = article.frontMatter
  if (!fm || (only && !only.includes(fm.slug)) || (section && fm.section !== section)) continue
  console.log(`\n##### ${fm.slug} | ${gradeScaleOf(fm)} ${fm.evidence} | tldr: ${fm.tldr}`)
  for (const k of fm.sources) console.log(`  [${k}] ${lib.sources[k]?.note.replace(/\s+/g, ' ').trim()}`)
  for (const c of extractClaims(article)) {
    if (c.id.startsWith('go-deeper')) continue
    console.log(`  ${c.id}${c.keys.length ? ' {' + c.keys.join(',') + '}' : ''}${c.grade ? ' [' + c.grade + ']' : ''}: ${c.prose}`)
  }
}

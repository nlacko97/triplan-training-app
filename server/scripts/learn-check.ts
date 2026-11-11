/**
 * Learn content check: the same editorial rules as tests/unit/learn.test.ts,
 * plus per-article stats, and an opt-in network pass that resolves every DOI
 * and URL in content/learn/_sources.yaml.
 *
 *   npx tsx server/scripts/learn-check.ts           # rules + stats (offline)
 *   npx tsx server/scripts/learn-check.ts --doi     # also resolve DOIs / URLs
 */
import { readLearnFiles } from '../services/learn/disk'
import { buildLibraryInput } from '../services/learn/build'
import { bodyWords, checkLibrary, expectedReadMinutes } from '../../shared/learn/check'
import { proseText } from '../../shared/learn/parse'

const lib = buildLibraryInput(readLearnFiles())

console.log('Articles')
for (const { path, article } of lib.articles) {
  const fm = article.frontMatter
  if (!fm) {
    console.log(`  ${path}: invalid front-matter`)
    continue
  }
  const words = bodyWords(article)
  const tldr = proseText(fm.tldr).split(/\s+/).filter(Boolean).length
  console.log(`  ${path}  ${words} words (≈${expectedReadMinutes(words)} min, says ${fm.readMinutes})  TL;DR ${tldr} words  ${article.citations.length} sources cited  [${fm.status}]`)
}

const problems = checkLibrary(lib)
if (problems.length) {
  console.log(`\n${problems.length} problem(s)`)
  for (const p of problems) console.log(`  ${p.file} [${p.rule}] ${p.message}`)
} else console.log('\nAll checks pass.')

if (process.argv.includes('--doi')) {
  console.log('\nResolving sources')
  let bad = 0
  for (const [key, s] of Object.entries(lib.sources)) {
    const url = s.doi ? `https://doi.org/${s.doi}` : s.url
    if (!url) {
      console.log(`  ${key}: ${s.isbn ? `ISBN ${s.isbn}` : `repo path ${s.path}`} (not checked)`)
      continue
    }
    // doi.org answers a known DOI with a redirect; publishers often block bots after that, so don't follow.
    // 15 s timeout and one retry: publishers' servers are slow or flaky now and then.
    const head = () => fetch(url, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(15_000) }).catch((e: Error) => ({ status: 0, statusText: e.message }))
    let res = await head()
    if (res.status === 0 || res.status >= 500) res = await head()
    const ok = s.doi ? res.status >= 300 && res.status < 400 : res.status > 0 && res.status < 400
    if (!ok) bad++
    console.log(`  ${ok ? 'ok ' : 'BAD'} ${key}: ${res.status} ${url}`)
  }
  if (bad) problems.push({ file: '_sources.yaml', rule: 'doi-resolves', message: `${bad} source(s) did not resolve` })
}

process.exit(problems.length ? 1 : 0)

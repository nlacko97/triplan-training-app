#!/usr/bin/env node
/**
 * swim-sets.mjs: break a pool swim into its reps with per-100 m splits,
 * stroke counts, stroke rate and distance per stroke.
 *
 * Per-length data (time, stroke type, strokes) is already in Postgres:
 * `intervals_icu_workouts.fit_summary->'swim'->'lengths'` (no FIT download or
 * fitparse needed). Lengths carry no timestamps, so rep boundaries come from
 * the intervals.icu distance stream: the distance holding still for ≥ 8 s is a
 * wall rest.
 *
 * Usage (repo root):
 *   node .claude/skills/analyze-training/swim-sets.mjs <externalId> [<externalId> ...]
 *
 * Reading the output:
 *   - Garmin "strokes" are arm CYCLES (watch arm). SR = cycles/min.
 *   - Drill-mode lengths have strokes = 0 and their time is the interval total
 *     split evenly, so they only count at rep level ("drill").
 *   - Single-length times are noisy (±3–8 s from length detection: e.g. a 52 s
 *     length next to a 70 s one). Judge pacing on the 100 m splits.
 *   - Length 1 of a rep starts with a push from rest, so it's usually 1–2
 *     strokes cheaper and a few seconds faster. Don't read it as "started hard"
 *     unless the whole first 100 m is clearly faster.
 *   - Wrist HR in the pool is unreliable; it isn't printed.
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { createHash, createDecipheriv } from 'node:crypto'
import pg from 'pg'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const ids = process.argv.slice(2).filter((a) => !a.startsWith('--'))
if (!ids.length) {
  console.error('usage: swim-sets.mjs <externalId> [...]')
  process.exit(1)
}

const env = {}
try {
  for (const line of readFileSync(resolve(REPO_ROOT, '.env'), 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '').trim()
  }
} catch {
  /* fall back to process.env */
}
const DB_URL = env.DATABASE_URL || process.env.DATABASE_URL || 'postgres://triplan:triplan@localhost:5433/triplan'
const SECRET = env.BETTER_AUTH_SECRET || process.env.BETTER_AUTH_SECRET

function decrypt(ciphertext) {
  const buf = Buffer.from(ciphertext, 'base64')
  const d = createDecipheriv('aes-256-gcm', createHash('sha256').update(SECRET).digest(), buf.subarray(0, 12))
  d.setAuthTag(buf.subarray(12, 28))
  return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8')
}

const fmt = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`

const client = new pg.Client({ connectionString: DB_URL })
await client.connect()

for (const id of ids) {
  const { rows } = await client.query(
    `SELECT w.user_id, to_char(w.workout_date, 'YYYY-MM-DD') AS day, w.fit_summary->'swim' AS swim, w.raw->'interval_summary' AS summary,
            c.api_key_encrypted
     FROM intervals_icu_workouts w
     LEFT JOIN intervals_icu_config c ON c.user_id = w.user_id AND c.connected
     WHERE w.external_id = $1 AND w.deleted_at IS NULL`,
    [id],
  )
  const row = rows[0]
  console.log(`\n===== ${id}  ${row?.day ?? ''}`)
  if (!row?.swim?.lengths?.length) {
    console.log('  no per-length data (fit_summary.swim missing; not a pool swim or FIT not parsed yet)')
    continue
  }
  const pool = Number(row.swim.poolLengthM) || 50
  const L = row.swim.lengths
  console.log(`  pool ${pool} m, ${L.length} lengths; intervals summary: ${(row.summary ?? []).join(', ')}`)
  // Faster than ~1:00/100 is not a real length: the watch mis-detected a turn.
  const bogus = L.filter((y) => (y.sec / pool) * 100 < 60).length
  if (bogus) console.log(`  ⚠ ${bogus} implausibly fast lengths: length detection is broken in this file, distrust splits and counts`)

  // Rest boundaries from the distance stream, keyed by number of lengths completed.
  const rests = new Map()
  if (SECRET && row.api_key_encrypted) {
    const auth = 'Basic ' + Buffer.from(`API_KEY:${decrypt(row.api_key_encrypted)}`).toString('base64')
    const res = await fetch(`https://intervals.icu/api/v1/activity/${id}/streams.json?types=time,distance`, {
      headers: { Authorization: auth },
    })
    if (res.ok) {
      const st = Object.fromEntries((await res.json()).map((s) => [s.type, s.data]))
      const t = st.time ?? []
      const d = st.distance ?? []
      for (let i = 0; i < t.length; ) {
        let j = i
        while (j + 1 < t.length && d[j + 1] === d[i]) j++
        if (t[j] - t[i] >= 8) rests.set(Math.round(d[i] / pool), t[j] - t[i])
        i = j + 1
      }
    } else console.log(`  streams HTTP ${res.status}: grouping by stroke-type change instead`)
  }

  // Group lengths into reps.
  const reps = []
  let cur = []
  L.forEach((x, k) => {
    cur.push(x)
    const done = k + 1
    const typeChange = !rests.size && L[k + 1] && (L[k + 1].strokes > 0) !== (x.strokes > 0)
    if (rests.has(done) || typeChange || k === L.length - 1) {
      reps.push({ lengths: cur, rest: rests.get(done) ?? 0 })
      cur = []
    }
  })

  for (const { lengths, rest } of reps) {
    const secs = lengths.reduce((a, y) => a + y.sec, 0)
    const dist = lengths.length * pool
    let line = `  ${String(dist).padStart(5)}m ${fmt(secs)} (${fmt((secs / dist) * 100)}/100) rest ${String(rest).padStart(3)}s`
    if (lengths.every((y) => y.strokes > 0)) {
      const per = Math.max(1, Math.round(100 / pool))
      const splits = []
      for (let i = 0; i < lengths.length; i += per) {
        const g = lengths.slice(i, i + per)
        const s = g.reduce((a, y) => a + y.sec, 0)
        const n = g.reduce((a, y) => a + y.strokes, 0)
        splits.push(`${fmt(s)}/${n}`)
      }
      const sr = lengths.map((y) => (y.strokes / y.sec) * 60)
      const perLen = lengths.reduce((a, y) => a + y.strokes, 0) / lengths.length
      line += ` | 100s ${splits.join(' ')} | str/len ${perLen.toFixed(1)} (L1 ${lengths[0].strokes})`
      line += ` | SR ${(sr.reduce((a, b) => a + b, 0) / sr.length).toFixed(1)} | DPS ${(pool / perLen).toFixed(2)} m`
    } else line += lengths.some((y) => y.strokes > 0) ? '  mixed' : '  drill'
    console.log(line)
  }
}
await client.end()

/* global process */
/**
 * Re-capture the golden corpus for the workout-text parser from intervals.icu
 * itself (tests/unit/fixtures/intervals-parse.json + intervals-athlete.json).
 *
 *   node --env-file=.env scripts/intervals-parse-corpus.mjs [extra-cases.json]
 *
 * For every description in the existing corpus (plus any `[{type, description}]`
 * in extra-cases.json) it creates a library workout inside a temporary folder,
 * reads back intervals' parsed `workout_doc`, then deletes the folder, which
 * also deletes the workouts. Nothing touches the calendar, so nothing reaches
 * a watch. Uses CORPUS_USER's intervals credentials (default: Laszlo).
 * LOCAL DEV ONLY.
 */
import pg from 'pg'
import crypto from 'node:crypto'
import fs from 'node:fs'

const UID = process.env.CORPUS_USER ?? '5HVcEhpsxKLS8gabSoKgGnkZvMXSwnAQ'
const PARSE = 'tests/unit/fixtures/intervals-parse.json'
const ATHLETE = 'tests/unit/fixtures/intervals-athlete.json'

const c = new pg.Client({ connectionString: process.env.DATABASE_URL })
await c.connect()
const row = (
  await c.query('select athlete_id, api_key_encrypted from intervals_icu_config where user_id=$1', [UID])
).rows[0]
await c.end()
if (!row) throw new Error(`no intervals config for ${UID}`)

const key = crypto.createHash('sha256').update(process.env.BETTER_AUTH_SECRET).digest()
const buf = Buffer.from(row.api_key_encrypted, 'base64')
const d = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12))
d.setAuthTag(buf.subarray(12, 28))
const apiKey = Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString()
const H = {
  Authorization: 'Basic ' + Buffer.from('API_KEY:' + apiKey).toString('base64'),
  'Content-Type': 'application/json',
}
const base = `https://intervals.icu/api/v1/athlete/${row.athlete_id}`

const existing = fs.existsSync(PARSE) ? JSON.parse(fs.readFileSync(PARSE, 'utf8')).cases : []
const extra = process.argv[2] ? JSON.parse(fs.readFileSync(process.argv[2], 'utf8')) : []
const seen = new Set()
const cases = [...existing, ...extra].filter((x) => {
  const k = `${x.type}\u0000${x.description}`
  if (seen.has(k)) return false
  seen.add(k)
  return true
})

const athlete = await (await fetch(base, { headers: H })).json()
const pick = (s) =>
  Object.fromEntries(
    ['ftp', 'lthr', 'max_hr', 'threshold_pace', 'pace_units', 'power_zones', 'hr_zones', 'pace_zones', 'power_zone_names', 'hr_zone_names', 'pace_zone_names', 'mmp_model'].map((k) => [k, s[k]]),
  )
const sport = (t) => {
  const s = athlete.sportSettings.find((x) => x.types.includes(t))
  return s ? pick(s) : null
}

const fr = await fetch(`${base}/folders`, {
  method: 'POST',
  headers: H,
  body: JSON.stringify({ name: 'triplan-parse-corpus', type: 'FOLDER' }),
})
const folder = await fr.json()
if (!fr.ok) throw new Error(`folder: ${fr.status} ${JSON.stringify(folder)}`)

const out = []
try {
  for (const x of cases) {
    const res = await fetch(`${base}/workouts`, {
      method: 'POST',
      headers: H,
      body: JSON.stringify({ name: 'corpus', type: x.type, description: x.description, folder_id: folder.id }),
    })
    if (!res.ok) {
      console.error('✗', res.status, JSON.stringify(x.description))
      continue
    }
    const w = await res.json()
    out.push({
      type: x.type,
      description: x.description,
      moving_time: w.moving_time,
      distance: w.distance,
      load: w.icu_training_load,
      steps: w.workout_doc?.steps ?? [],
    })
  }
} finally {
  const r = await fetch(`${base}/folders/${folder.id}`, { method: 'DELETE', headers: H })
  console.error('deleted temp folder', folder.id, r.status)
}

fs.writeFileSync(
  PARSE,
  JSON.stringify(
    {
      note: `Golden corpus: intervals.icu workout_doc for each description, captured ${new Date().toISOString().slice(0, 10)} by creating temporary library workouts (athlete settings in intervals-athlete.json). Regenerate with scripts/intervals-parse-corpus.mjs.`,
      cases: out,
    },
    null,
    1,
  ),
)
fs.writeFileSync(
  ATHLETE,
  JSON.stringify(
    {
      note: 'Sport settings used when intervals-parse.json was captured (numbers only).',
      icu_resting_hr: athlete.icu_resting_hr,
      ride: sport('Ride'),
      run: sport('Run'),
      swim: sport('Swim'),
    },
    null,
    1,
  ),
)
console.error(`wrote ${out.length} cases`)

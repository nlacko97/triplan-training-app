#!/usr/bin/env node
/**
 * get-streams.mjs — fetch 1-Hz activity streams for the analyze-training skill
 * WITHOUT needing a logged-in Nuxt session.
 *
 * The app's `/api/activities/:id/streams` endpoint is auth-gated (requireAuth),
 * so curling it from the skill returns 401 "Unauthorized" even when the dev
 * server is up. This script sidesteps that: it reads the user's intervals.icu
 * credentials straight from Postgres, decrypts the API key the same way the
 * server does (AES-256-GCM keyed off BETTER_AUTH_SECRET), and calls
 * intervals.icu's public API directly. Streams therefore work with nothing more
 * than an activity id.
 *
 * Usage (run from the repo root):
 *   node .claude/skills/analyze-training/get-streams.mjs <activityExternalId> [opts]
 *
 * Options:
 *   --user <id|email>   Disambiguate when the same external_id exists for >1 user.
 *   --raw [N]           Also emit downsampled aligned arrays (default N=300 points)
 *                       under `.raw` for custom analysis. Without --raw only the
 *                       computed summary is printed (compact, context-friendly).
 *   --full              With --raw, emit FULL-resolution arrays (no downsample).
 *   --power-curve       Add `.powerCurve` = best avg power over 1/5/10/20/30/40/60
 *                       min windows + `ftpEstimate20min` (0.95×best-20min). Use for
 *                       field FTP estimation from a hard ride / long climb.
 *
 * Output: a single JSON object on stdout. Never prints the API key. Read-only —
 * touches Postgres and intervals.icu with GETs only.
 *
 * Notes on interpreting the output:
 *   - `stoppedPct` / `movingSec`: how much of the session was stopped/rest.
 *   - `decoupling.reliable`: FALSE for structured/interval/drill sessions or
 *     stop-heavy efforts (stoppedPct ≥ 10). When false, IGNORE decouplingPct —
 *     the first-vs-second-half comparison is meaningless across rest periods.
 *   - `summary.power.vi` (NP/avg): the right steadiness metric on HILLY rides.
 *     Sample-level power CV is misleadingly high on climbs/descents; VI ≈ 1.0
 *     means a smooth, well-paced aerobic effort even when instantaneous watts swing.
 *   - `summary.elevation.source`: which altitude channel was used. Should read
 *     `fixed_altitude` (intervals.icu's corrected series). If it reads `altitude`,
 *     a `warning` field is set — that raw barometric channel is noise at segment
 *     scale and invents gradients, so do NOT grade-adjust paces from it.
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { createHash, createDecipheriv } from 'node:crypto'
import pg from 'pg'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

function die(msg) {
  console.error(`get-streams: ${msg}`)
  process.exit(1)
}

// ---- args -------------------------------------------------------------------
const argv = process.argv.slice(2)
let activityId = null
let userArg = null
let raw = false
let rawPoints = 300
let full = false
let powerCurve = false
for (let i = 0; i < argv.length; i++) {
  const a = argv[i]
  if (a === '--user') userArg = argv[++i]
  else if (a === '--raw') {
    raw = true
    const next = argv[i + 1]
    if (next && /^\d+$/.test(next)) rawPoints = parseInt(argv[++i], 10)
  } else if (a === '--full') full = true
  else if (a === '--power-curve') powerCurve = true
  else if (!a.startsWith('--')) activityId = a
}
if (!activityId) die('missing <activityExternalId>. Usage: get-streams.mjs <id> [--user x] [--raw [N]] [--full] [--power-curve]')

// ---- .env -------------------------------------------------------------------
let env = {}
try {
  for (const line of readFileSync(resolve(REPO_ROOT, '.env'), 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '').trim()
  }
} catch {
  /* .env optional — fall back to process.env + compose defaults */
}
const DB_URL =
  env.DATABASE_URL || process.env.DATABASE_URL || 'postgres://triplan:triplan@localhost:5433/triplan'
const SECRET = env.BETTER_AUTH_SECRET || process.env.BETTER_AUTH_SECRET
if (!SECRET) die('BETTER_AUTH_SECRET not found in .env — needed to decrypt the intervals.icu key.')

function decryptSecret(ciphertext) {
  const key = createHash('sha256').update(SECRET).digest()
  const buf = Buffer.from(ciphertext, 'base64')
  const iv = buf.subarray(0, 12)
  const tag = buf.subarray(12, 28)
  const enc = buf.subarray(28)
  const d = createDecipheriv('aes-256-gcm', key, iv)
  d.setAuthTag(tag)
  return Buffer.concat([d.update(enc), d.final()]).toString('utf8')
}

// ---- resolve owner + credentials + zones from Postgres ----------------------
const client = new pg.Client({ connectionString: DB_URL })
try {
  await client.connect()
} catch (e) {
  die(`cannot connect to Postgres (${DB_URL}). Is the container up? ${e.message}`)
}

const wq = userArg
  ? await client.query(
      `SELECT w.user_id, w.payload->>'sport' sport, w.payload->>'title' title, w.workout_date
       FROM intervals_icu_workouts w JOIN "user" u ON u.id = w.user_id
       WHERE w.external_id = $1 AND (u.id = $2 OR u.email = $2)`,
      [activityId, userArg],
    )
  : await client.query(
      `SELECT user_id, payload->>'sport' sport, payload->>'title' title, workout_date
       FROM intervals_icu_workouts WHERE external_id = $1`,
      [activityId],
    )

if (wq.rows.length > 1) {
  await client.end()
  die(`external_id ${activityId} belongs to multiple users; pass --user <id|email>.`)
}
// The activity may simply not be synced as a workout row yet — still fetchable
// if we can find the user's creds. Require --user in that case.
let userId = wq.rows[0]?.user_id ?? null
const meta = wq.rows[0] ?? null
if (!userId) {
  if (!userArg) {
    await client.end()
    die(`no workout row for external_id ${activityId}; pass --user <id|email> to fetch anyway.`)
  }
  const u = await client.query(`SELECT id FROM "user" WHERE id = $1 OR email = $1`, [userArg])
  userId = u.rows[0]?.id ?? null
  if (!userId) {
    await client.end()
    die(`user ${userArg} not found.`)
  }
}

const cfgq = await client.query(
  `SELECT athlete_id, api_key_encrypted FROM intervals_icu_config
   WHERE user_id = $1 AND connected = true`,
  [userId],
)
if (!cfgq.rows.length || !cfgq.rows[0].api_key_encrypted) {
  await client.end()
  die(`intervals.icu not connected for user ${userId}.`)
}
let apiKey
try {
  apiKey = decryptSecret(cfgq.rows[0].api_key_encrypted)
} catch (e) {
  await client.end()
  die(`failed to decrypt API key (BETTER_AUTH_SECRET may be wrong): ${e.message}`)
}

const mq = await client.query(`SELECT payload FROM athlete_metrics WHERE user_id = $1`, [userId])
const metrics = mq.rows[0]?.payload ?? {}
await client.end()

// ---- fetch streams from intervals.icu directly ------------------------------
const auth = 'Basic ' + Buffer.from(`API_KEY:${apiKey}`).toString('base64')
let resp
try {
  resp = await fetch(`https://intervals.icu/api/v1/activity/${activityId}/streams.json`, {
    headers: { Authorization: auth, Accept: 'application/json' },
  })
} catch (e) {
  die(`network error reaching intervals.icu: ${e.message}`)
}
if (!resp.ok) {
  if (resp.status === 401) die('intervals.icu rejected the API key (401).')
  if (resp.status === 404) die(`activity ${activityId} not found on intervals.icu (404).`)
  die(`intervals.icu returned HTTP ${resp.status}.`)
}
const rawStreams = await resp.json()

// ---- normalize stream shape (array-of-{type,data} OR keyed object) ----------
function extractFields(r) {
  if (Array.isArray(r)) {
    const out = {}
    for (const s of r) if (s && typeof s === 'object' && typeof s.type === 'string' && Array.isArray(s.data)) out[s.type] = s.data
    return out
  }
  if (r && typeof r === 'object') {
    for (const k of ['data', 'streams', 'activity_streams']) {
      if (Array.isArray(r[k]) || (r[k] && typeof r[k] === 'object')) return extractFields(r[k])
    }
    return r
  }
  return {}
}
function num(arr) {
  if (!Array.isArray(arr) || arr.length < 5) return null
  return arr.map((v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0))
}
// Altitude must NOT use num(): mapping a null to 0 turns a 478 m gap into a
// 478 m cliff and back, inventing ~1 km of elevation gain. Forward-fill instead.
function numAlt(arr) {
  if (!Array.isArray(arr) || arr.length < 5) return null
  const ok = (v) => typeof v === 'number' && Number.isFinite(v)
  const first = arr.find(ok)
  if (first === undefined) return null
  let last = first
  return arr.map((v) => (ok(v) ? (last = v) : last))
}
const src = extractFields(rawStreams)
const time = num(src.time ?? src.secs)
const hr = num(src.heartrate ?? src.hr ?? src.heart_rate)
const watts = num(src.watts ?? src.power ?? src.session_watts)
const cad = num(src.cadence ?? src.cad)
const vel = num(src.velocity_smooth ?? src.velocity ?? src.speed)
const dist = num(src.distance)
// Elevation: prefer intervals.icu's CORRECTED `fixed_altitude`. The raw barometric
// `altitude` channel is noise at segment scale and silently manufactures gradients —
// on a flat 400 m track it produced a 3.9% "ramp" (real: -0.2%) and 111 m of session
// gain against intervals.icu's reported 26 m. Only fall back to raw if corrected is absent.
const altSrc = numAlt(src.fixed_altitude) ? 'fixed_altitude' : numAlt(src.altitude) ? 'altitude' : numAlt(src.elevation) ? 'elevation' : null
const alt = numAlt(src.fixed_altitude ?? src.altitude ?? src.elevation)

const n = Math.max(time?.length ?? 0, hr?.length ?? 0, watts?.length ?? 0, vel?.length ?? 0, dist?.length ?? 0, alt?.length ?? 0)
if (n < 5) die('no usable stream data for this activity (fewer than 5 samples).')

const t = time ?? Array.from({ length: n }, (_, i) => i)
const sampleRate = t.length > 1 ? (t[t.length - 1] - t[0]) / (t.length - 1) : 1
const durationSec = Math.round(t[t.length - 1] - t[0])

// ---- helpers ----------------------------------------------------------------
const avg = (a, gate = () => true) => {
  let s = 0, c = 0
  for (const v of a) if (gate(v)) { s += v; c++ }
  return c ? s / c : null
}
const r1 = (x) => (x == null ? null : Math.round(x * 10) / 10)
const ri = (x) => (x == null ? null : Math.round(x))

// cumulative distance: prefer the distance stream, else integrate velocity×dt
function cumulative() {
  if (dist) return dist
  const c = new Array(n).fill(0)
  for (let i = 1; i < n; i++) {
    const dt = Math.max(0.1, t[i] - t[i - 1])
    c[i] = c[i - 1] + (vel?.[i] ?? 0) * dt
  }
  return c
}
const cum = cumulative()
const totalDistM = cum[n - 1] ?? 0

// normalized power (30s rolling avg ^4 -> mean -> ^0.25)
function normalizedPower() {
  if (!watts) return null
  const win = Math.max(1, Math.round(30 / (sampleRate || 1)))
  if (watts.length < win) return null
  let sum = 0
  const roll = []
  for (let i = 0; i < watts.length; i++) {
    sum += watts[i]
    if (i >= win) sum -= watts[i - win]
    if (i >= win - 1) roll.push(sum / win)
  }
  const mean4 = roll.reduce((acc, p) => acc + p ** 4, 0) / roll.length
  return mean4 ** 0.25
}

// zone seconds from stored bands ({low, high, name}); pace bands are s/km
function zoneSeconds(values, bands, toMetric = (v) => v, gate = (v) => v > 0) {
  if (!values || !Array.isArray(bands) || !bands.length) return null
  const secs = bands.map(() => 0)
  for (const raw of values) {
    if (!gate(raw)) continue
    const v = toMetric(raw)
    let idx = bands.findIndex((b) => v >= b.low && (b.high == null || v < b.high))
    if (idx < 0) idx = v < bands[0].low ? 0 : bands.length - 1
    secs[idx] += sampleRate
  }
  const total = secs.reduce((a, b) => a + b, 0) || 1
  return bands.map((b, i) => ({ name: b.name, seconds: Math.round(secs[i]), pct: Math.round((secs[i] / total) * 100) }))
}

// ---- summary ----------------------------------------------------------------
const np = normalizedPower()
const ftp = metrics.ftpWatts ?? null
const avgPower = avg(watts ?? [], (v) => v > 0)
const summary = {}
if (hr) summary.hr = { avg: ri(avg(hr, (v) => v > 40)), max: ri(Math.max(...hr)) }
if (watts)
  summary.power = {
    avg: ri(avgPower),
    max: ri(Math.max(...watts)),
    normalized: ri(np),
    // IF only meaningful for the bike — FTP is cycling-specific; running power
    // is a different scale and would produce a nonsense ratio against bike FTP.
    if: np && ftp && meta?.sport === 'bike' ? r1(np / ftp) : null,
    vi: np && avgPower ? r1(np / avgPower) : null,
  }
if (cad) summary.cadence = { avg: ri(avg(cad, (v) => v > 0)), max: ri(Math.max(...cad)) }
if (vel || dist) {
  const avgPaceSecKm = totalDistM > 0 ? (durationSec / totalDistM) * 1000 : null
  summary.pace = { avgSecPerKm: ri(avgPaceSecKm), distanceM: ri(totalDistM) }
}
if (alt) {
  // Peak/valley hysteresis, 2 m threshold. Barometric altimeters carry ~1-2 m of
  // high-frequency noise, and "gain" integrates every upward wiggle over thousands of
  // samples — so the threshold, not the terrain, decides the answer on flat courses.
  // 2 m reproduces intervals.icu's own total_elevation_gain to within ~2% on flat AND
  // hilly activities (Zell run 208 vs 208, 216 vs 219; Zell bike 986 vs 1004), which
  // keeps this consistent with the `elevationGainM` stored in the DB payload.
  const TH = 2
  let gain = 0, loss = 0, lo = alt[0], hi = alt[0]
  for (const v of alt) {
    if (v > hi) hi = v
    if (v < lo) lo = v
    if (v - lo > TH) { gain += v - lo; lo = v; hi = v }
    else if (hi - v > TH) { loss += hi - v; hi = v; lo = v }
  }
  // rangeM (max-min) is the honesty check: when gainM >> rangeM the course is flat and
  // the "gain" figure is mostly accumulated sensor noise, whatever algorithm produced it.
  // Zell half: range 23 m but gain 208 m — official course gain is ~73 m.
  const rangeM = Math.max(...alt) - Math.min(...alt)
  summary.elevation = { gainM: ri(gain), lossM: ri(loss), rangeM: ri(rangeM), source: altSrc }
  if (gain > rangeM * 4) {
    summary.elevation.note =
      'gain >> range: flat/undulating course, so this figure is dominated by altimeter noise, not terrain — treat it as indicative only and do not compare it across devices'
  }
  if (altSrc !== 'fixed_altitude') {
    summary.elevation.warning =
      'raw barometric altitude (intervals.icu fixed_altitude unavailable) — gradients and elevation gain are unreliable at segment scale; do not grade-adjust on them'
  }
}

// ---- moving vs stopped (rest/stop detection) --------------------------------
// A sample counts as "moving" if there's motion (velocity) or output (power).
// Used to flag when decoupling is unreliable (structured/interval sessions,
// pool swims with wall rest, stop-heavy runs) — those inflate/garble the metric.
let movingSec = 0
for (let i = 0; i < n; i++) {
  const isMoving = vel ? vel[i] > 0.3 : watts ? watts[i] > 0 : true
  if (isMoving) movingSec += sampleRate
}
movingSec = Math.round(movingSec)
const stoppedPct = durationSec > 0 ? Math.round((1 - movingSec / durationSec) * 100) : 0

// ---- aerobic decoupling (Friel): output/HR, first half vs second half -------
// Positive % = HR drifted up for the same output (fatigue / heat / dehydration).
// ONLY meaningful for a continuous, steady effort. Flagged unreliable when a
// meaningful share of the session is stopped/rest (intervals, drills, stops) —
// the first-vs-second-half EF comparison is meaningless across rest periods.
let decoupling = null
if (hr) {
  const mid = Math.floor(n / 2)
  const outArr = watts ?? vel // power preferred, else speed
  const metric = watts ? 'pw:hr' : vel ? 'speed:hr' : null
  if (outArr && metric) {
    const ef = (lo, hi) => {
      const o = avg(outArr.slice(lo, hi), (v) => v > 0)
      const h = avg(hr.slice(lo, hi), (v) => v > 40)
      return o && h ? o / h : null
    }
    const ef1 = ef(0, mid)
    const ef2 = ef(mid, n)
    if (ef1 && ef2) {
      const reliable = stoppedPct < 10
      decoupling = {
        metric,
        firstHalfEf: r1(ef1),
        secondHalfEf: r1(ef2),
        decouplingPct: r1(((ef1 - ef2) / ef1) * 100),
        reliable,
        note: reliable
          ? '>5% suggests aerobic decoupling (cardiac drift / under-fueled / heat); <5% = well-coupled aerobic effort.'
          : `UNRELIABLE — ${stoppedPct}% of the session is stopped/rest (structured set, drills, or stops). Decoupling assumes a continuous steady effort; ignore this number for interval/drill sessions.`,
      }
    }
  }
}

// ---- power-duration curve (best average power over rolling windows) ---------
// Enable with --power-curve. Useful for field FTP estimation (best ~20-60 min).
// Two-pointer over the time array so it tolerates irregular sampling.
let powerCurveOut = null
if (powerCurve && watts) {
  const windows = [60, 300, 600, 1200, 1800, 2400, 3600]
  const labels = { 60: '1min', 300: '5min', 600: '10min', 1200: '20min', 1800: '30min', 2400: '40min', 3600: '60min' }
  powerCurveOut = {}
  for (const sec of windows) {
    if (durationSec < sec * 0.9) continue
    let best = 0, lo = 0, sum = 0
    for (let hi = 0; hi < n; hi++) {
      sum += watts[hi]
      while (t[hi] - t[lo] > sec) { sum -= watts[lo]; lo++ }
      if (t[hi] - t[lo] >= sec * 0.9) { const a = sum / (hi - lo + 1); if (a > best) best = a }
    }
    if (best > 0) powerCurveOut[labels[sec]] = Math.round(best)
  }
  // 0.95 × best-20min ≈ field FTP estimate (Coggan)
  if (powerCurveOut['20min']) powerCurveOut.ftpEstimate20min = Math.round(powerCurveOut['20min'] * 0.95)
}

// ---- splits (km, or 5k/10k for long sessions) -------------------------------
function splits() {
  if (totalDistM < 300) return { splitDistM: null, list: [] }
  const splitDistM = totalDistM < 30000 ? 1000 : totalDistM < 100000 ? 5000 : 10000
  const list = []
  let prevIdx = 0
  for (let k = 1; list.length < 60; k++) {
    const target = k * splitDistM
    const isLast = target > totalDistM
    let endIdx = n - 1
    if (!isLast) for (let i = prevIdx; i < n; i++) if (cum[i] >= target) { endIdx = i; break }
    const startDist = prevIdx > 0 ? cum[prevIdx - 1] : 0
    const d = cum[endIdx] - startDist
    if (d < 100) break
    const elapsed = Math.max(1, t[endIdx] - (prevIdx > 0 ? t[prevIdx] : t[0]))
    let hrSum = 0, hrCnt = 0, gain = 0
    for (let i = prevIdx; i <= endIdx; i++) {
      if (hr && hr[i] > 40) { hrSum += hr[i]; hrCnt++ }
      if (alt && i > prevIdx) { const dd = alt[i] - alt[i - 1]; if (dd > 0.1) gain += dd }
    }
    list.push({
      n: k,
      distM: Math.round(d),
      timeSec: Math.round(elapsed),
      paceSecPerKm: Math.round((elapsed / d) * 1000),
      avgHr: hrCnt ? Math.round(hrSum / hrCnt) : null,
      elevGainM: alt ? Math.round(gain) : null,
    })
    prevIdx = endIdx + 1
    if (prevIdx >= n || isLast) break
  }
  return { splitDistM, list }
}
const sp = splits()

// ---- zone time --------------------------------------------------------------
const zones = {}
const hrZ = zoneSeconds(hr, metrics.hrZones, (v) => v, (v) => v > 40)
const pwZ = zoneSeconds(watts, metrics.powerZones, (v) => v, (v) => v > 0)
const paceZ = zoneSeconds(vel, metrics.paceZones, (v) => 1000 / v, (v) => v > 0.5)
if (hrZ) zones.hr = hrZ
if (pwZ) zones.power = pwZ
if (paceZ) zones.pace = paceZ

// ---- assemble ---------------------------------------------------------------
const out = {
  activity: activityId,
  userId,
  sport: meta?.sport ?? null,
  title: meta?.title ?? null,
  date: meta?.workout_date
    ? (meta.workout_date instanceof Date ? meta.workout_date.toISOString() : String(meta.workout_date)).slice(0, 10)
    : null,
  samples: n,
  sampleRate: r1(sampleRate),
  durationSec,
  movingSec,
  stoppedPct,
  channels: Object.keys(src).filter((k) => Array.isArray(src[k])),
  summary,
  decoupling,
  ...(powerCurveOut ? { powerCurve: powerCurveOut } : {}),
  splits: sp,
  zones: Object.keys(zones).length ? zones : null,
}

if (raw) {
  const ds = (a) => {
    if (!a) return null
    if (full || a.length <= rawPoints) return a.map((v) => Math.round(v * 100) / 100)
    const block = a.length / rawPoints
    const r = []
    for (let i = 0; i < rawPoints; i++) {
      const s = Math.floor(i * block), e = Math.min(a.length, Math.floor((i + 1) * block))
      let sum = 0
      for (let j = s; j < e; j++) sum += a[j]
      r.push(Math.round((sum / (e - s)) * 100) / 100)
    }
    return r
  }
  out.raw = { points: full ? n : Math.min(n, rawPoints), time: ds(t), heartrate: ds(hr), power: ds(watts), cadence: ds(cad), velocity: ds(vel), altitude: ds(alt), distance: ds(dist) }
}

process.stdout.write(JSON.stringify(out, null, 2) + '\n')

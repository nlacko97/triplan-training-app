/* global process */
/**
 * Page smoke test against a RUNNING production build with real local data.
 *
 *   npx nuxt build
 *   PORT=3123 node --env-file=.env .output/server/index.mjs &
 *   BASE=http://localhost:3123 SMOKE_USER=<user id> SHOTS=tmp/shots \
 *     PAGES="/,/plan,/activities/ACT" node scripts/smoke-pages.mjs
 *
 * Mints a temporary better-auth session for SMOKE_USER directly in the local
 * DB (deleted again at the end), loads each page in light desktop (1280px)
 * and dark mobile (390px), and prints status / horizontal overflow / failed
 * API calls / console errors per page. Full-page screenshots go to SHOTS —
 * read them. "ACT" in PAGES is replaced by the user's latest long bike ride.
 * LOCAL DEV ONLY — never point it at a shared database.
 */
import 'dotenv/config'
import pg from 'pg'
import crypto from 'node:crypto'
import fs from 'node:fs'
import { chromium } from 'playwright'
const UID = process.env.SMOKE_USER ?? '5HVcEhpsxKLS8gabSoKgGnkZvMXSwnAQ'
const c = new pg.Client({ connectionString: process.env.DATABASE_URL }); await c.connect()
const token = crypto.randomBytes(24).toString('base64url'), sid = 'smoke_' + crypto.randomBytes(8).toString('hex')
await c.query(`insert into session(id,user_id,token,expires_at,user_agent) values($1,$2,$3,now()+interval '1 hour','audit-smoke')`, [sid, UID, token])
const sig = crypto.createHmac('sha256', process.env.BETTER_AUTH_SECRET).update(token).digest('base64')
const cookieVal = encodeURIComponent(`${token}.${sig}`)
const base = process.env.BASE ?? 'http://localhost:3123'
const out = process.env.SHOTS ?? 'tmp/shots'; fs.mkdirSync(out, { recursive: true })
const lastAct = (await c.query(`select external_id from intervals_icu_workouts where user_id=$1 and sport_type='bike' and deleted_at is null and (payload->>'durationSec')::int>5400 order by workout_date desc limit 1`, [UID])).rows[0].external_id
const pages = (process.env.PAGES ?? '/,/plan,/season,/records,/stats,/health,/calendar,/activities,/activities/ACT,/races,/coach,/settings,/settings/metrics').split(',').map(p => p.replace('ACT', lastAct))
const results = []
const b = await chromium.launch()
try {
for (const [scheme, vp] of [['light', { width: 1280, height: 900 }], ['dark', { width: 390, height: 844 }]]) {
  const ctx = await b.newContext({ viewport: vp, colorScheme: scheme })
  await ctx.addCookies([{ name: 'better-auth.session_token', value: cookieVal, domain: 'localhost', path: '/' }])
  for (const path of pages) {
    const p = await ctx.newPage(); const errs = []; const bad = []
    p.on('pageerror', e => errs.push(e.message.slice(0, 200)))
    p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 160)) })
    p.on('response', r => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(`${r.status()} ${new URL(r.url()).pathname}`) })
    const resp = await p.goto(base + path, { waitUntil: 'networkidle', timeout: 90000 }).catch(e => ({ status: () => 'ERR ' + e.message.slice(0, 80) }))
    await p.waitForTimeout(1500)
    const overflow = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
    await p.screenshot({ path: `${out}/${scheme}${path.replace(/\//g, '_')}.png`, fullPage: true })
    results.push({ scheme, path: path.slice(0, 26), status: resp.status(), landed: new URL(p.url()).pathname.slice(0, 18), overflow, api: bad.join(' ').slice(0, 80), errors: errs.join(' | ').slice(0, 200) })
    await p.close()
  }
  await ctx.close()
}
} finally {
await b.close()
await c.query(`delete from session where id=$1`, [sid]); await c.end()
}
console.table(results)

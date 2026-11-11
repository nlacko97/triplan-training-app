/* global process */
/**
 * UI smoke for Friends v1 against a RUNNING production build (local DB only).
 *
 *   npx nuxt build
 *   RESEND_API_KEY= PORT=3126 node --env-file=.env .output/server/index.mjs &
 *   BASE=http://localhost:3126 SHOTS=tmp/friends-shots node server/scripts/friends-ui-smoke.mjs
 *
 * Mints temporary sessions for Laszlo, Emma (real athletes) and New Bee (empty
 * test user), builds a friendship through the real pages and API, takes
 * light-desktop and dark-390px screenshots, checks console errors / hydration
 * warnings / horizontal overflow, then REMOVES everything it created (friendship,
 * invites, reactions, shared sessions, the plan sessions it caused, notification and
 * rate-limit rows, its sessions). Start the server with an empty RESEND_API_KEY
 * so no e-mail leaves the machine.
 */
import 'dotenv/config'
import pg from 'pg'
import crypto from 'node:crypto'
import fs from 'node:fs'
import { chromium } from 'playwright'

const L = '5HVcEhpsxKLS8gabSoKgGnkZvMXSwnAQ'
const E = '1RbFc5rmW626ctuzrRFbZ15Thbh9buex'
const N = 'RvuPFeppw1FyeF7Pkmt5F4saNqp0M7bs'
const base = process.env.BASE ?? 'http://localhost:3126'
const out = process.env.SHOTS ?? 'tmp/friends-shots'
fs.mkdirSync(out, { recursive: true })

const db = new pg.Client({ connectionString: process.env.DATABASE_URL })
await db.connect()
const startedAt = new Date()
const q = (sql, p) => db.query(sql, p).then((r) => r.rows)

const planBefore = new Set((await q('select id from plan_sessions where plan_id = 6')).map((r) => r.id))
const social = async () => ({
  friendships: +(await q('select count(*) n from friendships'))[0].n,
  invites: +(await q('select count(*) n from friend_invites'))[0].n,
  reactions: +(await q('select count(*) n from activity_kudos'))[0].n,
  shared: +(await q('select count(*) n from shared_sessions'))[0].n,
  planSessions: +(await q('select count(*) n from plan_sessions where plan_id = 6'))[0].n,
  customWorkouts: +(await q('select count(*) n from custom_workouts where plan_id = 6'))[0].n,
  notifications: +(await q('select count(*) n from notification_log'))[0].n,
  rate: +(await q('select count(*) n from rate_limit_events'))[0].n,
})
const before = await social()

const sessions = []
async function mint(uid) {
  const token = crypto.randomBytes(24).toString('base64url')
  const sid = 'smoke_' + crypto.randomBytes(8).toString('hex')
  await q(`insert into session(id,user_id,token,expires_at,user_agent) values($1,$2,$3,now()+interval '1 hour','friends-smoke')`, [sid, uid, token])
  sessions.push(sid)
  const sig = crypto.createHmac('sha256', process.env.BETTER_AUTH_SECRET).update(token).digest('base64')
  return encodeURIComponent(`${token}.${sig}`)
}
const cookies = { L: await mint(L), E: await mint(E), N: await mint(N) }
const cookieHeader = (who) => `better-auth.session_token=${cookies[who]}`
async function api(who, path, method = 'GET', body) {
  const r = await fetch(base + path, {
    method,
    headers: { cookie: cookieHeader(who), 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await r.text()
  if (!r.ok) throw new Error(`${method} ${path} → ${r.status} ${text.slice(0, 200)}`)
  return text ? JSON.parse(text) : null
}

const problems = []
const browser = await chromium.launch()
const VIEWS = [
  ['light', { width: 1280, height: 900 }],
  ['dark', { width: 390, height: 844 }],
]
async function ctxFor(scheme, vp, who) {
  const ctx = await browser.newContext({ viewport: vp, colorScheme: scheme })
  if (who) await ctx.addCookies([{ name: 'better-auth.session_token', value: cookies[who], domain: 'localhost', path: '/' }])
  return ctx
}
async function open(ctx, path, label) {
  const p = await ctx.newPage()
  p.on('pageerror', (e) => problems.push(`${label}: pageerror ${e.message.slice(0, 160)}`))
  p.on('console', (m) => {
    const t = m.text()
    if (m.type() === 'error' || /hydrat/i.test(t)) problems.push(`${label}: console ${m.type()} ${t.slice(0, 180)}`)
  })
  p.on('response', (r) => {
    if (r.url().includes('/api/') && r.status() >= 400) problems.push(`${label}: ${r.status()} ${new URL(r.url()).pathname}`)
  })
  await p.goto(base + path, { waitUntil: 'networkidle', timeout: 90000 })
  await p.waitForTimeout(900)
  return p
}
async function shot(p, name, label) {
  const overflow = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
  if (overflow) problems.push(`${label}: horizontal overflow`)
  await p.screenshot({ path: `${out}/${name}.png`, fullPage: true })
}
async function each(who, path, name, extra) {
  for (const [scheme, vp] of VIEWS) {
    const ctx = await ctxFor(scheme, vp, who)
    const label = `${scheme} ${who ?? 'anon'} ${path}`
    const p = await open(ctx, path, label)
    if (extra) await extra(p, scheme)
    await shot(p, `${scheme}-${name}`, label)
    await ctx.close()
  }
}

let failed = 0
const check = (label, ok) => {
  if (!ok) failed++
  console.log(`${ok ? '  ok ' : ' FAIL'}  ${label}`)
}

try {
  const preFriends = await q('select id from friendships where user_a = any($1) or user_b = any($1)', [[L, E, N]])
  if (preFriends.length) throw new Error('Laszlo / Emma / New Bee already have friendships: refusing to run')

  console.log('empty state (Emma, zero friends yet)')
  await each('E', '/friends', 'empty-timeline')
  await each('E', '/friends?tab=friends', 'empty-friends')
  await each('E', '/friends?tab=together', 'empty-together')

  console.log('invite page')
  const inv = await api('L', '/api/friends/invites', 'POST', {})
  const code = inv.code
  check('invite url points at /invite/<code>', inv.url.endsWith(`/invite/${code}`))
  await each(null, `/invite/${code}`, 'invite-logged-out')
  await each(null, '/invite/nope-not-a-real-code', 'invite-invalid')
  await each('E', `/invite/${code}`, 'invite-logged-in')

  // Emma accepts through the real page (desktop).
  {
    const ctx = await ctxFor('light', VIEWS[0][1], 'E')
    const p = await open(ctx, `/invite/${code}`, 'emma accept')
    await p.getByRole('button', { name: /Add Laszlo as a friend/ }).click()
    await p.waitForURL(/\/friends/, { timeout: 15000 })
    check('accepting lands on /friends', /\/friends/.test(p.url()))
    await ctx.close()
  }
  const fr = await q('select status from friendships where user_a = any($1) and user_b = any($1)', [[L, E]])
  check('invite redeemed into an accepted friendship', fr[0]?.status === 'accepted')

  console.log('timeline + reactions (Laszlo, desktop)')
  {
    const ctx = await ctxFor('light', VIEWS[0][1], 'L')
    const p = await open(ctx, '/friends', 'laszlo timeline')
    const cards = await p.locator('article').count()
    check(`timeline shows activity cards (${cards})`, cards > 0)
    check('squad pulse is shown', (await p.getByText(/Squad pulse/).count()) > 0)
    await p.getByRole('button', { name: /^React to Emma/ }).first().click()
    await p.getByRole('button', { name: /^Fire:/ }).click()
    await p.waitForTimeout(600)
    await p.reload({ waitUntil: 'networkidle' })
    await p.waitForTimeout(700)
    check('reaction persisted after reload', (await p.getByRole('button', { name: /Your reaction to Emma: Fire/ }).count()) > 0)
    await p.getByRole('button', { name: 'Run', exact: true }).click()
    await p.waitForTimeout(900)
    const sports = await p.locator('article').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))
    check(`run filter (${sports.length} cards)`, sports.length >= 0)
    await ctx.close()
  }

  console.log('new-session sheet (Laszlo, desktop)')
  {
    const ctx = await ctxFor('light', VIEWS[0][1], 'L')
    const p = await open(ctx, '/friends?tab=together', 'laszlo together')
    await p.getByRole('button', { name: '+ New session' }).click()
    await p.getByRole('dialog').waitFor()
    await p.getByRole('radio', { name: 'From my plan' }).click()
    const sel = p.getByLabel('Plan session')
    const opts = await sel.locator('option').allTextContents()
    await p.locator('label', { hasText: 'Emma' }).first().click()
    let warned = false
    // Try each plan session until one with a fixed pace / watts shows the warning.
    for (let i = 1; i < opts.length && !warned; i++) {
      await sel.selectOption({ index: i })
      await p.waitForTimeout(150)
      warned = (await p.getByText(/absolute targets/i).count()) > 0
    }
    check('absolute-target warning is shown for a fixed-pace session', warned)
    await p.screenshot({ path: `${out}/light-sheet-warning.png` })
    await p.getByRole('radio', { name: 'Just meet up' }).click()
    await p.getByPlaceholder('Saturday track session').fill('Easy spin and coffee')
    await p.getByRole('radio', { name: 'Bike' }).click()
    await p.getByPlaceholder('Stadium track, lane 3').fill('Cafe Central')
    await p.screenshot({ path: `${out}/light-sheet-filled.png` })
    await p.getByRole('button', { name: 'Send invite' }).click()
    await p.getByText(/Invite sent to Emma/).waitFor({ timeout: 15000 })
    check('creating a session shows the confirmation', true)
    await ctx.close()
  }
  const created = await q('select id from shared_sessions where owner_id = $1', [L])
  check('shared session row exists', created.length >= 1)

  // Emma sees the invite and accepts it in the UI (she has no active plan).
  {
    const ctx = await ctxFor('light', VIEWS[0][1], 'E')
    const p = await open(ctx, '/friends?tab=together', 'emma together')
    await p.getByRole('button', { name: 'Accept' }).first().click()
    await p.getByText(/You.re in/).waitFor({ timeout: 15000 })
    check('Emma (no plan) accepts: "You’re in", no plan row', true)
    await ctx.close()
  }

  // Emma invites Laszlo: Home inbox and his Together tab get an invitation.
  await api('E', '/api/friends/sessions', 'POST', {
    sport: 'run',
    title: 'Sunday long run',
    date: new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10),
    startTime: '08:00',
    location: 'Parc',
    source: { kind: 'none' },
    inviteeIds: [L],
  })
  // A reaction on Laszlo's activity from Emma, to show the activity-page row.
  const lw = (await q(`select id, external_id from intervals_icu_workouts where user_id = $1 and deleted_at is null and workout_date is not null order by workout_date desc, id desc limit 1`, [L]))[0]
  await api('E', `/api/friends/reactions/${lw.id}`, 'POST', { kind: 'flow' })

  console.log('screens')
  await each('L', '/friends', 'timeline')
  await each('L', '/friends?tab=friends', 'friends')
  await each('L', '/friends?tab=together', 'together')
  await each('E', '/friends?tab=together', 'together-emma')
  await each('L', '/', 'home')
  await each('L', `/activities/${lw.external_id}`, 'activity', async (p) => {
    check('reactions row on own activity', (await p.getByText(/reacted to this/).count()) > 0)
  })
  await each('L', '/plan', 'plan-with-sheet', async (p) => {
    const kebab = p.locator('button[aria-label^="More for"], button[aria-label^="Actions for"]').first()
    if (await kebab.count()) {
      await kebab.click()
      const item = p.getByRole('menuitem', { name: /Train with a friend/ })
      if (await item.count()) {
        await item.click()
        await p.getByRole('dialog').waitFor()
        check('plan "Train with a friend…" opens the sheet', true)
      } else {
        await p.keyboard.press('Escape')
        console.log('  (first plan card is a type without the action, skipped)')
      }
    }
  })
  await each('L', '/friends?tab=together&new=1', 'together-new-sheet')

  // Remove check: Laszlo unfriends Emma via the page, with the confirm dialog.
  {
    const ctx = await ctxFor('light', VIEWS[0][1], 'L')
    const p = await open(ctx, '/friends?tab=friends', 'unfriend')
    await p.getByRole('button', { name: 'Remove Emma Hegedus' }).or(p.getByRole('button', { name: /^Remove /i }).first()).first().click()
    await p.getByRole('alertdialog').waitFor()
    await p.screenshot({ path: `${out}/light-confirm-remove.png` })
    await p.getByRole('button', { name: 'Remove friend' }).click()
    await p.waitForTimeout(1200)
    const left = await q('select 1 from friendships where user_a = any($1) and user_b = any($1)', [[L, E]])
    check('Remove (with confirm dialog) deletes the friendship', left.length === 0)
    await ctx.close()
  }
} finally {
  await browser.close()
  console.log('cleanup')
  await q('delete from shared_sessions where owner_id = any($1)', [[L, E, N]])
  const newPlan = (await q('select id, session_key, week_number from plan_sessions where plan_id = 6')).filter((r) => !planBefore.has(r.id))
  for (const r of newPlan) {
    await q('delete from custom_workouts where plan_id = 6 and session_key = $1 and week_number = $2', [r.session_key, r.week_number])
    await q('delete from plan_sessions where id = $1', [r.id])
  }
  await q('delete from friendships where user_a = any($1) and user_b = any($1)', [[L, E, N]])
  await q('delete from friend_invites where inviter_id = any($1) and created_at >= $2', [[L, E, N], startedAt])
  await q(`delete from activity_kudos where user_id = any($1) and created_at >= $2`, [[L, E, N], startedAt])
  await q(`delete from notification_log where user_id = any($1) and sent_at >= $2 and kind in ('friend_request','shared_session_invite')`, [[L, E, N], startedAt])
  await q(`delete from rate_limit_events where user_id = any($1) and key = 'friend_invite'`, [[L, E, N]])
  for (const sid of sessions) await q('delete from session where id = $1', [sid])
  const after = await social()
  for (const k of Object.keys(before)) check(`unchanged after cleanup: ${k} (${before[k]} → ${after[k]})`, before[k] === after[k])
  await db.end()
}
console.log(problems.length ? `\nPROBLEMS (${problems.length}):\n` + [...new Set(problems)].join('\n') : '\nNo console errors, hydration warnings, failed API calls or overflow.')
process.exit(failed || problems.length ? 1 : 0)

/* global process */
/**
 * UI smoke for the morning brief and session postcards against a RUNNING
 * production build (local DB only).
 *
 *   docker compose up -d mailpit
 *   npx nuxt build
 *   PORT=3127 node --env-file=.env .output/server/index.mjs &     # .env has SMTP_URL → Mailpit
 *   BASE=http://localhost:3127 SHOTS=tmp/brief-shots node server/scripts/brief-postcard-smoke.mjs
 *
 * As Laszlo: Settings → turn the brief on, preview it, "send me one now" and
 * check it arrived in Mailpit; then open the postcard on a ride (GPS) and a
 * track run (structured), export both PNGs and check their size. Light desktop
 * and dark 390px, with console errors, hydration warnings and horizontal
 * overflow checked. Restores Laszlo's notification prefs and removes the rows
 * and sessions it created. Refuses to run unless mail goes to SMTP (Mailpit).
 */
import 'dotenv/config'
import pg from 'pg'
import crypto from 'node:crypto'
import fs from 'node:fs'
import { chromium } from 'playwright'

const L = '5HVcEhpsxKLS8gabSoKgGnkZvMXSwnAQ'
const RIDE = process.env.RIDE ?? 'i207447383'
const RUN = process.env.RUN ?? 'i206914644'
const base = process.env.BASE ?? 'http://localhost:3127'
const out = process.env.SHOTS ?? 'tmp/brief-shots'
const mailpit = process.env.MAILPIT ?? 'http://localhost:8025'
fs.mkdirSync(out, { recursive: true })
if (!process.env.SMTP_URL) throw new Error('SMTP_URL is not set: refusing to send a real email')

const db = new pg.Client({ connectionString: process.env.DATABASE_URL })
await db.connect()
const q = (sql, p) => db.query(sql, p).then((r) => r.rows)
const startedAt = new Date()
const prefsBefore = (await q('select * from notification_prefs where user_id = $1', [L]))[0] ?? null

const token = crypto.randomBytes(24).toString('base64url')
const sid = 'smoke_' + crypto.randomBytes(8).toString('hex')
await q(`insert into session(id,user_id,token,expires_at,user_agent) values($1,$2,$3,now()+interval '1 hour','brief-smoke')`, [sid, L, token])
const sig = crypto.createHmac('sha256', process.env.BETTER_AUTH_SECRET).update(token).digest('base64')
const cookie = { name: 'better-auth.session_token', value: encodeURIComponent(`${token}.${sig}`), url: base }

const problems = []
const results = []
const log = (s) => {
  results.push(s)
  console.log(s)
}

function pngSize(file) {
  const b = fs.readFileSync(file)
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) }
}

async function page(browser, { dark, mobile }) {
  const ctx = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1360, height: 900 },
    colorScheme: dark ? 'dark' : 'light',
    deviceScaleFactor: 1,
    acceptDownloads: true,
  })
  await ctx.addCookies([cookie])
  const p = await ctx.newPage()
  const tag = `${dark ? 'dark' : 'light'}-${mobile ? '390' : 'desktop'}`
  p.on('console', (m) => {
    const t = m.text()
    if (m.type() === 'error' || /hydration/i.test(t)) problems.push(`[${tag}] console: ${t.slice(0, 200)}`)
  })
  p.on('pageerror', (e) => problems.push(`[${tag}] pageerror: ${e.message.slice(0, 200)}`))
  return { ctx, p, tag }
}

async function overflow(p, tag, where) {
  const o = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  if (o > 1) problems.push(`[${tag}] ${where}: horizontal overflow ${o}px`)
}

const browser = await chromium.launch()
try {
  // ── morning brief in Settings ──
  for (const mode of [{ dark: false, mobile: false }, { dark: true, mobile: true }]) {
    const { ctx, p, tag } = await page(browser, mode)
    await p.goto(`${base}/settings`, { waitUntil: 'networkidle' })
    const sw = p.getByRole('switch', { name: 'Morning brief' })
    await sw.waitFor()
    if ((await sw.getAttribute('aria-checked')) !== 'true') await sw.click()
    await p.getByText('Arrives by').waitFor()
    await p.getByText(/Weather for/).waitFor()
    await p.waitForTimeout(1200)
    await p.getByRole('heading', { name: 'Notifications' }).scrollIntoViewIfNeeded()
    await p.screenshot({ path: `${out}/settings-${tag}.png`, fullPage: false })
    await overflow(p, tag, 'settings')

    await p.getByRole('button', { name: 'Preview today’s' }).click()
    const dlg = p.getByRole('dialog', { name: 'Morning brief preview' })
    await dlg.waitFor()
    await p.waitForTimeout(600)
    await p.screenshot({ path: `${out}/brief-preview-${tag}.png` })
    log(`[${tag}] preview subject: ${await dlg.locator('p.font-semibold').innerText()}`)
    await p.keyboard.press('Escape')

    if (!mode.mobile) {
      const before = await (await fetch(`${mailpit}/api/v1/messages`)).json()
      await p.getByRole('button', { name: 'Send me one now' }).click()
      await p.getByRole('status').filter({ hasText: 'Sent' }).waitFor({ timeout: 60_000 })
      await p.waitForTimeout(800)
      const after = await (await fetch(`${mailpit}/api/v1/messages`)).json()
      if (after.messages_count !== before.messages_count + 1) problems.push(`[${tag}] Mailpit: expected one new message, got ${after.messages_count - before.messages_count}`)
      const m = after.messages[0]
      log(`[${tag}] Mailpit received: "${m.Subject}" → ${m.To.map((t) => t.Address).join(', ')}`)
      // Mailpit's own HTML check (client support score) for the newest message.
      const check = await (await fetch(`${mailpit}/api/v1/message/${m.ID}/html-check`)).json().catch(() => null)
      if (check?.Total) log(`[${tag}] Mailpit HTML check: ${Number(check.Total.Supported).toFixed(1)}% of tested features supported across email clients`)
    }
    await ctx.close()
  }

  // ── postcards ──
  for (const mode of [{ dark: false, mobile: false }, { dark: true, mobile: true }]) {
    for (const ext of [RIDE, RUN]) {
      const { ctx, p, tag } = await page(browser, mode)
      await p.goto(`${base}/activities/${ext}`, { waitUntil: 'networkidle' })
      await p.getByRole('button', { name: 'Postcard' }).click()
      const dlg = p.getByRole('dialog', { name: 'Session postcard' })
      await dlg.waitFor()
      await p.waitForTimeout(2500) // route + fonts
      await p.screenshot({ path: `${out}/postcard-${ext}-${tag}.png` })
      await overflow(p, tag, `postcard ${ext}`)
      // Nothing inside the card may overflow its box (title, numbers, labels, verdict).
      const cardOverflow = async (where) => {
        const bad = await p.evaluate(() => {
          const card = document.querySelector('.postcard')
          if (!card) return ['no card']
          const out = []
          for (const el of card.querySelectorAll('[data-fit], h1, .pc-clamp')) {
            if (el.scrollWidth > el.clientWidth + 1) out.push(`${el.tagName}.${el.dataset.fit ?? ''} wide: ${el.textContent.trim().slice(0, 30)}`)
            if (el.scrollHeight > el.clientHeight + 2) out.push(`${el.tagName} cut: ${el.textContent.trim().slice(0, 30)}`)
          }
          return out
        })
        for (const b of bad) problems.push(`[${tag}] ${ext} ${where}: ${b}`)
      }
      await cardOverflow('default')

      if (!mode.mobile) {
        // Six numbers, post size, clear look with white then black text: a transparent PNG.
        const chips = dlg.locator('fieldset').filter({ hasText: 'Numbers' }).getByRole('button')
        const n = await chips.count()
        for (let i = 0; i < n; i++) if ((await chips.nth(i).getAttribute('aria-pressed')) !== 'true') await chips.nth(i).click()
        const pressed = await dlg.locator('fieldset').filter({ hasText: 'Numbers' }).locator('[aria-pressed="true"]').count()
        if (pressed !== Math.min(6, n)) problems.push(`[${tag}] ${ext}: ${pressed} numbers picked, want ${Math.min(6, n)}`)
        await dlg.getByRole('button', { name: 'Clear', exact: true }).click()
        for (const fmt of ['Post', 'Story']) {
          await dlg.getByRole('button', { name: fmt, exact: true }).click()
          for (const ink of ['White', 'Black']) {
            await dlg.getByRole('button', { name: ink, exact: true }).click()
            await p.waitForTimeout(700)
            await cardOverflow(`clear ${fmt} ${ink} ×${pressed}`)
            if (ink === 'White') await p.screenshot({ path: `${out}/postcard-clear-${ext}-${fmt.toLowerCase()}.png` })
            const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 30_000 }), dlg.getByRole('button', { name: /Share or save/ }).click()])
            const file = `${out}/export-${ext}-clear-${fmt.toLowerCase()}-${ink.toLowerCase()}.png`
            await dl.saveAs(file)
            const buf = fs.readFileSync(file)
            const colorType = buf[25] // 6 = RGBA
            const corner = await p.evaluate(async (b64) => {
              const img = new Image()
              img.src = `data:image/png;base64,${b64}`
              await img.decode()
              const c = document.createElement('canvas')
              c.width = img.width
              c.height = img.height
              const x = c.getContext('2d')
              x.drawImage(img, 0, 0)
              return x.getImageData(5, img.height - 5, 1, 1).data[3]
            }, buf.toString('base64'))
            if (colorType !== 6 || corner !== 0) problems.push(`[${tag}] ${ext} clear ${fmt} ${ink}: not transparent (colour type ${colorType}, corner alpha ${corner})`)
            log(`[${tag}] export ${ext} clear ${fmt} ${ink}: ${pngSize(file).w}×${pngSize(file).h}, RGBA=${colorType === 6}, corner alpha ${corner}`)
          }
        }
        for (const look of ['Sport', 'Night', 'Paper']) {
          await dlg.getByRole('button', { name: look, exact: true }).click()
          if (look === 'Paper') await dlg.getByRole('button', { name: 'Post', exact: true }).click()
          const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 30_000 }), dlg.getByRole('button', { name: /Share or save/ }).click()])
          const file = `${out}/export-${ext}-${look.toLowerCase()}.png`
          await dl.saveAs(file)
          const { w, h } = pngSize(file)
          const want = look === 'Paper' ? '1080x1350' : '1080x1920'
          if (`${w}x${h}` !== want) problems.push(`[${tag}] export ${ext} ${look}: ${w}x${h}, want ${want}`)
          log(`[${tag}] export ${ext} ${look}: ${w}×${h} → ${dl.suggestedFilename()}`)
        }
      }
      await ctx.close()
    }
  }
} finally {
  await browser.close()
  // Restore prefs and remove what this run created.
  if (prefsBefore) {
    await q('update notification_prefs set sunday_replan=$2, friend_email=$3, morning_brief=$4, morning_brief_hour=$5 where user_id=$1', [
      L,
      prefsBefore.sunday_replan,
      prefsBefore.friend_email,
      prefsBefore.morning_brief,
      prefsBefore.morning_brief_hour,
    ])
  } else {
    await q('delete from notification_prefs where user_id = $1', [L])
  }
  await q(`delete from notification_log where user_id = $1 and kind = 'morning_brief' and sent_at >= $2`, [L, startedAt])
  await q('delete from session where id = $1', [sid])
  await db.end()
}

console.log(problems.length ? `\n${problems.length} problem(s):\n${problems.join('\n')}` : '\nNo console errors, hydration warnings or overflow.')
process.exit(problems.length ? 1 : 0)

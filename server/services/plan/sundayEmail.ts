import { appUrl } from '../notifications/send'

/**
 * The Sunday re-plan email: subject, plain text and a one-column HTML body.
 * Pure, so it is easy to test. The HTML hard-codes the app's accent colour
 * (email clients have no CSS variables) and uses inline styles only.
 */

/** The app's accent (`--c-accent` in app/assets/css/main.css, light theme). */
const ACCENT = '#CE281B'
const INK = '#1a1a1a'
const MUTE = '#6b6b6b'
const LINE = '#e5e5e5'

const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** "10–16 Nov", or "28 Dec – 3 Jan" across a month. */
export function weekRangeLabel(startIso: string, endIso: string): string {
  const s = new Date(`${startIso}T00:00:00Z`)
  const e = new Date(`${endIso}T00:00:00Z`)
  if (s.getUTCMonth() === e.getUTCMonth()) return `${s.getUTCDate()}–${e.getUTCDate()} ${MONTH[e.getUTCMonth()]}`
  return `${s.getUTCDate()} ${MONTH[s.getUTCMonth()]} – ${e.getUTCDate()} ${MONTH[e.getUTCMonth()]}`
}

export type EmailSession = {
  date: string
  type: string
  title: string
  durationMin: number
  intent: string
}

/** One line per key session: "Tue · run · 60′ · Track 6×1k". Up to two hard sessions, then the longest. */
export function keySessionLines(sessions: EmailSession[], max = 4): string[] {
  const hard = sessions.filter((s) => s.intent === 'hard')
  const longest = [...sessions].filter((s) => s.type !== 'strength').sort((a, b) => b.durationMin - a.durationMin)
  const picked: EmailSession[] = []
  for (const s of [...hard.slice(0, 2), ...longest, ...hard]) {
    if (picked.length >= max) break
    if (!picked.includes(s)) picked.push(s)
  }
  picked.sort((a, b) => a.date.localeCompare(b.date))
  return picked.map((s) => {
    const day = DAY[new Date(`${s.date}T00:00:00Z`).getUTCDay()]
    return `${day} · ${s.type} · ${s.durationMin}′ · ${s.title}`
  })
}

export type SundayEmailInput = {
  weekStart: string
  weekEnd: string
  nextWeek: number
  why: string[]
  /** 'draft': a fresh draft; 'pending': a draft was already waiting; 'review': nothing to accept. */
  kind: 'draft' | 'pending' | 'review'
  sessions: EmailSession[]
}

export type SundayEmail = { subject: string; text: string; html: string; href: string }

export function buildSundayEmail(i: SundayEmailInput): SundayEmail {
  const range = weekRangeLabel(i.weekStart, i.weekEnd)
  const keys = i.kind === 'draft' ? keySessionLines(i.sessions) : []
  const subject = i.kind === 'review' ? 'Your week in review' : `Next week is ready: ${range}`
  const href = i.kind === 'review' ? '/plan' : `/plan?week=${i.nextWeek}`
  const intro =
    i.kind === 'draft'
      ? `Next week (${range}) is drafted from how last week went. Nothing changes until you accept it.`
      : i.kind === 'pending'
        ? `You have a draft for next week (${range}) waiting. Nothing changes until you accept it.`
        : 'Here is how last week went. Your plan stays as it is.'
  const button = i.kind === 'review' ? 'Open your plan' : 'Review next week'

  const text = [
    intro,
    '',
    ...i.why.map((w) => `- ${w}`),
    ...(keys.length ? ['', 'Key sessions:', ...keys.map((k) => `- ${k}`)] : []),
  ].join('\n')

  const li = (s: string) => `<li style="margin:0 0 6px 0;">${esc(s)}</li>`
  const html = `<!doctype html>
<html><body style="margin:0;padding:0;background:#ffffff;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;"><tr><td align="center" style="padding:24px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:${INK};">
<tr><td style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:${ACCENT};padding-bottom:8px;">TriPlan · ${esc(i.kind === 'review' ? 'Week in review' : range)}</td></tr>
<tr><td style="font-size:22px;font-weight:700;line-height:1.25;padding-bottom:12px;">${esc(subject)}</td></tr>
<tr><td style="font-size:15px;line-height:1.5;color:${MUTE};padding-bottom:12px;">${esc(intro)}</td></tr>
<tr><td style="font-size:15px;line-height:1.5;padding-bottom:12px;"><ul style="margin:0;padding-left:20px;">${i.why.map(li).join('')}</ul></td></tr>
${
  keys.length
    ? `<tr><td style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:${MUTE};padding:8px 0 6px 0;border-top:1px solid ${LINE};">Key sessions</td></tr>
<tr><td style="font-size:14px;line-height:1.5;padding-bottom:16px;"><ul style="margin:0;padding-left:20px;">${keys.map(li).join('')}</ul></td></tr>`
    : ''
}
<tr><td style="padding:8px 0 24px 0;"><a href="${esc(appUrl(href))}" style="display:inline-block;background:${ACCENT};color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 22px;border-radius:999px;">${esc(button)}</a></td></tr>
<tr><td style="font-size:12px;color:${MUTE};line-height:1.5;border-top:1px solid ${LINE};padding-top:12px;">You can turn these emails off in Settings → Notifications.</td></tr>
</table>
</td></tr></table>
</body></html>`

  return { subject, text, html, href }
}

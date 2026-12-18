import { ACCENT, DANGER, FONT, INK, LINE, MUTE, PAPER, POSITIVE, WARN, esc } from '../notifications/emailKit'
import { hh, summarizeWeather, type DayWeather, type WeatherFlag, type WeatherSummary } from './weather'

/**
 * The morning brief: today's session, how recovered you are, the weather for
 * it, and ONE thing to watch. Pure and deterministic (no model): every line
 * is built from numbers the app already trusts, so nothing can be invented.
 */

export type BriefLight = 'green' | 'amber' | 'red'

export type BriefSession = {
  title: string
  type: string
  durationMin: number | null
  description: string | null
  /** Compact target line, e.g. "Z2 · 140–150 bpm". */
  target: string | null
  intensity: 'hard' | 'moderate' | 'easy' | 'rest'
  done: boolean
}

export type BriefInput = {
  date: string
  firstName: string | null
  /** Absolute app origin, e.g. https://triplan.app (links in the email). */
  baseUrl: string
  /** Local hour now, so the weather window never suggests the past. */
  nowHour: number
  readiness: {
    status: BriefLight
    whyLine: string
    sleepHours: number | null
    hrvDeltaPct: number | null
    rhrDeltaPct: number | null
    tsb: number | null
    /** Wellness too old to use (no sync since `asOf`). */
    staleSince: string | null
    /** The adjustment engine's proposal for today, when it has one. */
    proposal: { headline: string; summary: string } | null
    /** Worst amber/red signal, for the watch line when nothing else wins. */
    worstSignal: string | null
  } | null
  hasPlan: boolean
  sessions: BriefSession[]
  weather: { place: string; day: DayWeather } | null
  race: { name: string; daysOut: number } | null
  /** `draft`: the soonest week with an open draft (`summarizePendingDrafts`), or null. */
  pending: { draft: PendingDraftSummary | null; debriefTitle: string | null }
  /** Learn "one idea a day" during the first weeks after sign-up (shared/learn/idea.ts). */
  idea?: { slug: string; title: string; tldr: string; readMinutes: number } | null
}

export type WatchKind = 'adjust' | 'weather' | 'stale' | 'signal' | 'debrief' | 'draft' | 'race' | 'none'

export type MorningBrief = {
  subject: string
  /** The grey preview line most inboxes show after the subject. */
  preheader: string
  text: string
  html: string
  href: string
  watch: { kind: WatchKind; text: string }
  weather: WeatherSummary | null
}

const DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const LIGHT_WORD: Record<BriefLight, string> = { green: 'Good to go', amber: 'Go a bit easier', red: 'Back off today' }
const LIGHT_COLOR: Record<BriefLight, string> = { green: POSITIVE, amber: WARN, red: DANGER }

/** Sessions that usually happen outside (a weather window makes sense). */
const INDOOR_RE = /\b(trainer|indoor|zwift|mywhoosh|rouvy|treadmill|turbo|wahoo kickr|gym)\b/i

export function isOutdoor(s: BriefSession): boolean {
  if (s.done || s.type === 'swim' || s.type === 'strength' || s.type === 'rest') return false
  return !INDOOR_RE.test(`${s.title} ${s.description ?? ''}`)
}

export function fmtDuration(min: number | null): string {
  if (!min) return ''
  const h = Math.floor(min / 60)
  const m = Math.round(min % 60)
  if (!h) return `${m}′`
  return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`
}

function dateLabel(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`)
  return `${DAY[d.getUTCDay()]} ${d.getUTCDate()} ${MONTH[d.getUTCMonth()]}`
}

function signed(n: number): string {
  return `${n > 0 ? '+' : n < 0 ? '−' : '±'}${Math.abs(Math.round(n))}`
}

/** "Sleep 7.4 h · HRV +6% · resting HR −2%" from whatever is known. */
export function recoveryFacts(r: NonNullable<BriefInput['readiness']>): string[] {
  const out: string[] = []
  if (r.sleepHours !== null) out.push(`Sleep ${r.sleepHours.toFixed(1)} h`)
  if (r.hrvDeltaPct !== null) out.push(`HRV ${signed(r.hrvDeltaPct)}% vs baseline`)
  if (r.rhrDeltaPct !== null) out.push(`resting HR ${signed(r.rhrDeltaPct)}%`)
  if (r.tsb !== null) out.push(`form (TSB) ${signed(r.tsb)}`)
  return out
}

const WEATHER_FLAG_WINS: WeatherFlag['kind'][] = ['storm', 'heat', 'ice', 'rain', 'wind']

/** An open `plan_week_drafts` row: a whole week (`draft_week`, week fill, Sunday) or one session change. */
export type PendingDraft = { kind: 'week' | 'edit'; weekOf: string; createdAt: string }

/** The draft the Plan page shows for the soonest week that has one. */
export type PendingDraftSummary = {
  kind: 'week' | 'edit'
  when: 'this' | 'next' | 'later'
  weekOf: string
}

/**
 * The soonest week (not yet over) with an open draft, and the draft the Plan
 * page shows for it: the newest one (`latestWeekDraft`), whatever its kind.
 * Older open edits to other sessions of that week wait behind it, unseen, so
 * they are not counted. On Dec 18 2026 `draft_session_edit` changes to the
 * current week were announced as "Next week's draft is waiting".
 */
export function summarizePendingDrafts(drafts: PendingDraft[], today: string): PendingDraftSummary | null {
  const live = drafts.filter((d) => addDays(d.weekOf, 6) >= today)
  if (!live.length) return null
  const weekOf = live.map((d) => d.weekOf).sort()[0]!
  const shown = live.filter((d) => d.weekOf === weekOf).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]!
  const when = weekOf <= today ? 'this' : weekOf <= addDays(today, 7) ? 'next' : 'later'
  return { kind: shown.kind, when, weekOf }
}

function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export function pendingDraftLine(p: PendingDraftSummary): string {
  const later = (() => {
    const d = new Date(`${p.weekOf}T00:00:00Z`)
    return `the week of ${d.getUTCDate()} ${MONTH[d.getUTCMonth()]}`
  })()
  const tail = 'Nothing changes until you accept it.'
  if (p.kind === 'week') {
    const what = p.when === 'this' ? 'This week’s draft is' : p.when === 'next' ? 'Next week’s draft is' : `A draft for ${later} is`
    return `${what} waiting on the Plan page. ${tail}`
  }
  const where = p.when === 'this' ? 'this week' : p.when === 'next' ? 'next week' : `in ${later}`
  return `A change to a session ${where} is waiting on the Plan page. ${tail}`
}

/**
 * The single thing to watch, in priority order:
 * a readiness change to apply > dangerous weather for an outdoor session >
 * stale wellness > a worrying signal > an unanswered debrief > a draft
 * waiting > a race close by > nothing.
 */
export function pickWatch(i: BriefInput, weather: WeatherSummary | null, outdoor: boolean): MorningBrief['watch'] {
  const r = i.readiness
  if (r?.proposal && i.sessions.some((s) => !s.done)) {
    return { kind: 'adjust', text: `${r.proposal.headline}. ${r.proposal.summary} You can apply it on Home in one tap.` }
  }
  const flag = weather?.flags.find((f) => WEATHER_FLAG_WINS.includes(f.kind) && (outdoor || f.kind === 'storm'))
  if (flag) return { kind: 'weather', text: flag.text }
  if (r?.staleSince) {
    return { kind: 'stale', text: `No sleep or HRV has synced since ${r.staleSince}, so today's call uses training load only. Open Garmin Connect to sync your watch.` }
  }
  if (r && r.status !== 'green' && r.worstSignal) return { kind: 'signal', text: r.worstSignal }
  if (i.pending.debriefTitle) return { kind: 'debrief', text: `Tell your coach how “${i.pending.debriefTitle}” felt. One tap and a line is enough.` }
  if (i.pending.draft) return { kind: 'draft', text: pendingDraftLine(i.pending.draft) }
  if (i.race && i.race.daysOut >= 0 && i.race.daysOut <= 21) {
    const when = i.race.daysOut === 0 ? 'is today' : i.race.daysOut === 1 ? 'is tomorrow' : `is in ${i.race.daysOut} days`
    return { kind: 'race', text: `${i.race.name} ${when}.` }
  }
  return { kind: 'none', text: 'Nothing flagged. Enjoy it.' }
}

/** "Track 6×1k · 75′"; the duration is left off when the title already says it ("Long ride 3h15: …"). */
export function sessionLine(s: BriefSession): string {
  const d = fmtDuration(s.durationMin)
  return d && !s.title.includes(d) ? `${s.title} · ${d}` : s.title
}

function subjectFor(i: BriefInput, open: BriefSession[]): string {
  const light = i.readiness ? LIGHT_WORD[i.readiness.status] : null
  if (!i.hasPlan) return light ? `${light} today` : 'Your morning brief'
  if (!open.length) return i.sessions.length ? `Done already. ${light ?? 'Nice work'}` : `Rest day${light ? ` · ${light.toLowerCase()}` : ''}`
  const main = [...open].sort((a, b) => (b.durationMin ?? 0) - (a.durationMin ?? 0))[0]!
  const more = open.length > 1 ? ` + ${open.length - 1} more` : ''
  return `${light ? `${light}: ` : ''}${sessionLine(main)}${more}`
}

export function buildMorningBrief(i: BriefInput): MorningBrief {
  const open = i.sessions.filter((s) => !s.done && s.type !== 'rest')
  const outdoorSessions = open.filter(isOutdoor)
  const outdoorMin = outdoorSessions.length ? Math.max(...outdoorSessions.map((s) => s.durationMin ?? 60)) : null
  const weather = i.weather ? summarizeWeather(i.weather.day, outdoorMin, i.nowHour) : null
  const watch = pickWatch(i, weather, outdoorMin !== null)
  const subject = subjectFor(i, open)
  const url = (p: string) => `${i.baseUrl.replace(/\/$/, '')}${p}`
  const href = '/'
  const coachHref = `/coach?prompt=${encodeURIComponent('Morning! Anything I should change about today’s session?')}`

  const hello = i.firstName ? `Morning, ${i.firstName}.` : 'Morning.'
  const r = i.readiness
  const facts = r ? recoveryFacts(r) : []
  const preheader = [r ? `${LIGHT_WORD[r.status]}.` : null, watch.kind !== 'none' ? watch.text : null].filter(Boolean).join(' ').slice(0, 140)

  // ── plain text ──
  const t: string[] = [hello, '']
  t.push(`TODAY · ${dateLabel(i.date)}`)
  if (!i.hasPlan) t.push('No plan yet. Generate one on the Plan page.')
  else if (!i.sessions.length) t.push('Rest day. Easy walk, eat well, sleep early.')
  for (const s of i.sessions) {
    t.push(`- ${s.done ? '[done] ' : ''}${sessionLine(s)}`)
    if (s.target) t.push(`  ${s.target}`)
  }
  if (r) {
    t.push('', `RECOVERY · ${LIGHT_WORD[r.status]}`)
    if (facts.length) t.push(facts.join(' · '))
    if (r.whyLine && r.status !== 'green') t.push(r.whyLine)
  }
  if (weather && i.weather) {
    t.push('', `WEATHER · ${i.weather.place}`, weather.line)
    if (weather.window) t.push(`Best window: ${hh(weather.window.from)}–${hh(weather.window.to)} (${weather.window.text})`)
  }
  t.push('', `WATCH · ${watch.text}`)
  if (i.race && i.race.daysOut > 21) t.push('', `${i.race.daysOut} days to ${i.race.name}.`)
  if (i.idea) t.push('', `ONE IDEA · ${i.idea.title}`, i.idea.tldr, `Read it (${i.idea.readMinutes} min): ${url(`/learn/${i.idea.slug}`)}`)
  t.push('', `Ask your coach: ${url(coachHref)}`)
  const text = t.join('\n')

  // ── HTML ──
  const eyebrow = (s: string) =>
    `<tr><td style="font-size:11px;letter-spacing:0.1em;text-transform:uppercase;color:${MUTE};padding:18px 0 6px 0;">${esc(s)}</td></tr>`
  const sessionsHtml = !i.hasPlan
    ? `<tr><td style="font-size:15px;line-height:1.5;color:${MUTE};">No plan yet. <a href="${esc(url('/plan'))}" style="color:${ACCENT};">Make one</a>.</td></tr>`
    : !i.sessions.length
      ? `<tr><td style="font-size:20px;font-weight:700;line-height:1.3;">Rest day</td></tr><tr><td style="font-size:14px;line-height:1.5;color:${MUTE};padding-top:2px;">Easy walk, eat well, sleep early.</td></tr>`
      : i.sessions
          .map(
            (s) => `<tr><td style="padding:2px 0 10px 0;">
<div style="font-size:19px;font-weight:700;line-height:1.3;${s.done ? `color:${MUTE};text-decoration:line-through;` : ''}">${esc(s.title)}${s.durationMin && !s.title.includes(fmtDuration(s.durationMin)) ? ` <span style="font-weight:500;color:${MUTE};">· ${esc(fmtDuration(s.durationMin))}</span>` : ''}</div>
${s.target ? `<div style="font-size:13px;line-height:1.5;color:${MUTE};font-family:ui-monospace,Menlo,monospace;padding-top:2px;">${esc(s.target)}</div>` : ''}
${s.description && !s.done ? `<div style="font-size:14px;line-height:1.5;color:${INK};padding-top:4px;">${esc(trim(s.description, 220))}</div>` : ''}
</td></tr>`,
          )
          .join('')

  const recoveryHtml = r
    ? `${eyebrow('Recovery')}
<tr><td style="padding-bottom:4px;"><span style="display:inline-block;width:10px;height:10px;border-radius:999px;background:${LIGHT_COLOR[r.status]};margin-right:8px;vertical-align:middle;"></span><span style="font-size:16px;font-weight:700;color:${LIGHT_COLOR[r.status]};vertical-align:middle;">${esc(LIGHT_WORD[r.status])}</span></td></tr>
${facts.length ? `<tr><td style="font-size:13px;line-height:1.6;color:${INK};font-family:ui-monospace,Menlo,monospace;">${esc(facts.join(' · '))}</td></tr>` : ''}
${r.whyLine && r.status !== 'green' ? `<tr><td style="font-size:13px;line-height:1.5;color:${MUTE};padding-top:2px;">${esc(r.whyLine)}</td></tr>` : ''}`
    : ''

  const weatherHtml =
    weather && i.weather
      ? `${eyebrow(`Weather · ${i.weather.place}`)}
<tr><td style="font-size:15px;line-height:1.5;">${esc(weather.line)}</td></tr>
${weather.window ? `<tr><td style="font-size:14px;line-height:1.5;color:${INK};padding-top:2px;">Best window for it: <b>${hh(weather.window.from)}–${hh(weather.window.to)}</b> <span style="color:${MUTE};">(${esc(weather.window.text)})</span></td></tr>` : ''}`
      : ''

  const watchHtml = `<tr><td style="padding:20px 0 4px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${PAPER};border-left:3px solid ${ACCENT};border-radius:6px;"><tr><td style="padding:12px 14px;">
<div style="font-size:11px;letter-spacing:0.1em;text-transform:uppercase;color:${ACCENT};padding-bottom:4px;">One thing to watch</div>
<div style="font-size:15px;line-height:1.5;color:${INK};">${esc(watch.text)}</div>
</td></tr></table></td></tr>`

  const raceHtml =
    i.race && i.race.daysOut > 21
      ? `<tr><td style="font-size:13px;color:${MUTE};padding-top:14px;">${i.race.daysOut} days to ${esc(i.race.name)}.</td></tr>`
      : ''

  const ideaHtml = i.idea
    ? `${eyebrow('One idea')}
<tr><td style="font-size:15px;font-weight:700;line-height:1.4;">${esc(i.idea.title)}</td></tr>
<tr><td style="font-size:14px;line-height:1.5;color:${INK};padding-top:2px;">${esc(i.idea.tldr)} <a href="${esc(url(`/learn/${i.idea.slug}`))}" style="color:${ACCENT};text-decoration:none;font-weight:600;">Read it (${i.idea.readMinutes} min) →</a></td></tr>`
    : ''

  const html = `<!doctype html>
<html><head><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"></head>
<body style="margin:0;padding:0;background:#ffffff;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;"><tr><td align="center" style="padding:24px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;font-family:${FONT};color:${INK};">
<tr><td style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:${ACCENT};padding-bottom:6px;">TriPlan · ${esc(dateLabel(i.date))}</td></tr>
<tr><td style="font-size:24px;font-weight:800;line-height:1.2;padding-bottom:4px;">${esc(hello)}</td></tr>
${eyebrow('Today')}
${sessionsHtml}
${recoveryHtml}
${weatherHtml}
${watchHtml}
${raceHtml}
${ideaHtml}
<tr><td style="padding:22px 0 8px 0;">
<a href="${esc(url(href))}" style="display:inline-block;background:${ACCENT};color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 22px;border-radius:999px;">Open today</a>
<a href="${esc(url(coachHref))}" style="display:inline-block;color:${ACCENT};text-decoration:none;font-weight:600;font-size:15px;padding:12px 8px 12px 18px;">Ask your coach →</a>
</td></tr>
<tr><td style="font-size:12px;color:${MUTE};line-height:1.5;border-top:1px solid ${LINE};padding-top:12px;">You get this because the morning brief is on. Change the time or turn it off in <a href="${esc(url('/settings'))}" style="color:${MUTE};">Settings → Notifications</a>.</td></tr>
</table>
</td></tr></table>
</body></html>`

  return { subject, preheader, text, html, href, watch, weather }
}

function trim(s: string, max: number): string {
  const one = s.replace(/\s+/g, ' ').trim()
  return one.length <= max ? one : `${one.slice(0, max - 1).replace(/\s+\S*$/, '')}…`
}

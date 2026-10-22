import type {
  FindingSeverity,
  IntensityModel,
  ReviewFinding,
  SessionOutcome,
  WeeklyReviewMetrics,
} from './types'

/**
 * Deterministic plain-language findings. Each rule emits at most one finding
 * with a priority; the top 3–5 are kept (warnings first). No LLM involved, so
 * the same metrics always read the same way.
 */

type Candidate = ReviewFinding & { priority: number }

const SEVERITY_RANK: Record<FindingSeverity, number> = { warn: 0, info: 1, positive: 2 }

const MODEL_LABEL: Record<IntensityModel, string> = {
  polarized: 'polarized (mostly easy with a hard top end)',
  pyramidal: 'pyramidal (mostly easy, some moderate, little hard)',
  threshold: 'threshold-heavy (lots of moderate/hard time)',
  unknown: 'unclear',
}

const SPORT_LABEL: Record<string, string> = {
  swim: 'Swim',
  bike: 'Bike',
  run: 'Run',
  strength: 'Strength',
  other: 'Other',
}

function list(items: string[], max = 3): string {
  if (items.length <= max) return items.join(', ')
  return `${items.slice(0, max).join(', ')} +${items.length - max} more`
}

function dayName(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })
}

function label(o: SessionOutcome): string {
  return `${o.title} (${dayName(o.date)})`
}

export function buildFindings(m: WeeklyReviewMetrics): ReviewFinding[] {
  const out: Candidate[] = []
  const due = m.compliance.overall.planned - m.compliance.overall.pending
  const weekWord = m.complete ? 'this week' : 'so far this week'

  /* Nothing to judge yet */
  if (due === 0 && m.volume.actualMin === 0) {
    return [
      {
        id: 'nothing_due',
        severity: 'info',
        title: 'No sessions due yet',
        detail: 'None of this week’s sessions have come due, so there is nothing to compare yet.',
        recommendation: 'Check back after the first sessions are done.',
      },
    ]
  }

  /* 1. Volume */
  const vc = m.volume.compliancePct
  if (vc !== null) {
    const base = `${m.volume.actualMin} of ${m.volume.plannedDueMin} planned minutes ${weekWord} (${vc}%).`
    if (vc < 70) {
      out.push({ id: 'volume_low', severity: 'warn', priority: 90, title: 'Well under planned volume', detail: base, recommendation: 'Do not cram the missing time into next week; resume the plan as written and protect the key sessions.' })
    } else if (vc < 85) {
      out.push({ id: 'volume_short', severity: 'info', priority: 60, title: 'Slightly under planned volume', detail: base, recommendation: 'Fine for one week. If it repeats, shorten the plan’s easy sessions rather than skipping them.' })
    } else if (vc > 115) {
      out.push({ id: 'volume_over', severity: 'warn', priority: 85, title: 'Over planned volume', detail: base, recommendation: 'Extra volume adds fatigue without being planned. Keep next week’s easy days genuinely short.' })
    } else {
      out.push({ id: 'volume_on_target', severity: 'positive', priority: 40, title: 'Volume on target', detail: base, recommendation: 'Keep the same rhythm.' })
    }
  }

  /* 2. Key sessions */
  const keyDone = m.sessions.filter((o) => o.isKey && (o.status === 'completed' || o.status === 'partial'))
  const keyMissed = m.sessions.filter((o) => o.isKey && o.status === 'missed')
  const keyPartial = m.sessions.filter((o) => o.isKey && o.status === 'partial')
  if (keyMissed.length) {
    out.push({
      id: 'key_missed',
      severity: 'warn',
      priority: 100,
      title: `${keyMissed.length} key session${keyMissed.length > 1 ? 's' : ''} missed`,
      detail: `Missed: ${list(keyMissed.map(label))}. Key sessions are ${m.compliance.key.pct}% complete.`,
      recommendation: m.complete
        ? 'Do not repeat a missed hard session on top of the next one; let the next key session carry the week.'
        : 'Check the reflow proposal to move or drop the missed session without stacking hard days.',
    })
  } else if (keyPartial.length) {
    out.push({
      id: 'key_partial',
      severity: 'info',
      priority: 70,
      title: 'Key session cut short',
      detail: `${list(keyPartial.map(label))} finished under ${Math.round(100 * 0.6)}% of planned time.`,
      recommendation: 'If it was fatigue or time, trim the session in the plan so it stays achievable.',
    })
  } else if (m.compliance.key.planned - m.compliance.key.pending > 0) {
    out.push({
      id: 'key_done',
      severity: 'positive',
      priority: 55,
      title: 'All key sessions done',
      detail: `${keyDone.length} of ${m.compliance.key.planned - m.compliance.key.pending} key sessions completed.`,
      recommendation: 'The week’s most important work is in the bank.',
    })
  }

  /* 3. Easy sessions skipped */
  const easyMissed = m.sessions.filter((o) => !o.isKey && o.status === 'missed' && o.type !== 'strength')
  if (easyMissed.length >= 2 && keyMissed.length === 0) {
    out.push({
      id: 'easy_missed',
      severity: 'info',
      priority: 45,
      title: `${easyMissed.length} easy sessions skipped`,
      detail: `Skipped: ${list(easyMissed.map(label))}.`,
      recommendation: 'Skipping easy work is the cheapest cut, but a pattern of it means the plan has too many days for your schedule.',
    })
  }

  /* 4. Intensity distribution */
  const { actual, actualModel, plannedModel } = m.intensity
  if (actual && actualModel !== 'unknown') {
    const split = `${actual.lowPct}% easy / ${actual.midPct}% moderate / ${actual.highPct}% hard over ${m.intensity.zoneMinutes} min of zone data`
    if (actualModel === 'threshold' && plannedModel !== 'threshold') {
      out.push({
        id: 'intensity_drift',
        severity: 'warn',
        priority: 88,
        title: 'Too much time in the middle zones',
        detail: `${split}: ${MODEL_LABEL.threshold}, while the plan was ${MODEL_LABEL[plannedModel]}.`,
        recommendation: 'Make easy days truly easy (conversational) so the hard days can be hard.',
      })
    } else if (actualModel === plannedModel) {
      out.push({
        id: 'intensity_match',
        severity: 'positive',
        priority: 35,
        title: 'Intensity matched the plan',
        detail: `${split}: ${MODEL_LABEL[actualModel]}, as planned.`,
        recommendation: 'Keep the same easy/hard discipline.',
      })
    } else if (plannedModel === 'threshold') {
      out.push({
        id: 'intensity_better',
        severity: 'positive',
        priority: 36,
        title: 'More easy time than planned',
        detail: `${split}: ${MODEL_LABEL[actualModel]}, while the plan's session intents read as ${MODEL_LABEL.threshold}.`,
        recommendation: 'Good discipline: the hard work stayed hard and the rest stayed easy.',
      })
    } else {
      out.push({
        id: 'intensity_shape',
        severity: 'info',
        priority: 42,
        title: `Intensity was ${actualModel}, plan was ${plannedModel}`,
        detail: `${split}.`,
        recommendation:
          actualModel === 'pyramidal'
            ? 'Hard sessions were a little soft or the moderate time crept up; fine unless a race needs sharper top-end work.'
            : 'Hard sessions were harder than prescribed relative to the easy volume; watch recovery.',
      })
    }
  }

  /* 5. Easy-day creep and RPE mismatch */
  const creep = m.sessions.filter((o) => o.intensityCreep)
  const easyHard = m.rpe.mismatches.filter((r) => r.kind === 'easy_too_hard')
  if (creep.length || easyHard.length) {
    const titles = list([...new Set([...creep.map(label), ...easyHard.map((r) => `${r.title} (${dayName(r.date)})`)])])
    const rpeNote = m.rpe.avgEasyRpe !== null ? ` Average easy-session RPE was ${m.rpe.avgEasyRpe}.` : ''
    out.push({
      id: 'easy_creep',
      severity: 'warn',
      priority: 80,
      title: 'Easy days were not easy',
      detail: `${titles} ran above easy effort (zones or RPE ≥ 6).${rpeNote}`,
      recommendation: 'Slow the easy sessions down; cap heart rate at the top of Z2 or use a run/walk start.',
    })
  }
  const hardEasy = m.rpe.mismatches.filter((r) => r.kind === 'hard_too_easy')
  if (hardEasy.length) {
    out.push({
      id: 'hard_soft',
      severity: 'info',
      priority: 50,
      title: 'Hard session felt easy',
      detail: `${list(hardEasy.map((r) => `${r.title} (RPE ${r.actualRpe} vs ${r.plannedRpe} planned)`))}.`,
      recommendation: 'Either you are fitter than your zones assume or the effort was held back. Consider retesting thresholds.',
    })
  }

  /* 6. Fatigue */
  const f = m.fatigue
  if (f.status === 'overreaching' || f.status === 'fatigued') {
    const bits = [
      f.tsbEnd !== null ? `form ${f.tsbEnd}` : null,
      f.atlChangePct !== null ? `fatigue ${f.atlChangePct > 0 ? '+' : ''}${f.atlChangePct}% over the week` : null,
      f.hrvStatus === 'below' ? 'HRV below your baseline' : null,
      f.restingHrStatus === 'above' ? 'resting HR above baseline' : null,
    ].filter(Boolean)
    out.push({
      id: 'fatigue_high',
      severity: 'warn',
      priority: f.status === 'overreaching' ? 95 : 84,
      title: f.status === 'overreaching' ? 'Signs of overreaching' : 'Carrying noticeable fatigue',
      detail: `${bits.join(', ')}.`,
      recommendation: 'Make the next 2–3 days easy and keep sleep up before adding any intensity.',
    })
  } else if (f.status === 'fresh') {
    out.push({
      id: 'fatigue_fresh',
      severity: 'info',
      priority: 38,
      title: 'Fresh going into next week',
      detail: `Form ${f.tsbEnd} with fitness ${f.ctlEnd}.`,
      recommendation: 'You have room to execute the key sessions at full quality.',
    })
  } else if (f.status === 'productive' || f.status === 'balanced') {
    out.push({
      id: 'fatigue_ok',
      severity: 'positive',
      priority: 30,
      title: f.status === 'productive' ? 'Productive load' : 'Fatigue under control',
      detail: `Form ${f.tsbEnd}, fitness ${f.ctlStart ?? '–'} → ${f.ctlEnd ?? '–'}.`,
      recommendation: 'Keep recovering well between key sessions.',
    })
  }

  /* 7. Sport shortfall */
  for (const s of m.bySport) {
    if (s.sport === 'other' || s.sport === 'strength') continue
    if (s.plannedMin >= 60 && s.actualMin < s.plannedMin * 0.6) {
      out.push({
        id: `sport_short_${s.sport}`,
        severity: 'info',
        priority: 65,
        title: `${SPORT_LABEL[s.sport]} volume short`,
        detail: `${s.actualMin} of ${s.plannedMin} planned ${SPORT_LABEL[s.sport]!.toLowerCase()} minutes.`,
        recommendation: `Schedule next week’s ${SPORT_LABEL[s.sport]!.toLowerCase()} on the days you actually have free.`,
      })
      break
    }
  }

  /* 8. Unplanned extras */
  const extraMin = m.extras.reduce((t, e) => t + e.durationMin, 0)
  if (extraMin >= 45) {
    out.push({
      id: 'extras',
      severity: 'info',
      priority: 52,
      title: `${extraMin} min of unplanned training`,
      detail: `${list(m.extras.map((e) => `${e.title || e.sport} (${e.durationMin} min)`))}.`,
      recommendation: 'Count unplanned sessions toward the week’s load before adding more.',
    })
  }

  /* 9. Check-in */
  if (m.checkin && ((m.checkin.soreness ?? 0) >= 4 || (m.checkin.sleep !== null && m.checkin.sleep <= 2))) {
    out.push({
      id: 'checkin_flag',
      severity: 'info',
      priority: 48,
      title: 'Check-in flagged soreness or poor sleep',
      detail: `Sleep ${m.checkin.sleep ?? '–'}, soreness ${m.checkin.soreness ?? '–'}, motivation ${m.checkin.motivation ?? '–'}.`,
      recommendation: 'Treat this as a reason to protect recovery before the next hard day.',
    })
  }

  /* Pick top 5, warnings first */
  out.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || b.priority - a.priority)
  const picked = out.slice(0, 5)

  if (picked.length < 3) {
    picked.push({
      id: 'overview',
      severity: 'info',
      priority: 0,
      title: 'Week overview',
      detail: `${m.compliance.overall.completed + m.compliance.overall.partial} of ${due} due sessions done, ${m.volume.actualMin} min total.`,
      recommendation: 'Nothing unusual to flag.',
    })
  }
  return picked.map(({ priority: _p, ...f }) => f)
}

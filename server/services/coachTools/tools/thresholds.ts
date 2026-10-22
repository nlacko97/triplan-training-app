import { z } from 'zod/v4'
import { defineTool } from '../types'
import { clip, compact, pacePer100, pacePerKm, clock } from '../format'
import type { ZoneBand } from '~~/shared/schemas/zones'

/** "Z1 <138 · Z2 138-153 · …"; pace bands (s/km, low = faster) print as m:ss. */
export function zoneLine(bands: ZoneBand[] | null | undefined, kind: 'hr' | 'power' | 'pace'): string | null {
  if (!bands?.length) return null
  const fmt = (v: number) => (kind === 'pace' ? clock(v)! : String(Math.round(v)))
  return bands
    .map((b) => {
      const z = b.name.split(' ')[0]
      const open = b.high == null || !Number.isFinite(b.high)
      if (kind === 'pace') {
        if (open) return `${z} >${fmt(b.low)}`
        if (b.low <= 0) return `${z} <${fmt(b.high)}`
        return `${z} ${fmt(b.low)}-${fmt(b.high)}`
      }
      if (open) return `${z} ≥${fmt(b.low)}`
      if (b.low <= 0) return `${z} <${fmt(b.high)}`
      return `${z} ${fmt(b.low)}-${fmt(b.high)}`
    })
    .join(' · ')
}

const UNIT: Record<string, (v: number) => string | null> = {
  ftp: (v) => `${Math.round(v)} W`,
  css: (v) => pacePer100(v),
  run_threshold_pace: (v) => pacePerKm(v),
  lthr: (v) => `${Math.round(v)} bpm`,
}

export const getThresholds = defineTool({
  name: 'get_thresholds',
  kind: 'read',
  description:
    "The athlete's stored thresholds and zones (FTP, run threshold pace, swim CSS, LTHR, max HR), with test dates, recent test " +
    'entries, pending auto-detected threshold suggestions, the last threshold changes, and the titles of notebook calibration / ' +
    'test notes (read them with get_notes). Check this before calling anything "untested" or prescribing intensities.',
  input: z.object({}),
  async handler(_input, { data }) {
    const [m, tests, pending, history, notes] = await Promise.all([
      data.getMetrics(),
      data.listTests(8),
      data.listPendingThresholdSuggestions(),
      data.listThresholdHistory(),
      data.listNotes({ kinds: ['test_result', 'calibration'] }),
    ])
    const lthr = m.hrZone4Bpm ?? m.hrZones?.[3]?.high ?? null
    const changes = history.slice(-6).map((h) => {
      const p = h.payload
      const parts = [
        p.ftpWatts ? `FTP ${p.ftpWatts}` : null,
        p.runThresholdSecPerKm ? `run ${pacePerKm(p.runThresholdSecPerKm)}` : null,
        p.swimCssSecPer100m ? `CSS ${pacePer100(p.swimCssSecPer100m)}` : null,
        p.lthr?.run || p.lthr?.default ? `LTHR ${p.lthr?.run ?? p.lthr?.default}` : null,
        p.maxHr ? `max ${p.maxHr}` : null,
      ].filter(Boolean)
      return `${h.effectiveDate} (${h.source}): ${parts.join(', ') || '–'}`
    })
    return compact({
      bike: {
        ftp: m.ftpWatts ? `${m.ftpWatts} W` : null,
        tested: m.ftpTestDate,
        testType: m.ftpTestType,
        powerZones: zoneLine(m.powerZones, 'power'),
      },
      run: {
        thresholdPace: pacePerKm(m.thresholdPacePerKmSeconds),
        easyPace: pacePerKm(m.easyPacePerKmSeconds),
        best5k: clock(m.run5kSeconds),
        best10k: clock(m.run10kSeconds),
        paceZones: zoneLine(m.paceZones, 'pace'),
      },
      swim: {
        css: pacePer100(m.cssSecondsPer100m),
        tested: m.cssTestDate,
        aerobicBand: m.cssSecondsPer100m
          ? `${pacePer100(m.cssSecondsPer100m + 8)}–${pacePer100(m.cssSecondsPer100m + 15)}`
          : null,
      },
      hr: {
        lthr: lthr ? `${lthr} bpm (top of Z4)` : null,
        maxHr: m.maxHr,
        zones: zoneLine(m.hrZones, 'hr'),
      },
      pendingSuggestions: pending.map((s) => ({
        metric: s.metric,
        current: s.currentValue != null ? UNIT[s.metric]?.(s.currentValue) : null,
        proposed: UNIT[s.metric]?.(s.proposedValue),
        confidence: s.confidence,
        method: s.method,
        since: s.createdAt,
      })),
      recentTests: tests.map((t) => `${t.testedAt} ${t.testType} ${t.value} ${t.unit}${t.notes ? ` (${clip(t.notes, 60)})` : ''}`),
      recentChanges: changes,
      notebook: notes.map((n) => `#${n.id} ${n.effectiveDate ?? ''} ${n.title}`.trim()),
    })
  },
})

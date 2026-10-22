import { applySuggestion } from '../thresholds/apply'
import { recordThresholdChange } from '../load/thresholds'
import { archiveNote, createNote } from '../notes/service'
import { addDays, weekday } from './format'
import type { Proposal } from './tools/proposals'
import type { ApiNote } from '~~/shared/schemas/notes'

/**
 * Apply a proposal the athlete accepted in the UI. Called only from
 * POST /api/coach/proposals/apply, after the athlete confirmed; the tools
 * themselves never write.
 */

/** Markdown body for an accepted week: one line per session, then the why. */
export function weekNoteBody(p: Extract<Proposal, { type: 'week' }>): string {
  const lines = [...p.sessions].sort((a, b) => a.date.localeCompare(b.date)).map((s) => {
    const extra = [s.description, s.workoutText ? `\`${s.workoutText.replace(/\n/g, ' / ')}\`` : null].filter(Boolean).join(' ')
    return `- ${weekday(s.date)} ${s.date}: ${s.type} ${s.durationMin}' (${s.intensity}) ${s.title}${extra ? `. ${extra}` : ''}`
  })
  return [...lines, '', `Why: ${p.rationale}`].join('\n')
}

export type ApplyResult = { note?: ApiNote; archivedNoteId?: number; threshold?: { metric: string; value: number } }

export async function applyProposal(userId: string, p: Proposal, today: string): Promise<ApplyResult> {
  switch (p.type) {
    case 'note': {
      const note = await createNote(
        userId,
        { kind: p.kind, title: p.title, body: p.body, effectiveDate: p.effectiveDate, expiresAt: p.expiresAt },
        'coach',
        today,
      )
      if (p.replacesNoteId) {
        const archived = await archiveNote(userId, p.replacesNoteId, today)
        return { note, archivedNoteId: archived?.id }
      }
      return { note }
    }
    case 'threshold': {
      const { metrics } = await applySuggestion(userId, p.metric, p.value, `Coach proposal: ${p.evidence}`.slice(0, 500))
      // Same as Settings → Metrics: in-house load uses thresholds as of their date.
      await recordThresholdChange(userId, today, {
        ftpWatts: metrics.ftpWatts ?? null,
        runThresholdSecPerKm: metrics.thresholdPacePerKmSeconds ?? null,
        swimCssSecPer100m: metrics.cssSecondsPer100m ?? null,
        maxHr: metrics.maxHr ?? null,
      })
      return { threshold: { metric: p.metric, value: p.value } }
    }
    case 'week': {
      // v1: an accepted week lives in the notebook (most weeks are agreed in chat,
      // outside any app plan). Writing plan_sessions is a follow-up.
      const note = await createNote(
        userId,
        {
          kind: 'agreed_plan',
          title: `Week of ${p.weekOf}`,
          body: weekNoteBody(p),
          effectiveDate: p.weekOf,
          expiresAt: addDays(p.weekOf, 6),
        },
        'coach',
        today,
      )
      return { note }
    }
  }
}

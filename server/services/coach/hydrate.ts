import type { CoachAction as DbCoachAction, CoachMessage, CoachThread } from '../../db/schema/coach'
import type {
  ActionPreview,
  CoachAction,
  CoachActionDto,
  CoachActionPolicy,
  CoachActionStatus,
  CoachActionType,
  CoachMessageDto,
  CoachThreadDto,
  PolicyRiskLevel,
  ProposalPayload,
  ProposalPreview,
} from '~~/shared/schemas/coach'
import { isProposalType } from '~~/shared/schemas/coach'

/**
 * Pure mapper: DB rows → wire DTO the UI consumes. Keeping this in one place
 * means both the thread-fetch endpoint and the message-send endpoint return
 * identical shapes for the same data.
 */
export function hydrateThread(
  thread: CoachThread,
  messages: CoachMessage[],
  actions: DbCoachAction[],
): CoachThreadDto {
  const actionsByMessage = new Map<string, DbCoachAction[]>()
  const orphanActions: DbCoachAction[] = []
  for (const a of actions) {
    if (a.messageId) {
      const list = actionsByMessage.get(a.messageId) ?? []
      list.push(a)
      actionsByMessage.set(a.messageId, list)
    } else {
      orphanActions.push(a)
    }
  }

  const messageDtos: CoachMessageDto[] = messages.map((m) => {
    const own = actionsByMessage.get(m.id) ?? []
    return {
      id: m.id,
      role: m.role as CoachMessageDto['role'],
      content: m.content,
      createdAt: m.createdAt.toISOString(),
      meta: m.meta,
      actions: own.map(hydrateAction),
    }
  })

  // Trail any orphan actions (no message link) onto a synthetic system message
  // — defensive; shouldn't happen in practice since every action ties to a
  // message id at insertion.
  if (orphanActions.length) {
    messageDtos.push({
      id: `orphans_${thread.id}`,
      role: 'system',
      content: 'Pending actions',
      createdAt: thread.updatedAt.toISOString(),
      meta: null,
      actions: orphanActions.map(hydrateAction),
    })
  }

  const summary = {
    id: thread.id,
    title: thread.title,
    createdAt: thread.createdAt.toISOString(),
    updatedAt: thread.updatedAt.toISOString(),
    messageCount: messages.length,
    pendingActionCount: actions.filter((a) => a.status === 'pending').length,
    appliedActionCount: actions.filter((a) => a.status === 'applied').length,
    lastMessagePreview: messages.length
      ? messages[messages.length - 1]!.content.slice(0, 160)
      : null,
  }

  return { thread: summary, messages: messageDtos }
}

export function hydrateAction(row: DbCoachAction): CoachActionDto {
  const base = {
    id: row.id,
    threadId: row.threadId,
    messageId: row.messageId,
    status: row.status as CoachActionStatus,
    riskLevel: (row.riskLevel as PolicyRiskLevel | null) ?? null,
    policy: row.policyEvaluation as CoachActionPolicy | null,
    appliedAt: row.appliedAt ? row.appliedAt.toISOString() : null,
    revertedAt: row.revertedAt ? row.revertedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  }
  // Notebook / threshold / week proposals from the tool coach share the table.
  if (isProposalType(row.actionType)) {
    return {
      ...base,
      actionType: row.actionType,
      payload: row.payload as unknown as ProposalPayload,
      preview: row.preview as ProposalPreview | null,
    }
  }
  return {
    ...base,
    actionType: row.actionType as CoachActionType,
    payload: row.payload as unknown as CoachAction,
    preview: row.preview as ActionPreview | null,
  }
}

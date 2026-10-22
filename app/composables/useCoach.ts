import type {
  CoachActionDto,
  CoachMessageDto,
  CoachThreadDto,
  CoachThreadSummary,
  RateLimitStatus,
  SendMessageInput,
} from '~~/shared/schemas/coach'

/**
 * Single source of state for the /coach page. Keeps the active thread, the
 * full thread list, the rate-limit status, and the in-flight "sending"
 * indicator in one ref tree so child components can subscribe selectively.
 */
export function useCoach() {
  const api = useApi()

  const threads = useState<CoachThreadSummary[]>('coach-threads', () => [])
  const activeThread = useState<CoachThreadDto | null>('coach-active-thread', () => null)
  const rateLimit = useState<RateLimitStatus | null>('coach-rate-limit', () => null)
  const sending = useState<boolean>('coach-sending', () => false)
  const loadingThread = useState<boolean>('coach-loading-thread', () => false)
  const error = useState<string | null>('coach-error', () => null)
  const pendingApply = useState<Set<number>>('coach-apply-set', () => new Set())

  async function refreshThreads() {
    try {
      const res = await api<{ threads: CoachThreadSummary[] }>('/api/coach/threads')
      threads.value = res.threads
    } catch (e) {
      error.value = extractError(e)
    }
  }

  async function refreshRateLimit() {
    try {
      const res = await api<{ rateLimit: RateLimitStatus }>('/api/coach/rate-limit')
      rateLimit.value = res.rateLimit
    } catch {
      // Non-fatal; chip just won't render.
    }
  }

  async function loadThread(id: string) {
    loadingThread.value = true
    try {
      const res = await api<CoachThreadDto>(`/api/coach/threads/${id}`)
      activeThread.value = res
    } catch (e) {
      error.value = extractError(e)
    } finally {
      loadingThread.value = false
    }
  }

  async function createThread(title?: string): Promise<CoachThreadSummary> {
    const res = await api<{ thread: CoachThreadSummary }>('/api/coach/threads', {
      method: 'POST',
      body: { title },
    })
    threads.value = [res.thread, ...threads.value]
    return res.thread
  }

  async function deleteThread(id: string) {
    await api(`/api/coach/threads/${id}`, { method: 'DELETE' })
    threads.value = threads.value.filter((t) => t.id !== id)
    if (activeThread.value?.thread.id === id) {
      activeThread.value = null
    }
  }

  async function sendMessage(threadId: string, content: string) {
    error.value = null
    sending.value = true

    // Optimistic user bubble — appended immediately.
    const tempId = `pending-${Date.now()}`
    const optimistic: CoachMessageDto = {
      id: tempId,
      role: 'user',
      content,
      createdAt: new Date().toISOString(),
      meta: null,
      actions: [],
    }
    if (activeThread.value?.thread.id === threadId) {
      activeThread.value = {
        ...activeThread.value,
        messages: [...activeThread.value.messages, optimistic],
      }
    }

    try {
      const res = await api<{
        message: CoachMessageDto
        actions: CoachActionDto[]
        thread: CoachThreadDto
        rateLimit: RateLimitStatus
      }>(`/api/coach/threads/${threadId}/messages`, {
        method: 'POST',
        body: { content } satisfies SendMessageInput,
      })
      activeThread.value = res.thread
      rateLimit.value = res.rateLimit
      // Bump sidebar to reflect the new last message.
      const sidebar = threads.value.find((t) => t.id === threadId)
      if (sidebar) {
        sidebar.lastMessagePreview = res.message.content.slice(0, 160)
        sidebar.updatedAt = res.message.createdAt
        sidebar.messageCount += 2
        sidebar.pendingActionCount += res.actions.filter((a) => a.status === 'pending').length
      }
      threads.value = [...threads.value].sort((a, b) =>
        a.updatedAt < b.updatedAt ? 1 : -1,
      )
    } catch (e) {
      error.value = extractError(e)
      // Roll back optimistic bubble
      if (activeThread.value?.thread.id === threadId) {
        activeThread.value = {
          ...activeThread.value,
          messages: activeThread.value.messages.filter((m) => m.id !== tempId),
        }
      }
    } finally {
      sending.value = false
    }
  }

  async function applyAction(actionId: number) {
    error.value = null
    const next = new Set(pendingApply.value)
    next.add(actionId)
    pendingApply.value = next
    try {
      const res = await api<{ action: CoachActionDto }>(`/api/coach/actions/${actionId}/apply`, {
        method: 'POST',
      })
      patchAction(res.action)
    } catch (e) {
      error.value = extractError(e)
    } finally {
      const after = new Set(pendingApply.value)
      after.delete(actionId)
      pendingApply.value = after
    }
  }

  async function revertAction(actionId: number) {
    error.value = null
    const next = new Set(pendingApply.value)
    next.add(actionId)
    pendingApply.value = next
    try {
      const res = await api<{ action: CoachActionDto }>(`/api/coach/actions/${actionId}/revert`, {
        method: 'POST',
      })
      patchAction(res.action)
    } catch (e) {
      error.value = extractError(e)
    } finally {
      const after = new Set(pendingApply.value)
      after.delete(actionId)
      pendingApply.value = after
    }
  }

  async function dismissAction(actionId: number) {
    error.value = null
    try {
      const res = await api<{ action: CoachActionDto }>(`/api/coach/actions/${actionId}/dismiss`, {
        method: 'POST',
      })
      patchAction(res.action)
    } catch (e) {
      error.value = extractError(e)
    }
  }

  function patchAction(action: CoachActionDto) {
    if (!activeThread.value) return
    const messages = activeThread.value.messages.map((m) => ({
      ...m,
      actions: m.actions.map((a) => (a.id === action.id ? action : a)),
    }))
    activeThread.value = { ...activeThread.value, messages }
  }

  function extractError(e: unknown): string {
    if (typeof e === 'object' && e !== null && 'data' in e) {
      const data = (e as { data?: { statusMessage?: string; message?: string } }).data
      if (data?.statusMessage) return data.statusMessage
      if (data?.message) return data.message
    }
    if (e instanceof Error) return e.message
    return 'Coach error.'
  }

  return {
    threads,
    activeThread,
    rateLimit,
    sending,
    loadingThread,
    error,
    pendingApply,
    refreshThreads,
    refreshRateLimit,
    loadThread,
    createThread,
    deleteThread,
    sendMessage,
    applyAction,
    revertAction,
    dismissAction,
  }
}

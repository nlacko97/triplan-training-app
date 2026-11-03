import type {
  CoachActionDto,
  CoachMessageDto,
  CoachThreadDto,
  CoachThreadSummary,
  RateLimitStatus,
  SendMessageInput,
} from '~~/shared/schemas/coach'

/** The reply while it streams: tool steps so far and the text so far. */
export type CoachStreamState = { text: string; steps: string[] }

type StreamDone = { thread: CoachThreadDto; messageId: string; rateLimit: RateLimitStatus }
type SseEvent = { event: string; data: unknown }

/** Parse one server-sent event block ("event: x\ndata: {...}"). */
export function parseSseBlock(block: string): SseEvent | null {
  let event = 'message'
  const data: string[] = []
  for (const line of block.split('\n')) {
    if (line.startsWith('event:')) event = line.slice(6).trim()
    else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''))
  }
  if (!data.length) return null
  try {
    return { event, data: JSON.parse(data.join('\n')) }
  } catch {
    return null
  }
}

/** POST the message to the streaming endpoint and resolve with the `done` payload. */
async function streamTurn(threadId: string, content: string, onEvent: (e: SseEvent) => void): Promise<StreamDone> {
  const res = await fetch(`/api/coach/threads/${threadId}/stream`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
    body: JSON.stringify({ content } satisfies SendMessageInput),
  })
  if (!res.ok || !res.body) {
    const body = (await res.json().catch(() => null)) as { statusMessage?: string; message?: string } | null
    throw new Error(body?.statusMessage ?? body?.message ?? `Coach error (${res.status})`)
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  let done: StreamDone | null = null
  for (;;) {
    const { value, done: ended } = await reader.read()
    if (value) buffer += value.replace(/\r\n/g, '\n')
    let cut
    while ((cut = buffer.indexOf('\n\n')) >= 0) {
      const ev = parseSseBlock(buffer.slice(0, cut))
      buffer = buffer.slice(cut + 2)
      if (!ev) continue
      if (ev.event === 'error') throw new Error((ev.data as { message?: string }).message ?? 'Coach error.')
      if (ev.event === 'done') done = ev.data as StreamDone
      else onEvent(ev)
    }
    if (ended) break
  }
  if (!done) throw new Error('The coach stopped before finishing. Try again.')
  return done
}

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
  const streaming = useState<CoachStreamState | null>('coach-streaming', () => null)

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

  /**
   * Send a message and stream the reply (POST …/stream, server-sent events):
   * `streaming` holds the tool steps and text while it arrives; the `done`
   * event replaces the thread with the stored version (reply + cards).
   */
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
    streaming.value = { text: '', steps: [] }

    try {
      const done = await streamTurn(threadId, content, (ev) => {
        const s = streaming.value
        if (!s) return
        if (ev.event === 'delta') streaming.value = { ...s, text: s.text + (ev.data as { text: string }).text }
        else if (ev.event === 'reset') streaming.value = { ...s, text: '' }
        else if (ev.event === 'tool') streaming.value = { ...s, steps: [...s.steps, (ev.data as { label: string }).label] }
      })
      activeThread.value = done.thread
      rateLimit.value = done.rateLimit
      const reply = done.thread.messages.find((m) => m.id === done.messageId)
      // Bump sidebar to reflect the new last message.
      const sidebar = threads.value.find((t) => t.id === threadId)
      if (sidebar) {
        sidebar.title = done.thread.thread.title
        sidebar.lastMessagePreview = reply?.content.slice(0, 160) ?? sidebar.lastMessagePreview
        sidebar.updatedAt = done.thread.thread.updatedAt
        sidebar.messageCount = done.thread.thread.messageCount
        sidebar.pendingActionCount = done.thread.thread.pendingActionCount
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
      streaming.value = null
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
    streaming,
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

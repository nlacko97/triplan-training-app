import type { ApiLearnProgress } from '~~/shared/learn/schema'

/**
 * The current reader's Learn progress: which articles they've opened (the
 * hub's "2 of 5 read", a tick per article, "Continue" on the Start-here path)
 * and their "Was this useful?" answers.
 *
 * Progress belongs to a reader, not a browser. Signed-in readers load it from
 * the server (learn_events article_view rows + learn_feedback), with a
 * localStorage copy keyed by user id so ticks show instantly; anonymous
 * readers keep theirs in a separate "anon" key. The old browser-wide keys
 * (`triplan:learn:read`, `triplan:learn:useful:<slug>`) mixed readers on a
 * shared browser and are deleted, not migrated, since they can't be
 * attributed. Empty until mounted, so SSR and hydration match.
 */
const LEGACY_READ_KEY = 'triplan:learn:read'
const LEGACY_USEFUL_PREFIX = 'triplan:learn:useful:'
const readKey = (owner: string) => `triplan:learn:read:${owner}`
const usefulKey = (owner: string) => `triplan:learn:useful-v2:${owner}`

function load<T>(key: string, fallback: T, valid: (v: unknown) => v is T): T {
  try {
    const raw = localStorage.getItem(key)
    const v = raw ? (JSON.parse(raw) as unknown) : fallback
    return valid(v) ? v : fallback
  } catch {
    return fallback
  }
}
function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // storage blocked: progress just isn't cached locally
  }
}
function dropLegacyKeys() {
  try {
    localStorage.removeItem(LEGACY_READ_KEY)
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i)
      if (k?.startsWith(LEGACY_USEFUL_PREFIX)) localStorage.removeItem(k)
    }
  } catch {
    // storage blocked
  }
}
const isStringList = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string')
const isAnswerMap = (v: unknown): v is Record<string, boolean> =>
  !!v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every((x) => typeof x === 'boolean')

export function useLearnRead() {
  const user = useCurrentUser()
  const read = useState<string[]>('learn-read', () => [])
  const useful = useState<Record<string, boolean>>('learn-useful', () => ({}))
  /** Whose progress is loaded; null until the first load on the client. */
  const loadedFor = useState<string | null>('learn-progress-owner', () => null)
  const ready = computed(() => loadedFor.value !== null && loadedFor.value === owner())

  function owner() {
    return user.value?.id ?? 'anon'
  }

  async function loadFor(who: string) {
    dropLegacyKeys()
    read.value = load(readKey(who), [], isStringList)
    useful.value = load(usefulKey(who), {}, isAnswerMap)
    loadedFor.value = who
    if (who === 'anon') return
    try {
      const server = await $fetch<ApiLearnProgress>('/api/learn/progress')
      if (owner() !== who) return // reader changed while loading
      read.value = [...new Set([...read.value, ...server.read])]
      useful.value = { ...useful.value, ...server.useful }
      save(readKey(who), read.value)
      save(usefulKey(who), useful.value)
    } catch {
      // offline or signed out meanwhile: the local copy stands
    }
  }

  onMounted(() => {
    if (loadedFor.value !== owner()) void loadFor(owner())
  })
  // Signing in or out (or switching accounts) without a reload swaps the progress.
  watch(
    () => user.value?.id,
    () => {
      if (import.meta.client && loadedFor.value !== null && loadedFor.value !== owner()) void loadFor(owner())
    },
  )

  const set = computed(() => new Set(read.value))

  function markRead(slug: string) {
    if (!ready.value || set.value.has(slug)) return
    read.value = [...read.value, slug]
    save(readKey(owner()), read.value)
  }

  function setUseful(slug: string, value: boolean | null) {
    const next = { ...useful.value }
    if (value === null) delete next[slug]
    else next[slug] = value
    useful.value = next
    save(usefulKey(owner()), next)
  }

  return {
    ready,
    isRead: (slug: string) => set.value.has(slug),
    markRead,
    usefulOf: (slug: string): boolean | null => (ready.value ? (useful.value[slug] ?? null) : null),
    setUseful,
  }
}

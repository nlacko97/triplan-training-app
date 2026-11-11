/**
 * Web push for this device (Settings → Notifications). The server side is
 * server/services/notifications/push.ts; the service worker is public/sw.js.
 *
 * iOS delivers web push only to TriPlan added to the Home Screen (iOS 16.4+)
 * and opened from there, so in Safari the page explains that instead.
 */
type PushDevice = { id: number; endpoint: string; label: string | null; createdAt: string; lastSentAt: string | null }
type PushStatus = { enabled: boolean; publicKey: string | null; devices: PushDevice[] }

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4)
  const raw = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'))
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

export function usePush() {
  const api = useApi()
  const status = ref<PushStatus | null>(null)
  /** This device's subscription endpoint, if it has one. */
  const endpoint = ref<string | null>(null)
  const permission = ref<NotificationPermission | 'unsupported'>('default')
  const busy = ref<null | 'on' | 'off' | 'test'>(null)
  const error = ref<string | null>(null)
  const note = ref<string | null>(null)

  const supported = ref(false)
  /** iPhone / iPad in the browser, not the Home Screen app: push can't work there. */
  const needsHomeScreen = ref(false)

  async function load() {
    const nav = navigator as Navigator & { standalone?: boolean }
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent)
    const standalone = nav.standalone === true || window.matchMedia('(display-mode: standalone)').matches
    supported.value = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && window.isSecureContext
    needsHomeScreen.value = ios && !standalone
    permission.value = 'Notification' in window ? Notification.permission : 'unsupported'
    try {
      status.value = await api<PushStatus>('/api/push/status')
    } catch {
      status.value = null
    }
    if (supported.value) {
      const reg = await navigator.serviceWorker.getRegistration('/')
      const sub = await reg?.pushManager.getSubscription()
      endpoint.value = sub?.endpoint ?? null
    }
  }

  /** On for this device = the browser has a subscription the server also knows. */
  const thisDeviceOn = computed(() => !!endpoint.value && !!status.value?.devices.some((d) => d.endpoint === endpoint.value))
  const otherDevices = computed(() => status.value?.devices.filter((d) => d.endpoint !== endpoint.value) ?? [])

  async function turnOn() {
    if (busy.value || !status.value?.publicKey) return
    busy.value = 'on'
    error.value = null
    note.value = null
    try {
      // First thing in the tap handler: iOS only asks inside a user gesture.
      const perm = await Notification.requestPermission()
      permission.value = perm
      if (perm !== 'granted') {
        error.value = perm === 'denied' ? 'Notifications are blocked for TriPlan. Allow them in your phone’s settings, then try again.' : 'Notifications weren’t allowed.'
        return
      }
      const reg = (await navigator.serviceWorker.getRegistration('/')) ?? (await navigator.serviceWorker.register('/sw.js', { scope: '/' }))
      await navigator.serviceWorker.ready
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(status.value.publicKey) }))
      await api('/api/push/subscribe', { method: 'POST', body: sub.toJSON() })
      endpoint.value = sub.endpoint
      await load()
      note.value = 'Notifications are on for this device.'
    } catch (e) {
      console.error('[push] subscribe failed', e)
      error.value = 'Could not turn notifications on. Try again.'
    } finally {
      busy.value = null
    }
  }

  async function turnOff(target?: string) {
    if (busy.value) return
    busy.value = 'off'
    error.value = null
    note.value = null
    try {
      const ep = target ?? endpoint.value
      if (!target) {
        const reg = await navigator.serviceWorker.getRegistration('/')
        const sub = await reg?.pushManager.getSubscription()
        await sub?.unsubscribe()
        endpoint.value = null
      }
      if (ep) await api('/api/push/unsubscribe', { method: 'POST', body: { endpoint: ep } })
      await load()
    } catch {
      error.value = 'Could not turn notifications off. Try again.'
    } finally {
      busy.value = null
    }
  }

  async function sendTest() {
    if (busy.value) return
    busy.value = 'test'
    error.value = null
    note.value = null
    try {
      const r = await api<{ devices: number; delivered: number }>('/api/push/test', { method: 'POST' })
      note.value = r.delivered ? `Sent to ${r.delivered} device${r.delivered === 1 ? '' : 's'}. It can take a few seconds.` : 'The push service didn’t accept it. Turn notifications off and on again.'
      await load()
    } catch (e) {
      const d = (e as { data?: { statusMessage?: string } }).data
      error.value = d?.statusMessage ?? 'Could not send a test.'
    } finally {
      busy.value = null
    }
  }

  return { status, supported, needsHomeScreen, permission, thisDeviceOn, otherDevices, busy, error, note, load, turnOn, turnOff, sendTest }
}

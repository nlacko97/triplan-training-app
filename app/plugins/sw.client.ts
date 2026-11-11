/**
 * Register the push service worker (public/sw.js) once the page has loaded.
 * It only handles push + notification taps; there's no offline cache.
 * Browsers only allow it on https or localhost, so other origins skip it.
 */
export default defineNuxtPlugin(() => {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return
  const register = () => navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch((e) => console.warn('[sw] register failed', e))
  if (document.readyState === 'complete') void register()
  else window.addEventListener('load', () => void register(), { once: true })
})

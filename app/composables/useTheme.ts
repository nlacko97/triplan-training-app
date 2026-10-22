/**
 * Colour theme preference: 'system' follows the OS (prefers-color-scheme),
 * 'light' / 'dark' force it. Applied as `data-theme` on <html>, which the
 * token layer in assets/css/main.css keys off. Persisted per browser in
 * localStorage; an inline head script in app.vue applies it before first
 * paint so there's no flash.
 */
export type ThemePreference = 'system' | 'light' | 'dark'

export const THEME_STORAGE_KEY = 'triplan-theme'

function readStored(): ThemePreference {
  try {
    const v = localStorage.getItem(THEME_STORAGE_KEY)
    return v === 'light' || v === 'dark' ? v : 'system'
  } catch {
    return 'system'
  }
}

function apply(pref: ThemePreference) {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  if (pref === 'system') root.removeAttribute('data-theme')
  else root.setAttribute('data-theme', pref)
}

export function useTheme() {
  const preference = useState<ThemePreference>('theme-preference', () => 'system')

  // Read storage after mount so SSR markup and the first client render agree
  // (no hydration mismatch); the head script has already applied the theme.
  if (import.meta.client && getCurrentInstance()) {
    onMounted(() => {
      preference.value = readStored()
    })
  }

  function setTheme(pref: ThemePreference) {
    preference.value = pref
    apply(pref)
    try {
      if (pref === 'system') localStorage.removeItem(THEME_STORAGE_KEY)
      else localStorage.setItem(THEME_STORAGE_KEY, pref)
    } catch {
      // Private mode / blocked storage — the choice still applies for this visit.
    }
  }

  return { preference: readonly(preference), setTheme }
}

/** Inline, dependency-free script for <head>: applies the stored theme pre-paint. */
export const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('${THEME_STORAGE_KEY}');if(t==='light'||t==='dark')document.documentElement.setAttribute('data-theme',t)}catch(e){}})()`

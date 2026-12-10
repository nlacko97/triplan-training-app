/**
 * Helpers for the "understand your training" landing options
 * (app/pages/welcome/u/*): load one display face from Google Fonts, and
 * rotate through the demo answers until the visitor picks one.
 */
import { ANSWERS, type AnswerKey } from '~/utils/landing-answers'

export const LANDING_FONTS = {
  funnel: { family: 'Funnel Display', css: 'Funnel+Display:wght@300..800' },
  geist: { family: 'Geist', css: 'Geist:wght@300..800' },
  bricolage: { family: 'Bricolage Grotesque', css: 'Bricolage+Grotesque:opsz,wght@12..96,300..800' },
  hanken: { family: 'Hanken Grotesk', css: 'Hanken+Grotesk:wght@300..800' },
} as const

/** Sets the page title and loads the display face; returns the CSS value for `--display`. */
export function useLandingOption(title: string, font: keyof typeof LANDING_FONTS) {
  const f = LANDING_FONTS[font]
  // (definePageMeta is a compile-time macro, so each page sets `layout: false` itself.)
  useHead({
    title: `TriPlan · ${title}`,
    meta: [{ name: 'description', content: 'TriPlan turns your Garmin data into clear answers: are you getting fitter, are you recovered, did that session work. Then it plans your week around them. Free during the beta.' }],
    link: [
      { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
      { rel: 'stylesheet', href: `https://fonts.googleapis.com/css2?family=${f.css}&display=swap` },
    ],
  })
  return `'${f.family}', 'Sora', system-ui, sans-serif`
}

/** The open answer, rotating every `ms` until `pick` is called (never with reduced motion). */
export function useAnswerRotation(ms = 6000, start: AnswerKey = 'fitter') {
  const active = ref<AnswerKey>(start)
  const touched = ref(false)
  let t: ReturnType<typeof setInterval> | undefined
  function pick(k: AnswerKey) {
    touched.value = true
    active.value = k
    clearInterval(t)
  }
  onMounted(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    t = setInterval(() => {
      const i = ANSWERS.findIndex((a) => a.key === active.value)
      active.value = ANSWERS[(i + 1) % ANSWERS.length]!.key
    }, ms)
  })
  onBeforeUnmount(() => clearInterval(t))
  return { active, pick, touched }
}

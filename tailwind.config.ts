import type { Config } from 'tailwindcss'

const tok = (name: string) => `rgb(var(--c-${name}) / <alpha-value>)`

/**
 * TriPlan design system — locked tokens from MIGRATION_SPEC.md.
 * Mockup A (Performance Pro).
 */
export default {
  content: [
    './app/**/*.{vue,js,ts}',
    './app/components/**/*.{vue,js,ts}',
    './app/layouts/**/*.vue',
    './app/pages/**/*.vue',
    './app/composables/**/*.ts',
    './app/plugins/**/*.ts',
    './app/error.vue',
    './app/app.vue',
  ],
  theme: {
    extend: {
      // Colours resolve to CSS custom properties defined in assets/css/main.css
      // (light + dark themes). Channels-only vars keep opacity modifiers like
      // `bg-ink/40` working.
      colors: {
        bg: tok('bg'),
        card: tok('surface'),
        surface: tok('surface'),
        ink: {
          DEFAULT: tok('ink'),
          2: tok('ink-2'),
        },
        mute: {
          DEFAULT: tok('mute'),
          2: tok('mute-2'),
        },
        line: tok('line'),
        accent: {
          DEFAULT: tok('accent'),
          soft: tok('accent-soft'),
        },
        positive: {
          DEFAULT: tok('positive'),
          soft: tok('positive-soft'),
        },
        warn: {
          DEFAULT: tok('warn'),
          soft: tok('warn-soft'),
        },
        // Distinct from run/accent red on purpose — errors must not look like "Run".
        danger: {
          DEFAULT: tok('danger'),
          soft: tok('danger-soft'),
        },
        // Fixed light text for the always-dark sport gradient heroes.
        'on-dark': tok('on-dark'),
        // Canonical sport palette — mirrored in app/utils/sport.ts.
        sport: {
          swim: tok('sport-swim'),
          bike: tok('sport-bike'),
          run: tok('sport-run'),
          strength: tok('sport-strength'),
          brick: tok('sport-brick'),
          rest: tok('sport-rest'),
          test: tok('sport-test'),
          other: tok('sport-other'),
          ski: tok('sport-ski'),
          basketball: tok('sport-basketball'),
          climbing: tok('sport-climbing'),
        },
      },
      fontFamily: {
        display: ['Anybody', 'system-ui', 'sans-serif'],
        sans: ['Sora', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      borderRadius: {
        card: '22px',
        'card-tight': '16px',
      },
      letterSpacing: {
        chip: '0.12em',
        mono: '0.12em',
      },
      boxShadow: {
        nav: '0 10px 30px rgba(0, 0, 0, 0.18)',
        'ring-coral': '0 0 0 1px rgb(var(--c-accent))',
        // Warm paper-tinted elevation — never pure black, so cards read as
        // sheets resting on the cream background rather than floating in space.
        soft: '0 1px 2px rgba(38, 30, 18, 0.04), 0 4px 16px rgba(38, 30, 18, 0.05)',
        lift: '0 2px 6px rgba(38, 30, 18, 0.05), 0 14px 36px rgba(38, 30, 18, 0.10)',
        hero: '0 4px 14px rgba(38, 30, 18, 0.07), 0 28px 64px rgba(38, 30, 18, 0.13)',
        pop: '0 10px 28px rgb(var(--c-accent) / 0.24)',
      },
      maxWidth: {
        mobile: '480px',
        desktop: '1200px',
      },
      transitionTimingFunction: {
        // Expressive ease-out used for reveals and hovers — fast start, soft land.
        out: 'cubic-bezier(0.16, 1, 0.3, 1)',
      },
      keyframes: {
        'tp-rise': {
          from: { opacity: '0', transform: 'translateY(12px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        'tp-fade': {
          from: { opacity: '0' },
          to: { opacity: '1' },
        },
        'tp-scale-in': {
          from: { opacity: '0', transform: 'scale(0.96)' },
          to: { opacity: '1', transform: 'scale(1)' },
        },
        'tp-draw': {
          from: { 'stroke-dashoffset': '1' },
          to: { 'stroke-dashoffset': '0' },
        },
        'tp-sheen': {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
      },
      animation: {
        rise: 'tp-rise 0.62s cubic-bezier(0.16, 1, 0.3, 1) both',
        fade: 'tp-fade 0.5s ease-out both',
        'scale-in': 'tp-scale-in 0.45s cubic-bezier(0.16, 1, 0.3, 1) both',
        sheen: 'tp-sheen 1.4s ease-in-out infinite',
      },
    },
  },
  plugins: [],
} satisfies Config

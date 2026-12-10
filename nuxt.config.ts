// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-05-01',
  devtools: { enabled: true },
  srcDir: 'app/',
  serverDir: 'server/',
  future: {
    compatibilityVersion: 4,
  },
  routeRules: {
    // Signed-in pages render in the browser: the server (0.2 vCPU in production)
    // only answers their API calls instead of rendering every page to HTML first.
    // Public pages keep server rendering for search engines and link previews.
    '/**': { ssr: false },
    '/learn': { ssr: true },
    '/learn/**': { ssr: true },
    '/welcome': { ssr: true },
    '/welcome/**': { ssr: true },
    '/wrapped/s/**': { ssr: true },
    '/invite/**': { ssr: true },
    '/privacy': { ssr: true },
    '/terms': { ssr: true },
    '/legal': { ssr: true },
    '/login': { ssr: true },
    '/register': { ssr: true },
    // The page was renamed from Stats to Fitness; keep old links and bookmarks working.
    '/stats': { redirect: '/fitness' },
    '/settings/sync': { redirect: '/settings/integrations' },
  },
  nitro: {
    // Bundle the app's zod. Left external, the output hoists better-auth's
    // zod 4 to node_modules/zod, so app code (written against the root zod 3)
    // ran on zod 4 in production and `zod/v4` failed to resolve.
    externals: { inline: ['zod'] },
    // Ship .br/.gz copies of the JS/CSS/fonts so they go out compressed at no CPU
    // cost. Dynamic responses are compressed by server/plugins/compress.ts.
    compressPublicAssets: { gzip: true, brotli: true },
    // Learn articles + sources (content/learn), read with useStorage('assets:learn').
    // Dev reads the files live; the build bundles them into the server output.
    serverAssets: [{ baseName: 'learn', dir: '../content/learn' }],
    experimental: {
      tasks: true,
    },
    // DISABLE_CRON=1 (read when `nuxt dev` / `nuxt build` starts) turns every schedule
    // off: once production runs the jobs, a laptop must not sync, brief or push too.
    scheduledTasks: process.env.DISABLE_CRON === '1' ? {} : {
      // Every 30 minutes, pull activities + wellness for connected users.
      '*/30 * * * *': ['sync:intervals-icu'],
      // Garmin Connect (Personal API, pull), offset from the intervals sync.
      '20,50 * * * *': ['sync:garmin'],
      // Offset 5 min from sync so reconcile sees fresh data each cycle.
      '5,35 * * * *': ['reconcile:run'],
      // Stream-based durability metrics, offset from sync/reconcile.
      '15,45 * * * *': ['durability:backfill'],
      // Nightly threshold detection (~30 intervals.icu calls per user).
      '30 4 * * *': ['thresholds:detect'],
      // Sunday 20:00 Bucharest (EEST); per-user tz picks the reviewed week.
      '0 17 * * 0': ['review:weekly'],
      // Hourly; each athlete is only acted on inside their own Sunday 18:00–23:59.
      '40 * * * *': ['plan:sunday-replan'],
      // Debriefs still queued after sync (OpenAI errors, restarts).
      '25,55 * * * *': ['coach:debriefs'],
      // Morning brief: once per athlete per local day, after last night's sleep syncs
      // and no later than their chosen hour (offset from the :00/:30 and :20/:50 syncs).
      '8,23,38,53 * * * *': ['notify:morning-brief'],
      // Phone nudges (notifications v2): quiet hours, cap and dedupe inside notify().
      '3,18,33,48 * * * *': ['notify:nudges'],
    },
  },
  modules: ['@nuxt/fonts'],
  css: ['~/assets/css/main.css'],
  postcss: {
    plugins: {
      tailwindcss: {},
      autoprefixer: {},
    },
  },
  app: {
    head: {
      htmlAttrs: { lang: 'en' },
      title: 'TriPlan',
      meta: [
        { charset: 'utf-8' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'description', content: 'Your AI-coached triathlon training plan.' },
        { name: 'theme-color', content: '#f6f4ee', media: '(prefers-color-scheme: light)' },
        { name: 'theme-color', content: '#11100e', media: '(prefers-color-scheme: dark)' },
        { name: 'apple-mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-title', content: 'TriPlan' },
      ],
      // Same as THEME_INIT_SCRIPT (app/composables/useTheme.ts), here so the
      // browser-rendered pages' HTML shell applies a stored dark theme before
      // first paint too; app.vue's copy (same key) replaces it once Vue runs.
      script: [{
        key: 'theme-init',
        innerHTML: `(function(){try{var t=localStorage.getItem('triplan-theme');if(t==='light'||t==='dark')document.documentElement.setAttribute('data-theme',t)}catch(e){}})()`,
        tagPosition: 'head',
      }],
      link: [
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
        { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
        { rel: 'manifest', href: '/site.webmanifest' },
      ],
    },
  },
  fonts: {
    families: [
      // Display: variable axes for width + weight
      { name: 'Anybody', provider: 'google', weights: [600, 700, 800], styles: ['normal'] },
      // Body
      { name: 'Sora', provider: 'google', weights: [300, 400, 500, 600, 700], styles: ['normal'] },
      // Mono / numerics
      { name: 'JetBrains Mono', provider: 'google', weights: [400, 500, 600, 700], styles: ['normal'] },
    ],
  },
  runtimeConfig: {
    // Server-only — never exposed to client
    databaseUrl: process.env.DATABASE_URL,
    betterAuthSecret: process.env.BETTER_AUTH_SECRET,
    googleClientId: process.env.GOOGLE_CLIENT_ID,
    googleClientSecret: process.env.GOOGLE_CLIENT_SECRET,
    resendApiKey: process.env.RESEND_API_KEY,
    resendFromEmail: process.env.RESEND_FROM_EMAIL,
    openaiApiKey: process.env.OPENAI_API_KEY,
    public: {
      appUrl: process.env.APP_URL || 'http://localhost:3000',
      // Show "Continue with Google" only when the OAuth client is configured.
      googleAuth: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
    },
  },
})

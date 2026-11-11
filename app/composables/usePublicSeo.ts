/**
 * Canonical URL and share tags for the public pages (Learn, legal). Titles
 * and descriptions stay with each page's own useSeoMeta; this adds what
 * search engines and link previews need: one canonical address on APP_URL
 * (never the request host), og:url / site name / image, and, for articles,
 * schema.org Article data.
 */
export function usePublicSeo(opts: {
  path: MaybeRefOrGetter<string>
  type?: 'website' | 'article'
  article?: MaybeRefOrGetter<{ title: string; description: string; dateModified: string } | null>
}) {
  const base = useRuntimeConfig().public.appUrl.replace(/\/+$/, '')
  const url = computed(() => `${base}${toValue(opts.path)}`)
  useHead({
    link: [{ rel: 'canonical', href: url }],
    script: computed(() => {
      const a = opts.article ? toValue(opts.article) : null
      if (!a) return []
      return [
        {
          type: 'application/ld+json',
          innerHTML: JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'Article',
            headline: a.title,
            description: a.description,
            dateModified: a.dateModified,
            mainEntityOfPage: url.value,
            publisher: { '@type': 'Organization', name: 'TriPlan' },
          }),
        },
      ]
    }),
  })
  useSeoMeta({
    ogUrl: url,
    ogType: opts.type ?? 'website',
    ogSiteName: 'TriPlan',
    ogImage: `${base}/icon-512.png`,
    twitterCard: 'summary',
  })
}

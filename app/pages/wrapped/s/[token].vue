<script setup lang="ts">
/** A shared Season Wrapped: public, no sign-in. Only the sections the athlete switched on. */
import type { ApiPublicWrapped } from '~~/shared/schemas/wrapped'
import type { SlideCtx } from '~/components/wrapped/format'

definePageMeta({ layout: false })

const route = useRoute()
const token = String(route.params.token)
const { data, error } = await useAsyncData(`wrapped-public-${token}`, () => $fetch<ApiPublicWrapped>(`/api/wrapped/public/${encodeURIComponent(token)}`))

const ctx = computed<SlideCtx | null>(() =>
  data.value ? { data: data.value.data, firstName: data.value.firstName, story: data.value.story, publicView: true } : null,
)
const title = computed(() => (data.value ? `${data.value.firstName}'s ${data.value.year} in sport · TriPlan` : 'Season Wrapped · TriPlan'))
useSeoMeta({
  title,
  ogTitle: title,
  description: 'A year of triathlon training, wrapped up.',
  ogDescription: 'A year of triathlon training, wrapped up.',
  ogType: 'website',
  robots: 'noindex, nofollow',
})
</script>

<template>
  <div class="min-h-dvh bg-bg text-ink">
    <ClientOnly>
      <WrappedViewer v-if="ctx" :ctx="ctx" />
      <template #fallback><div class="min-h-dvh bg-bg" /></template>
    </ClientOnly>
    <div v-if="error || !data" class="min-h-dvh flex flex-col items-center justify-center gap-4 px-6 text-center">
      <p class="font-display font-extrabold text-[30px] tracking-tight">This recap isn't available.</p>
      <p class="text-[14px] text-mute max-w-[340px]">The link may have been switched off by its owner.</p>
      <NuxtLink to="/" class="px-5 py-2.5 rounded-full bg-ink text-bg text-[11px] font-mono uppercase tracking-mono focus-coral">Go to TriPlan</NuxtLink>
    </div>
  </div>
</template>

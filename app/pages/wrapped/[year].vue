<script setup lang="ts">
/**
 * Your Season Wrapped (athlete view): the story player plus the share sheet.
 * Loads on the client: the first build computes the year and writes the story.
 */
import type { ApiWrapped } from '~~/shared/schemas/wrapped'
import type { SlideCtx } from '~/components/wrapped/format'

definePageMeta({ middleware: 'auth', layout: false })

const route = useRoute()
const router = useRouter()
const year = Number(route.params.year)
if (!Number.isInteger(year) || year < 2000 || year > 2100) throw createError({ statusCode: 404, statusMessage: 'Not found' })
useHead({ title: `Your ${year} Wrapped` })

const api = useApi()
const { data, status, error, refresh } = await useAsyncData(`wrapped-${year}`, () => api<ApiWrapped>(`/api/wrapped/${year}`), { server: false })
const wrapped = ref<ApiWrapped | null>(null)
watch(data, (v) => v && (wrapped.value = v), { immediate: true })

// 'idle' is what useAsyncData reports during SSR with server:false: treat it as loading.
const loading = computed(() => status.value === 'idle' || status.value === 'pending')
const ctx = computed<SlideCtx | null>(() =>
  wrapped.value ? { data: wrapped.value.data, firstName: wrapped.value.firstName, story: wrapped.value.story, publicView: false } : null,
)
function close() {
  if (window.history.length > 1) router.back()
  else router.push('/')
}
</script>

<template>
  <div class="min-h-dvh bg-bg text-ink">
    <WrappedViewer v-if="ctx" :ctx="ctx" :owner="wrapped" @close="close" @changed="wrapped = $event" />
    <div v-else-if="error" class="min-h-dvh flex flex-col items-center justify-center gap-4 px-6 text-center">
      <p class="font-display font-extrabold text-[28px] tracking-tight">We couldn't build your {{ year }} Wrapped.</p>
      <p class="text-[14px] text-mute max-w-[360px]">{{ error.message || 'Something went wrong on our side.' }}</p>
      <div class="flex gap-2">
        <button type="button" class="px-5 py-2.5 rounded-full bg-ink text-bg text-[11px] font-mono uppercase tracking-mono focus-coral" @click="refresh()">Try again</button>
        <NuxtLink to="/" class="px-5 py-2.5 rounded-full border border-line text-[11px] font-mono uppercase tracking-mono focus-coral">Home</NuxtLink>
      </div>
    </div>
    <div v-else-if="loading" class="min-h-dvh flex flex-col items-center justify-center gap-5 px-6 text-center" aria-busy="true">
      <div class="font-display font-extrabold text-[96px] leading-none tracking-[-0.04em] animate-pulse">{{ String(year).slice(0, 2) }}<span class="text-accent">{{ String(year).slice(2) }}</span></div>
      <p class="text-[14px] text-mute">Counting up your year…</p>
    </div>
  </div>
</template>

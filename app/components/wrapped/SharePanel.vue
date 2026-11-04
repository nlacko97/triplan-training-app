<script setup lang="ts">
/** Share sheet (owner only): images, the public link and which sections it shows. */
import { SHARE_SECTIONS, SHARE_SECTION_LABELS, type ApiWrapped, type ShareOptions, type ShareSection } from '~~/shared/schemas/wrapped'
import { fmtDayLong } from './format'
import type { ExportSpec } from './export'

const props = defineProps<{ wrapped: ApiWrapped; busyImage: boolean; slideLabel: string }>()
const emit = defineEmits<{ close: []; changed: [ApiWrapped]; image: [ExportSpec | 'current'] }>()

const api = useApi()
const busy = ref(false)
const error = ref<string | null>(null)
const copied = ref(false)

const present = computed<ShareSection[]>(() => {
  const d = props.wrapped.data
  return SHARE_SECTIONS.filter((s) => (s === 'story' ? !!props.wrapped.story : !!d[s as keyof typeof d]))
})
const link = computed(() => (props.wrapped.shareToken && import.meta.client ? `${window.location.origin}/wrapped/s/${props.wrapped.shareToken}` : ''))

async function call(fn: () => Promise<ApiWrapped>) {
  busy.value = true
  error.value = null
  try {
    emit('changed', await fn())
  } catch (e) {
    error.value = e instanceof Error && e.message ? e.message : 'That did not work. Try again.'
  } finally {
    busy.value = false
  }
}
const year = computed(() => props.wrapped.year)
const toggle = () => call(() => api<ApiWrapped>(`/api/wrapped/${year.value}/share`, { method: 'PUT', body: { enabled: !props.wrapped.shareToken, options: props.wrapped.shareOptions } }))
const setOption = (s: ShareSection, on: boolean) =>
  call(() => api<ApiWrapped>(`/api/wrapped/${year.value}/share`, { method: 'PUT', body: { enabled: true, options: { [s]: on } as Partial<ShareOptions> } }))
const refresh = () => call(() => api<ApiWrapped>(`/api/wrapped/${year.value}/refresh`, { method: 'POST' }))

async function copy() {
  try {
    await navigator.clipboard.writeText(link.value)
    copied.value = true
    setTimeout(() => (copied.value = false), 1800)
  } catch {
    error.value = 'Could not copy. Select the link and copy it by hand.'
  }
}
onMounted(() => {
  const onKey = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopPropagation(), emit('close'))
  window.addEventListener('keydown', onKey, true)
  onBeforeUnmount(() => window.removeEventListener('keydown', onKey, true))
})
</script>

<template>
  <div class="fixed inset-0 z-[80] flex items-end md:items-center justify-center" role="dialog" aria-modal="true" aria-label="Share your Wrapped">
    <button type="button" class="absolute inset-0 bg-ink/55 backdrop-blur-sm" aria-label="Close" @click="emit('close')" />
    <div class="relative w-full md:w-[520px] max-h-[88dvh] overflow-y-auto bg-bg text-ink rounded-t-[28px] md:rounded-[28px] border border-line shadow-hero p-5 md:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
      <div class="flex items-start justify-between gap-3">
        <div>
          <p class="text-[11px] font-mono uppercase tracking-mono text-mute-2">Share</p>
          <h2 class="font-display font-extrabold text-[26px] leading-none mt-1 tracking-tight">Your {{ wrapped.year }} Wrapped</h2>
        </div>
        <button type="button" class="w-9 h-9 rounded-full border border-line flex items-center justify-center hover:border-ink focus-coral" aria-label="Close" @click="emit('close')">
          <svg viewBox="0 0 24 24" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M6 18 18 6" /></svg>
        </button>
      </div>

      <section class="mt-5">
        <h3 class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-2">Images</h3>
        <div class="grid gap-2">
          <button type="button" class="flex items-center justify-between gap-3 px-4 py-3 rounded-card-tight border border-line text-left hover:border-ink transition disabled:opacity-50 focus-coral" :disabled="busyImage" @click="emit('image', { kind: 'summary', format: 'story' })">
            <span><span class="block text-[14px] font-semibold">Summary · story</span><span class="block text-[12px] text-mute font-mono">1080 × 1920</span></span>
            <span class="text-[12px] font-mono uppercase tracking-mono text-accent">{{ busyImage ? 'Working…' : 'Share' }}</span>
          </button>
          <button type="button" class="flex items-center justify-between gap-3 px-4 py-3 rounded-card-tight border border-line text-left hover:border-ink transition disabled:opacity-50 focus-coral" :disabled="busyImage" @click="emit('image', { kind: 'summary', format: 'square' })">
            <span><span class="block text-[14px] font-semibold">Summary · square</span><span class="block text-[12px] text-mute font-mono">1080 × 1080</span></span>
            <span class="text-[12px] font-mono uppercase tracking-mono text-accent">{{ busyImage ? 'Working…' : 'Share' }}</span>
          </button>
          <button type="button" class="flex items-center justify-between gap-3 px-4 py-3 rounded-card-tight border border-line text-left hover:border-ink transition disabled:opacity-50 focus-coral" :disabled="busyImage" @click="emit('image', 'current')">
            <span><span class="block text-[14px] font-semibold">This slide · {{ slideLabel }}</span><span class="block text-[12px] text-mute font-mono">1080 × 1920</span></span>
            <span class="text-[12px] font-mono uppercase tracking-mono text-accent">{{ busyImage ? 'Working…' : 'Share' }}</span>
          </button>
        </div>
      </section>

      <section class="mt-6">
        <div class="flex items-center justify-between gap-4">
          <div>
            <h3 class="text-[14px] font-semibold">Public link</h3>
            <p class="text-[12.5px] text-mute mt-0.5">Anyone with the link sees the sections you pick. Never health data.</p>
          </div>
          <button
            type="button" role="switch" :aria-checked="!!wrapped.shareToken" aria-label="Public link"
            class="relative shrink-0 w-12 h-7 rounded-full transition focus-coral disabled:opacity-60"
            :class="wrapped.shareToken ? 'bg-accent' : 'bg-line'" :disabled="busy" @click="toggle"
          >
            <span class="absolute top-0.5 left-0.5 w-6 h-6 rounded-full bg-white shadow transition-transform" :class="wrapped.shareToken ? 'translate-x-5' : ''" />
          </button>
        </div>
        <template v-if="wrapped.shareToken">
          <div class="mt-3 flex gap-2">
            <input :value="link" readonly aria-label="Public link" class="flex-1 min-w-0 px-3 py-2 rounded-card-tight border border-line bg-surface text-[13px] font-mono" @focus="($event.target as HTMLInputElement).select()" />
            <button type="button" class="px-4 py-2 rounded-card-tight bg-ink text-bg text-[11px] font-mono uppercase tracking-mono focus-coral" @click="copy">{{ copied ? 'Copied' : 'Copy' }}</button>
          </div>
          <fieldset class="mt-4">
            <legend class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-2">Show on the public page</legend>
            <label v-for="s in present" :key="s" class="flex items-center gap-3 py-1.5 text-[14px] cursor-pointer">
              <input type="checkbox" class="w-4 h-4 accent-[rgb(var(--c-accent))]" :checked="wrapped.shareOptions[s]" :disabled="busy" @change="setOption(s, ($event.target as HTMLInputElement).checked)" />
              {{ SHARE_SECTION_LABELS[s] }}
            </label>
          </fieldset>
          <p class="mt-3 text-[12.5px] text-mute">
            The public page is a snapshot{{ wrapped.sharedAt ? ` from ${fmtDayLong(wrapped.sharedAt.slice(0, 10))}` : '' }}. It changes only when you press Update.
          </p>
        </template>
      </section>

      <section class="mt-5 pt-4 border-t border-line flex items-center justify-between gap-3">
        <p class="text-[12.5px] text-mute">Numbers as of {{ new Date(wrapped.updatedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) }}</p>
        <button type="button" class="px-4 py-2 rounded-card-tight border border-line text-[11px] font-mono uppercase tracking-mono hover:border-ink disabled:opacity-50 focus-coral" :disabled="busy" @click="refresh">{{ busy ? 'Working…' : 'Update' }}</button>
      </section>
      <p v-if="error" class="mt-3 text-[13px] text-danger" role="alert">{{ error }}</p>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * "Postcard" sheet on the activity page (owner only): a live preview of the
 * card scaled to fit, the choices (format, look, up to six numbers, verdict
 * and route on/off) and Share/Save, which renders the card to a PNG on the
 * device (html-to-image, as Wrapped does) and hands it to the share sheet.
 * The Clear look exports a transparent PNG to lay over a photo in a story.
 */
import type { RouteShape } from '~~/shared/routeShape'
import type { ActivityDetail, ActivityExtras, ReplayLap, StreamsResponse } from '~~/server/services/replay/types'
import type { Verdict } from '~~/server/services/replay/analysis'
import { renderPng, shareOrDownload } from '~/components/wrapped/export'
import {
  MAX_STATS,
  POSTCARD_SIZE,
  defaultStatKeys,
  intensityProfile,
  postcardDate,
  postcardFilename,
  postcardStats,
  structureBars,
  toggleStat,
  type ClearInk,
  type PostcardFormat,
  type PostcardStyle,
} from './format'

const props = defineProps<{
  activity: ActivityDetail
  extras: ActivityExtras
  verdict: Verdict | null
  laps: ReplayLap[]
  work: Set<number>
  structured: boolean
  streams: StreamsResponse | null
  ftp: number | null
  thresholdSpeed: number | null
  cadenceScale: number
}>()
const emit = defineEmits<{ close: [] }>()
const api = useApi()

const LOOK_KEY = 'triplan:postcard-look'
const LOOKS: Array<{ key: PostcardStyle; label: string }> = [
  { key: 'sport', label: 'Sport' },
  { key: 'ink', label: 'Night' },
  { key: 'paper', label: 'Paper' },
  { key: 'clear', label: 'Clear' },
]
const INK_KEY = 'triplan:postcard-clear-ink'

const format = ref<PostcardFormat>('story')
const look = ref<PostcardStyle>('sport')
const clearInk = ref<ClearInk>('light')
const showVerdict = ref(true)
const showRoute = ref(true)
const allStats = computed(() => postcardStats(props.activity, props.extras, props.cadenceScale))
const picked = ref<string[]>(defaultStatKeys(allStats.value))
const stats = computed(() => picked.value.map((k) => allStats.value.find((s) => s.key === k)).filter((s): s is NonNullable<typeof s> => !!s))

const route = ref<RouteShape | null>(null)
const routeLoading = ref(true)
const bars = computed(() => (props.structured ? structureBars(props.laps, props.work, props.activity.sport, { ftp: props.ftp, thresholdSpeed: props.thresholdSpeed }) : null))
const profile = computed(() => {
  if (bars.value) return null
  const s = props.streams
  if (!s) return null
  const sport = props.activity.sport
  const series = sport === 'bike' ? (s.power ?? s.heartrate) : sport === 'run' || sport === 'swim' ? (s.velocity ?? s.heartrate) : s.heartrate
  return intensityProfile(series)
})
const verdict = computed(() => (showVerdict.value && props.verdict ? { label: props.verdict.label, headline: props.verdict.headline } : null))
const size = computed(() => POSTCARD_SIZE[format.value])

/* ── fit the preview ── */
const box = ref<HTMLElement | null>(null)
const boxSize = ref({ w: 320, h: 560 })
const scale = computed(() => Math.min(boxSize.value.w / size.value.w, boxSize.value.h / size.value.h))
let ro: ResizeObserver | undefined

onMounted(async () => {
  try {
    const saved = localStorage.getItem(LOOK_KEY)
    if (saved === 'sport' || saved === 'ink' || saved === 'paper' || saved === 'clear') look.value = saved
    const ink = localStorage.getItem(INK_KEY)
    if (ink === 'light' || ink === 'dark') clearInk.value = ink
  } catch {
    /* private mode */
  }
  if (box.value) {
    ro = new ResizeObserver(([e]) => {
      if (e) boxSize.value = { w: e.contentRect.width, h: e.contentRect.height }
    })
    ro.observe(box.value)
  }
  const onKey = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopPropagation(), emit('close'))
  window.addEventListener('keydown', onKey, true)
  onBeforeUnmount(() => window.removeEventListener('keydown', onKey, true))
  try {
    route.value = (await api<{ shape: RouteShape | null }>(`/api/friends/route/${props.activity.id}`)).shape
  } catch {
    route.value = null
  } finally {
    routeLoading.value = false
  }
})
onBeforeUnmount(() => ro?.disconnect())
watch([look, clearInk], ([l, i]) => {
  try {
    localStorage.setItem(LOOK_KEY, l)
    localStorage.setItem(INK_KEY, i)
  } catch {
    /* private mode */
  }
})

/**
 * Behind a clear card the preview shows a checkerboard (the universal "this is
 * transparent" cue), dark for light text and light for dark text.
 */
const backdrop = computed(() => {
  if (look.value !== 'clear') return {}
  const [a, b] = clearInk.value === 'light' ? ['rgb(var(--c-ink-2))', 'rgb(var(--c-mute))'] : ['rgb(var(--c-surface))', 'rgb(var(--c-line))']
  return { backgroundColor: a, backgroundImage: `conic-gradient(${b} 25%, ${a} 0 50%, ${b} 0 75%, ${a} 0)`, backgroundSize: '28px 28px' }
})

/* ── export ── */
const card = ref<{ $el: HTMLElement } | null>(null)
const busy = ref(false)
const note = ref<string | null>(null)
async function share() {
  const el = card.value?.$el
  if (!el || busy.value) return
  busy.value = true
  note.value = null
  try {
    const blob = await renderPng(el, size.value.w, size.value.h)
    const r = await shareOrDownload(blob, postcardFilename(props.activity.title, props.activity.date), props.activity.title)
    note.value = r === 'downloaded' ? 'Saved to your downloads.' : r === 'shared' ? 'Shared.' : null
  } catch {
    note.value = 'Could not make the image. Try again.'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="fixed inset-0 z-[80] flex items-end md:items-center justify-center" role="dialog" aria-modal="true" aria-label="Session postcard">
    <button type="button" class="absolute inset-0 bg-ink/60 backdrop-blur-sm" aria-label="Close" @click="emit('close')" />
    <div class="relative flex h-[94dvh] w-full flex-col overflow-hidden rounded-t-[28px] border border-line bg-bg text-ink shadow-hero md:h-[88dvh] md:w-[880px] md:flex-row md:rounded-[28px]">
      <!-- preview -->
      <div class="relative min-h-0 flex-1 bg-card md:border-r md:border-line">
        <div ref="box" class="absolute inset-4 md:inset-6">
          <div
            class="absolute left-1/2 top-1/2 overflow-hidden rounded-[18px] shadow-lift"
            :class="look === 'clear' ? 'pin-light' : ''"
            :style="{ width: `${size.w * scale}px`, height: `${size.h * scale}px`, transform: 'translate(-50%, -50%)', ...backdrop }"
          >
            <div :style="{ width: `${size.w}px`, height: `${size.h}px`, transform: `scale(${scale})`, transformOrigin: 'top left' }">
              <PostcardCard
                ref="card"
                :format="format"
                :look="look"
                :clear-ink="clearInk"
                :sport="activity.sport"
                :title="activity.title"
                :date-line="postcardDate(activity.date, activity.startTime ?? null)"
                :stats="stats"
                :verdict="verdict"
                :route="showRoute ? route : null"
                :bars="bars"
                :profile="profile"
                :is-race="!!activity.isRace"
              />
            </div>
          </div>
        </div>
      </div>

      <!--
        controls: on a phone they get at most about half the sheet, so the
        preview above always keeps room. The header and Share stay put; only
        the choices in between scroll.
      -->
      <div class="flex max-h-[52%] min-h-0 shrink-0 flex-col md:max-h-none md:w-[320px]">
        <div class="flex shrink-0 items-start justify-between gap-3 px-4 pb-3 pt-4 md:px-6 md:pt-6">
          <div>
            <p class="text-[11px] font-mono uppercase tracking-mono text-mute-2">Postcard</p>
            <h2 class="mt-1 font-display text-[22px] font-extrabold leading-none tracking-tight">Share this session</h2>
          </div>
          <button type="button" class="flex h-9 w-9 items-center justify-center rounded-full border border-line hover:border-ink focus-coral" aria-label="Close" @click="emit('close')">
            <svg viewBox="0 0 24 24" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M6 18 18 6" /></svg>
          </button>
        </div>

        <div class="grid min-h-0 flex-1 grid-cols-1 content-start gap-y-4 overflow-y-auto overscroll-contain px-4 py-1 md:px-6">
          <fieldset>
            <legend class="mb-1.5 text-[11px] font-mono uppercase tracking-mono text-mute-2">Size</legend>
            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="f in (['story', 'portrait'] as const)"
                :key="f"
                type="button"
                class="rounded-full border px-3 py-1.5 text-[12px] font-medium transition focus-coral"
                :class="format === f ? 'border-ink bg-ink text-bg' : 'border-line hover:border-ink'"
                :aria-pressed="format === f"
                @click="format = f"
              >
                {{ f === 'story' ? 'Story' : 'Post' }}
              </button>
            </div>
          </fieldset>

          <fieldset>
            <legend class="mb-1.5 text-[11px] font-mono uppercase tracking-mono text-mute-2">Look</legend>
            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="l in LOOKS"
                :key="l.key"
                type="button"
                class="rounded-full border px-3 py-1.5 text-[12px] font-medium transition focus-coral"
                :class="look === l.key ? 'border-ink bg-ink text-bg' : 'border-line hover:border-ink'"
                :aria-pressed="look === l.key"
                @click="look = l.key"
              >
                {{ l.label }}
              </button>
            </div>
            <div v-if="look === 'clear'" class="mt-2 flex flex-wrap items-center gap-1.5">
              <span class="mr-1 text-[12px] text-mute">Text</span>
              <button
                v-for="c in (['light', 'dark'] as const)"
                :key="c"
                type="button"
                class="rounded-full border px-3 py-1 text-[12px] transition focus-coral"
                :class="clearInk === c ? 'border-ink bg-ink text-bg' : 'border-line hover:border-ink'"
                :aria-pressed="clearInk === c"
                @click="clearInk = c"
              >
                {{ c === 'light' ? 'White' : 'Black' }}
              </button>
            </div>
            <p v-if="look === 'clear'" class="mt-1.5 text-[11.5px] leading-relaxed text-mute-2">Transparent PNG: add it to a photo in your story as a sticker.</p>
          </fieldset>

          <fieldset>
            <legend class="mb-1.5 text-[11px] font-mono uppercase tracking-mono text-mute-2">Numbers <span class="normal-case tracking-normal">(up to {{ MAX_STATS }}, in the order you tap)</span></legend>
            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="s in allStats"
                :key="s.key"
                type="button"
                class="rounded-full border px-3 py-1.5 text-[12px] transition focus-coral"
                :class="picked.includes(s.key) ? 'border-ink bg-ink text-bg' : 'border-line hover:border-ink'"
                :aria-pressed="picked.includes(s.key)"
                @click="picked = toggleStat(picked, s.key)"
              >
                <span v-if="picked.includes(s.key)" class="mr-1 font-mono text-[10.5px] opacity-70">{{ picked.indexOf(s.key) + 1 }}</span>{{ s.label }}
              </button>
            </div>
          </fieldset>

          <div class="space-y-2">
            <label class="flex items-center gap-2.5 text-[13px]">
              <input v-model="showVerdict" type="checkbox" class="h-4 w-4 accent-[rgb(var(--c-accent))]" :disabled="!props.verdict" />
              Coach verdict
            </label>
            <label class="flex items-center gap-2.5 text-[13px]">
              <input v-model="showRoute" type="checkbox" class="h-4 w-4 accent-[rgb(var(--c-accent))]" :disabled="!route" />
              Route shape
              <span v-if="routeLoading" class="text-[11px] font-mono text-mute-2">loading…</span>
              <span v-else-if="!route" class="text-[11px] font-mono text-mute-2">no GPS</span>
            </label>
            <p class="text-[11.5px] leading-relaxed text-mute-2">The route is drawn as a shape only: no map, no place names, no coordinates.</p>
          </div>
        </div>

        <div class="shrink-0 border-t border-line px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 md:px-6 md:pb-6">
          <button
            type="button"
            class="flex w-full items-center justify-center gap-2 rounded-full bg-accent px-5 py-3 text-[14px] font-semibold text-on-dark shadow-pop transition hover:opacity-95 disabled:opacity-60 focus-coral"
            :disabled="busy"
            @click="share"
          >
            <svg viewBox="0 0 24 24" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7 8l5-5 5 5M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" /></svg>
            {{ busy ? 'Making the image…' : 'Share or save' }}
          </button>
          <p class="mt-2 text-center text-[11.5px] font-mono text-mute" role="status">{{ note ?? size.label }}</p>
        </div>
      </div>
    </div>
  </div>
</template>

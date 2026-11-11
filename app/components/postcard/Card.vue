<script setup lang="ts">
/**
 * One session postcard at its natural size (1080 × 1920 story or 1080 × 1350
 * post). The sheet scales it to fit the screen; the PNG export renders this
 * node as is, so what you see is what you get.
 *
 * Looks: two dark styles on the fixed sport/ink gradients (which pin the light
 * palette), paper (pins the light palette), and clear: no background at all,
 * a transparent PNG to lay over a photo, with a soft shadow under text and
 * lines so they stay readable on any picture.
 *
 * Nothing overflows: after every change the title, numbers, labels and
 * verdict are measured with the real fonts and shrunk until they fit
 * (`largestFitting`). The export captures those fitted sizes.
 */
import type { RouteShape } from '~~/shared/routeShape'
import { sportColor, sportGradientClass, sportIcon, sportLabel, sportTint } from '~/utils/sport'
import {
  POSTCARD_SIZE,
  largestFitting,
  profilePath,
  statColumns,
  statMaxPx,
  type ClearInk,
  type PostcardFormat,
  type PostcardStat,
  type PostcardStyle,
  type StructureBar,
} from './format'

const props = withDefaults(
  defineProps<{
    format: PostcardFormat
    look: PostcardStyle
    clearInk?: ClearInk
    sport: string
    title: string
    dateLine: string
    stats: PostcardStat[]
    verdict: { label: string; headline: string } | null
    route: RouteShape | null
    bars: StructureBar[] | null
    profile: number[] | null
    isRace?: boolean
  }>(),
  { clearInk: 'light', isRace: false },
)

const size = computed(() => POSTCARD_SIZE[props.format])
const story = computed(() => props.format === 'story')
const clear = computed(() => props.look === 'clear')
/** Light text and lines (dark styles, or clear over a darker photo). */
const lightFg = computed(() => props.look === 'sport' || props.look === 'ink' || (clear.value && props.clearInk === 'light'))
const surface = computed(() => {
  if (props.look === 'paper') return 'pin-light bg-bg text-ink'
  if (props.look === 'ink') return 'grad-ink text-on-dark'
  if (props.look === 'sport') return `${sportGradientClass(props.sport)} text-on-dark`
  return props.clearInk === 'light' ? 'pin-light text-on-dark' : 'pin-light text-ink'
})
/** Main stroke: light on dark styles, the sport colour on paper, ink on a clear-dark card. */
const stroke = computed(() => (lightFg.value ? 'rgb(var(--c-on-dark))' : clear.value ? 'rgb(var(--c-ink))' : sportColor(props.sport)))
const faint = (a: number) =>
  lightFg.value ? `rgb(var(--c-on-dark) / ${a})` : clear.value ? `rgb(var(--c-ink) / ${a})` : sportTint(props.sport, a)
/** Clear cards sit on unknown photos: a soft halo in the opposite colour keeps text and lines legible. */
const shade = computed(() => (props.clearInk === 'light' ? 'rgb(var(--c-ink) / 0.5)' : 'rgb(var(--c-on-dark) / 0.6)'))
const rootStyle = computed(() => ({
  width: `${size.value.w}px`,
  height: `${size.value.h}px`,
  ...(clear.value ? { textShadow: `0 2px 16px ${shade.value}, 0 1px 3px ${shade.value}` } : {}),
}))
const artStyle = computed(() => (clear.value ? { filter: `drop-shadow(0 3px 10px ${shade.value})` } : {}))

const pad = 60
const routeVb = computed(() => (props.route ? `${-pad} ${-pad} ${props.route.w + 2 * pad} ${props.route.h + 2 * pad}` : '0 0 1 1'))
const seed = computed(() => [...props.title].reduce((s, c) => (s * 31 + c.charCodeAt(0)) % 997, 7))

/** The strip under the route, or the hero art when there is no route. */
const hasStrip = computed(() => !!(props.bars?.length || props.profile?.length))
const STRIP_W = 904
const stripH = computed(() => {
  if (!props.route) return story.value ? 520 : 330
  if (props.stats.length > 3) return story.value ? 120 : 80
  return story.value ? 150 : 110
})
const profileD = computed(() => (props.profile ? profilePath(props.profile, STRIP_W, stripH.value) : ''))

/* ── numbers grid ── */
const cols = computed(() => statColumns(props.stats.length))
const label = (s: PostcardStat) => (cols.value >= 3 ? s.short : s.label)

/* ── fit to box ── */
const TITLE_LH = 0.92
/** Room under the last title line for descenders (g, y, p), which a 0.92 line height clips. */
const TITLE_PAD = 0.16
const VERDICT_LH = 1.22
const titleMax = computed(() => (story.value ? 104 : 80))
const labelMax = computed(() => (story.value ? 26 : 22))
const verdictMax = computed(() => (story.value ? 42 : 34))
const verdictLines = computed(() => (story.value ? 3 : 2))

const titlePx = ref(titleMax.value)
const valuePx = ref(statMaxPx(props.format, props.stats.length))
const labelPx = ref(labelMax.value)
const verdictPx = ref(verdictMax.value)

const titleEl = ref<HTMLElement | null>(null)
const verdictEl = ref<HTMLElement | null>(null)
const statsEl = ref<HTMLElement | null>(null)

function setPx(els: HTMLElement[], px: number) {
  for (const el of els) el.style.fontSize = `${px}px`
}
const fitsWidth = (els: HTMLElement[]) => els.every((el) => el.scrollWidth <= el.clientWidth + 1)
const fitsLines = (el: HTMLElement, px: number, lh: number, lines: number) => el.scrollHeight <= Math.ceil(px * lh * lines) + 2

let fitRun = 0
async function fit() {
  const run = ++fitRun
  await nextTick()
  try {
    await document.fonts?.ready
  } catch {
    /* no font loading API */
  }
  if (run !== fitRun) return

  const t = titleEl.value
  if (t) {
    titlePx.value = largestFitting(titleMax.value, 40, (px) => {
      setPx([t], px)
      return t.scrollHeight <= Math.ceil(px * (TITLE_LH * 3 + TITLE_PAD)) + 2 && fitsWidth([t])
    })
    setPx([t], titlePx.value)
  }

  const box = statsEl.value
  if (box) {
    const values = [...box.querySelectorAll<HTMLElement>('[data-fit="value"]')]
    const labels = [...box.querySelectorAll<HTMLElement>('[data-fit="label"]')]
    valuePx.value = largestFitting(statMaxPx(props.format, props.stats.length), 36, (px) => {
      setPx(values, px)
      return fitsWidth(values)
    })
    setPx(values, valuePx.value)
    labelPx.value = largestFitting(labelMax.value, 14, (px) => {
      setPx(labels, px)
      return fitsWidth(labels)
    })
    setPx(labels, labelPx.value)
  }

  const v = verdictEl.value
  if (v) {
    verdictPx.value = largestFitting(verdictMax.value, 22, (px) => {
      setPx([v], px)
      return fitsLines(v, px, VERDICT_LH, verdictLines.value)
    })
    setPx([v], verdictPx.value)
  }
}

onMounted(fit)
watch(
  () => [props.title, props.stats.map((s) => `${s.key}:${s.value}`).join('|'), props.verdict?.headline, props.format, props.look, props.clearInk],
  fit,
)
defineExpose({ fit })
</script>

<template>
  <div class="postcard relative overflow-hidden font-sans" :class="surface" :style="rootStyle">
    <!-- texture (not on a clear card: the photo is the background) -->
    <WrappedContours
      v-if="!clear"
      class="absolute inset-0 h-full w-full"
      :style="{ color: lightFg ? 'rgb(var(--c-on-dark))' : sportColor(sport) }"
      :seed="seed"
      :cx="880"
      :cy="story ? 520 : 360"
    />
    <div v-if="look === 'paper'" class="absolute inset-0" :style="{ background: `radial-gradient(900px 800px at 92% 0%, ${sportTint(sport, 0.16)}, transparent 70%)` }" />

    <div class="relative flex h-full flex-col" :class="story ? 'px-[88px] pt-[96px] pb-[84px]' : 'px-[80px] pt-[72px] pb-[64px]'">
      <!-- header -->
      <header class="flex shrink-0 items-center justify-between" :style="artStyle">
        <span class="flex items-center gap-[18px] font-mono text-[26px] font-semibold uppercase tracking-[0.2em]">
          <span
            class="flex h-[54px] w-[54px] items-center justify-center rounded-[14px] font-display text-[22px] font-bold tracking-normal"
            :style="lightFg ? { background: 'rgb(var(--c-on-dark))', color: 'rgb(var(--c-ink))', textShadow: 'none' } : { background: 'rgb(var(--c-ink))', color: 'rgb(var(--c-bg))', textShadow: 'none' }"
          >TP</span>
          TriPlan
        </span>
        <span
          class="flex items-center gap-[14px] rounded-full px-[26px] py-[12px] font-mono text-[26px] font-bold uppercase tracking-[0.14em]"
          :style="{ background: faint(lightFg ? 0.16 : 0.14), boxShadow: `inset 0 0 0 2px ${faint(lightFg ? 0.32 : 0.3)}` }"
        >
          <svg viewBox="0 0 24 24" class="h-[34px] w-[34px]" fill="none" :style="{ stroke }" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="sportIcon(sport)" /></svg>
          {{ isRace ? 'Race' : sportLabel(sport) }}
        </span>
      </header>

      <!-- date + title -->
      <p class="shrink-0 truncate font-mono uppercase tracking-[0.16em] opacity-80" :class="story ? 'mt-[84px] text-[28px]' : 'mt-[48px] text-[24px]'">{{ dateLine }}</p>
      <h1
        ref="titleEl"
        class="pc-clamp shrink-0 font-display-x font-extrabold tracking-tight [overflow-wrap:anywhere]"
        :class="story ? 'mt-[22px] -mb-[0.16em]' : 'mt-[16px] -mb-[0.16em]'"
        :style="{ '--lines': 3, fontSize: `${titlePx}px`, lineHeight: TITLE_LH, paddingBottom: `${TITLE_PAD}em` }"
      >
        {{ title }}
      </h1>

      <!-- art: the route, else the session's structure, else the sport mark -->
      <div class="relative min-h-0 flex-1" :class="story ? 'my-[48px]' : 'my-[30px]'" :style="artStyle">
        <svg v-if="route" :viewBox="routeVb" preserveAspectRatio="xMidYMid meet" class="absolute inset-0 h-full w-full" role="img" aria-label="Route shape">
          <path v-if="!clear" :d="route.d" fill="none" :stroke="faint(0.22)" stroke-width="26" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" />
          <path :d="route.d" fill="none" :stroke="stroke" stroke-width="8" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" />
          <circle :cx="route.start[0]" :cy="route.start[1]" r="14" :fill="look === 'paper' ? 'rgb(var(--c-bg))' : 'transparent'" :stroke="stroke" stroke-width="7" vector-effect="non-scaling-stroke" />
          <circle :cx="route.end[0]" :cy="route.end[1]" r="16" :fill="stroke" vector-effect="non-scaling-stroke" />
        </svg>
        <div v-else-if="hasStrip" class="absolute inset-0 flex items-center">
          <PostcardStrip :bars="bars" :profile-d="profileD" :w="STRIP_W" :h="stripH" :stroke="stroke" :faint="faint" />
        </div>
        <div v-else class="absolute inset-0 flex items-center justify-center">
          <svg viewBox="0 0 24 24" class="h-[300px] w-[300px] opacity-25" fill="none" :style="{ stroke }" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="sportIcon(sport)" /></svg>
        </div>
      </div>

      <!-- structure strip under the route -->
      <PostcardStrip v-if="route && hasStrip" class="shrink-0" :style="artStyle" :bars="bars" :profile-d="profileD" :w="STRIP_W" :h="stripH" :stroke="stroke" :faint="faint" />

      <!-- numbers: 1–3 in a row, 4 as 2×2, 5–6 as two rows of three -->
      <dl
        v-if="stats.length"
        ref="statsEl"
        class="grid shrink-0"
        :class="story ? 'mt-[52px] gap-x-[48px] gap-y-[36px]' : 'mt-[30px] gap-x-[40px] gap-y-[22px]'"
        :style="{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }"
      >
        <div v-for="s in stats" :key="s.key" class="min-w-0">
          <dt data-fit="label" class="overflow-hidden whitespace-nowrap font-mono uppercase tracking-[0.14em] opacity-80" :style="{ fontSize: `${labelPx}px` }">{{ label(s) }}</dt>
          <dd data-fit="value" class="mt-[0.06em] overflow-hidden whitespace-nowrap" :style="{ fontSize: `${valuePx}px` }">
            <span class="font-display-x font-extrabold leading-none tracking-tight tnum">{{ s.value }}</span>
            <span v-if="s.unit" class="ml-[0.08em] font-mono text-[0.24em] opacity-80">{{ s.unit }}</span>
          </dd>
        </div>
      </dl>

      <!-- verdict -->
      <div v-if="verdict" class="shrink-0 border-l-[7px] pl-[30px]" :class="story ? 'mt-[56px]' : 'mt-[32px]'" :style="{ borderColor: stroke }">
        <p class="truncate font-mono font-semibold uppercase tracking-[0.16em] opacity-85" :class="story ? 'text-[25px]' : 'text-[22px]'">{{ verdict.label }}</p>
        <p
          ref="verdictEl"
          class="pc-clamp mt-[10px] font-medium"
          :style="{ '--lines': verdictLines, fontSize: `${verdictPx}px`, lineHeight: VERDICT_LH }"
        >
          {{ verdict.headline }}
        </p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pc-clamp {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: var(--lines, 3);
  overflow: hidden;
}
</style>

<script setup lang="ts">
/**
 * Feature page, version C: "Index" (searchable catalogue, follows light/dark).
 * Every feature TriPlan ships, from `utils/landing-features.ts`, as one list
 * you can search and filter by area, sport and "key features only". Each row
 * says what you get, what it does, which sports, what it needs and where it
 * lives in the app. Desktop has a sticky live preview of the selected row;
 * on phones the preview opens inline.
 */
import { APP_DARK, APP_LIGHT } from '~/utils/landing-app'
import { AREAS, FEATURES, FEATURE_SPORT_LABEL, type Feature, type FeatureArea, type FeatureSport } from '~/utils/landing-features'

definePageMeta({ layout: false })
const toCss = (p: Record<string, string>) => Object.entries(p).map(([k, v]) => `${k}:${v}`).join(';')
useHead({
  title: 'Every feature · TriPlan',
  style: [
    { innerHTML: `.fx-pal{${toCss(APP_LIGHT)};--pg:#efece4}@media (prefers-color-scheme: dark){.fx-pal{${toCss(APP_DARK)};--pg:#0b0a09}}` },
  ],
})

const q = ref('')
const area = ref<FeatureArea | 'all'>('all')
const sport = ref<FeatureSport | 'all'>('all')
const keyOnly = ref(false)

const norm = (s: string) => s.toLowerCase()
const list = computed(() =>
  FEATURES.filter((f) => {
    if (area.value !== 'all' && f.area !== area.value) return false
    if (sport.value !== 'all' && !f.sports.includes(sport.value)) return false
    if (keyOnly.value && !f.key) return false
    if (!q.value.trim()) return true
    const t = norm(q.value)
    return [f.title, f.get, f.what, f.where, f.needs].some((x) => norm(x).includes(t))
  }),
)
const grouped = computed(() => AREAS.map((a) => ({ ...a, items: list.value.filter((f) => f.area === a.key) })).filter((g) => g.items.length))
const countIn = (a: FeatureArea) => FEATURES.filter((f) => f.area === a).length

const sel = ref<string>('sunday')
const selected = computed<Feature | undefined>(() => FEATURES.find((f) => f.id === sel.value))
const preview = computed(() => (selected.value?.demo ? selected.value : FEATURES.find((f) => f.id === 'sunday')!))
function pick(f: Feature) {
  sel.value = sel.value === f.id && !wide.value ? '' : f.id
}
const wide = ref(true)
let mq: MediaQueryList | undefined
const onMq = () => (wide.value = !!mq?.matches)
onMounted(() => {
  mq = window.matchMedia('(min-width: 1080px)')
  mq.addEventListener('change', onMq)
  onMq()
})
onBeforeUnmount(() => mq?.removeEventListener('change', onMq))
function reset() {
  q.value = ''
  area.value = 'all'
  sport.value = 'all'
  keyOnly.value = false
}
const SPORT_ABBR: Record<FeatureSport, string> = { run: 'Run', ride: 'Ride', tri: 'Tri' }
</script>

<template>
  <div class="fx-pal fx">
    <header class="fx-bar">
      <NuxtLink to="/welcome" class="fx-logo"><i />TriPlan</NuxtLink>
      <nav>
        <NuxtLink to="/login">Sign in</NuxtLink>
        <NuxtLink to="/register" class="fx-btn fx-btn--sm">Request access</NuxtLink>
      </nav>
    </header>

    <section class="fx-hero">
      <p class="fx-k">Every feature</p>
      <h1><span class="n">{{ FEATURES.length }}</span> things TriPlan does for you.<br /><em>All of them, listed.</em></h1>
      <p class="fx-lede">Search it, filter it by sport, or show only the big ones. Each line says what you get, what it needs, and where to find it in the app.</p>
      <div class="fx-areas">
        <button v-for="a in AREAS" :key="a.key" :class="{ on: area === a.key }" @click="area = area === a.key ? 'all' : a.key">
          <b>{{ countIn(a.key) }}</b>{{ a.label }}
        </button>
      </div>
    </section>

    <div class="fx-tools">
      <label class="fx-search">
        <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>
        <input v-model="q" type="search" placeholder="Search: HRV, race, watch, friends…" aria-label="Search features" />
      </label>
      <div class="fx-seg" role="group" aria-label="Sport">
        <button :class="{ on: sport === 'all' }" @click="sport = 'all'">All sports</button>
        <button v-for="(l, k) in FEATURE_SPORT_LABEL" :key="k" :class="{ on: sport === k }" @click="sport = k">{{ l }}</button>
      </div>
      <button class="fx-key" :class="{ on: keyOnly }" :aria-pressed="keyOnly" @click="keyOnly = !keyOnly"><i />Key features only</button>
      <span class="fx-count">{{ list.length }} of {{ FEATURES.length }}</span>
    </div>

    <div class="fx-body">
      <div class="fx-list">
        <p v-if="!list.length" class="fx-empty">Nothing matches. <button @click="reset">Clear the filters</button></p>
        <section v-for="g in grouped" :key="g.key" class="fx-group">
          <header class="fx-gh"><b>{{ g.label }}</b><span>{{ g.line }}</span></header>
          <article v-for="f in g.items" :key="f.id" class="fx-row" :class="{ on: sel === f.id, key: f.key }" @mouseenter="wide && f.demo && (sel = f.id)">
            <button class="fx-row-main" :aria-expanded="sel === f.id" @click="pick(f)">
              <span class="t">
                <b>{{ f.title }}</b>
                <i v-if="f.key" class="star" title="Key feature">●</i>
                <i v-if="f.demo" class="live">live</i>
              </span>
              <span class="g">{{ f.get }}</span>
              <span class="w">{{ f.what }}</span>
              <span class="meta">
                <span class="sp"><em v-for="s in f.sports" :key="s" :class="s">{{ SPORT_ABBR[s] }}</em></span>
                <span><small>Needs</small>{{ f.needs }}</span>
                <span><small>In the app</small>{{ f.where }}</span>
              </span>
            </button>
            <div v-if="!wide && sel === f.id && f.demo" class="fx-inline"><LandingFeatureDemo :demo="f.demo" compact /></div>
          </article>
        </section>
      </div>

      <aside v-if="wide" class="fx-prev">
        <div class="fx-prev-in">
          <p class="fx-k">Preview</p>
          <Transition name="fx-sw" mode="out-in">
            <div :key="preview.id">
              <h3>{{ preview.title }}</h3>
              <p class="g">{{ preview.get }}</p>
              <LandingFeatureDemo v-if="preview.demo" :demo="preview.demo" compact />
            </div>
          </Transition>
          <p class="hint">Hover a feature marked <i>live</i> to see it running.</p>
        </div>
      </aside>
    </div>

    <section class="fx-end">
      <h2>All {{ FEATURES.length }}. <em>Free in beta.</em></h2>
      <NuxtLink to="/register" class="fx-btn">Request access</NuxtLink>
      <small>Garmin or intervals.icu · running, cycling, triathlon</small>
    </section>

    <footer class="fx-foot">
      <span>TriPlan</span>
      <nav><NuxtLink to="/privacy">Privacy</NuxtLink><NuxtLink to="/terms">Terms</NuxtLink><NuxtLink to="/legal">Legal</NuxtLink></nav>
    </footer>
  </div>
</template>

<style scoped>
.fx {
  min-height: 100vh;
  background: var(--pg);
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  overflow-x: clip;
}
.fx-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 20px clamp(16px, 3vw, 40px);
}
.fx-logo {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-family: 'Anybody', sans-serif;
  font-variation-settings: 'wdth' 90;
  font-weight: 800;
  font-size: 22px;
}
.fx-logo i {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: conic-gradient(var(--ap-swim) 0 33%, var(--ap-bike) 0 66%, var(--ap-run) 0);
}
.fx-bar nav {
  display: flex;
  align-items: center;
  gap: 18px;
  font-size: 14px;
  color: var(--ap-ink2);
}
.fx-btn {
  display: inline-flex;
  padding: 13px 24px;
  border-radius: 99px;
  background: var(--ap-accent);
  color: #fff;
  font-weight: 600;
  font-size: 15px;
}
.fx-btn--sm {
  padding: 8px 16px;
  font-size: 13px;
}
.fx-k {
  margin: 0;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
h1,
h2,
h3 {
  font-family: 'Anybody', sans-serif;
  font-variation-settings: 'wdth' 85;
  font-weight: 800;
  letter-spacing: -0.03em;
  line-height: 1;
}
h1 em,
h2 em {
  font-style: normal;
  color: var(--ap-accent);
}
.fx-hero {
  max-width: 1280px;
  margin: 0 auto;
  padding: 50px clamp(16px, 3vw, 40px) 26px;
}
h1 {
  margin: 14px 0 18px;
  font-size: clamp(38px, 5.4vw, 78px);
}
h1 .n {
  display: inline-block;
  padding: 0 0.12em;
  border-radius: 0.12em;
  background: var(--ap-ink);
  color: var(--pg);
}
.fx-lede {
  max-width: 640px;
  font-size: 17px;
  line-height: 1.6;
  color: var(--ap-ink2);
}
.fx-areas {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 26px;
}
.fx-areas button {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 7px 14px 7px 7px;
  border-radius: 99px;
  border: 1px solid var(--ap-line);
  background: var(--ap-card);
  font-size: 13px;
  color: var(--ap-ink2);
  transition: all 0.2s;
}
.fx-areas b {
  display: grid;
  place-items: center;
  min-width: 24px;
  height: 24px;
  padding: 0 6px;
  border-radius: 99px;
  background: var(--ap-bg);
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
}
.fx-areas button.on {
  background: var(--ap-ink);
  border-color: var(--ap-ink);
  color: var(--pg);
}
.fx-areas button.on b {
  background: var(--ap-accent);
  color: #fff;
}

.fx-tools {
  position: sticky;
  top: 0;
  z-index: 5;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  max-width: 1280px;
  margin: 0 auto;
  padding: 12px clamp(16px, 3vw, 40px);
  background: color-mix(in srgb, var(--pg) 90%, transparent);
  backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--ap-line);
}
.fx-search {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1 1 260px;
  padding: 10px 14px;
  border-radius: 12px;
  border: 1px solid var(--ap-line);
  background: var(--ap-card);
}
.fx-search svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: var(--ap-mute);
  stroke-width: 2;
}
.fx-search input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: 0;
  background: transparent;
  font-size: 14px;
  color: var(--ap-ink);
}
.fx-seg {
  display: inline-flex;
  gap: 2px;
  padding: 3px;
  border-radius: 12px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
}
.fx-seg button {
  padding: 7px 12px;
  border-radius: 9px;
  font-size: 13px;
  color: var(--ap-mute);
}
.fx-seg button.on {
  background: var(--ap-ink);
  color: var(--pg);
}
.fx-key {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 9px 14px;
  border-radius: 12px;
  border: 1px solid var(--ap-line);
  background: var(--ap-card);
  font-size: 13px;
  color: var(--ap-ink2);
}
.fx-key i {
  width: 28px;
  height: 16px;
  border-radius: 99px;
  background: var(--ap-line);
  position: relative;
  transition: background 0.2s;
}
.fx-key i::after {
  content: '';
  position: absolute;
  top: 2px;
  left: 2px;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: #fff;
  transition: transform 0.2s;
}
.fx-key.on i {
  background: var(--ap-accent);
}
.fx-key.on i::after {
  transform: translateX(12px);
}
.fx-count {
  margin-left: auto;
  font-family: 'JetBrains Mono', monospace;
  font-size: 12px;
  color: var(--ap-mute);
}

.fx-body {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 440px;
  gap: 36px;
  max-width: 1280px;
  margin: 0 auto;
  padding: 10px clamp(16px, 3vw, 40px) 0;
}
.fx-empty {
  padding: 60px 0;
  text-align: center;
  color: var(--ap-mute);
}
.fx-empty button {
  color: var(--ap-accent);
  text-decoration: underline;
}
.fx-group {
  padding-top: 26px;
}
.fx-gh {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 12px;
  padding-bottom: 10px;
  border-bottom: 2px solid var(--ap-ink);
}
.fx-gh b {
  font-family: 'Anybody', sans-serif;
  font-weight: 800;
  font-size: 22px;
}
.fx-gh span {
  font-size: 13px;
  color: var(--ap-mute);
}
.fx-row {
  border-bottom: 1px solid var(--ap-line);
}
.fx-row-main {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr);
  gap: 4px 20px;
  width: 100%;
  padding: 14px 12px;
  border-radius: 12px;
  text-align: left;
  color: inherit;
  transition: background 0.2s;
}
.fx-row.on .fx-row-main,
.fx-row-main:hover {
  background: color-mix(in srgb, var(--ap-card) 80%, transparent);
}
.fx-row .t {
  display: flex;
  align-items: center;
  gap: 8px;
}
.fx-row .t b {
  font-size: 15px;
  font-weight: 600;
}
.fx-row .star {
  font-style: normal;
  font-size: 8px;
  color: var(--ap-accent);
}
.fx-row .live {
  padding: 1px 6px;
  border-radius: 99px;
  border: 1px solid var(--ap-pos);
  font-style: normal;
  font-family: 'JetBrains Mono', monospace;
  font-size: 9px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ap-pos);
}
.fx-row .g {
  grid-column: 1;
  font-size: 13px;
  color: var(--ap-ink2);
}
.fx-row .w {
  grid-column: 2;
  grid-row: 1 / span 2;
  font-size: 13px;
  line-height: 1.55;
  color: var(--ap-mute);
}
.fx-row .meta {
  grid-column: 1 / -1;
  display: flex;
  flex-wrap: wrap;
  gap: 6px 18px;
  margin-top: 8px;
  font-size: 12px;
  color: var(--ap-ink2);
}
.fx-row .meta small {
  margin-right: 6px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.fx-row .sp {
  display: inline-flex;
  gap: 4px;
}
.fx-row .sp em {
  padding: 1px 7px;
  border-radius: 99px;
  font-style: normal;
  font-size: 11px;
  font-weight: 600;
  color: #fff;
}
.sp .run {
  background: var(--ap-run);
}
.sp .ride {
  background: var(--ap-bike);
}
.sp .tri {
  background: var(--ap-swim);
}
.fx-inline {
  padding: 4px 0 18px;
}
.fx-prev {
  position: relative;
}
.fx-prev-in {
  position: sticky;
  top: 90px;
  padding-top: 26px;
}
.fx-prev h3 {
  margin: 10px 0 6px;
  font-size: 28px;
}
.fx-prev .g {
  margin: 0 0 16px;
  font-size: 15px;
  color: var(--ap-ink2);
}
.fx-prev .hint {
  margin-top: 14px;
  font-size: 12px;
  color: var(--ap-mute);
}
.fx-prev .hint i {
  font-style: normal;
  color: var(--ap-pos);
}
.fx-sw-enter-active,
.fx-sw-leave-active {
  transition:
    opacity 0.2s,
    transform 0.25s;
}
.fx-sw-enter-from {
  opacity: 0;
  transform: translateY(10px);
}
.fx-sw-leave-to {
  opacity: 0;
}
.fx-end {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 20px;
  padding: 140px 16px 120px;
  text-align: center;
}
.fx-end h2 {
  font-size: clamp(40px, 6vw, 84px);
}
.fx-end small {
  font-size: 13px;
  color: var(--ap-mute);
}
.fx-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  padding: 26px clamp(16px, 3vw, 40px);
  border-top: 1px solid var(--ap-line);
  font-size: 12px;
  color: var(--ap-mute);
}
.fx-foot nav {
  display: flex;
  gap: 18px;
}
@media (max-width: 1079px) {
  .fx-body {
    grid-template-columns: minmax(0, 1fr);
  }
}
@media (max-width: 640px) {
  .fx-bar nav a:not(.fx-btn) {
    display: none;
  }
  .fx-row-main {
    grid-template-columns: minmax(0, 1fr);
    padding: 12px 4px;
  }
  .fx-row .w {
    grid-column: 1;
    grid-row: auto;
  }
  .fx-seg {
    overflow-x: auto;
    max-width: 100%;
  }
  .fx-count {
    margin-left: 0;
  }
  .fx-tools {
    position: static;
  }
}
</style>

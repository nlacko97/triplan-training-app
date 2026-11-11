<script setup lang="ts">
/**
 * The app's Friends timeline: friends' sessions with only the allow-listed
 * fields (sport, title, time, distance, pace, elevation), a timeline
 * highlight where there is one, and the five reactions (Nod, Fire, Quick,
 * Grit, Flow). Tap React to open the tray; picking your reaction again takes
 * it back. A line at the foot says what friends never see.
 */
import { SPORT_ICON } from '~/utils/sport'
import { FRIEND_FEED } from '~/utils/landing-more'
import { REACTION_KINDS, REACTION_META, type ReactionKind } from '~~/shared/friends'
withDefaults(defineProps<{ count?: number; privacy?: boolean }>(), { count: 3, privacy: true })
const mine = ref<Record<string, ReactionKind | null>>({})
const open = ref<string | null>(null)
const burst = ref<string | null>(null)
function pick(id: string, k: ReactionKind) {
  mine.value[id] = mine.value[id] === k ? null : k
  open.value = null
  if (mine.value[id]) {
    burst.value = id
    setTimeout(() => (burst.value = null), 700)
  }
}
function counts(p: (typeof FRIEND_FEED)[number]) {
  const c = { ...p.reactions } as Record<string, number>
  const m = mine.value[p.id]
  if (m) c[m] = (c[m] ?? 0) + 1
  return REACTION_KINDS.filter((k) => (c[k] ?? 0) > 0).map((k) => ({ k, n: c[k]! }))
}
</script>

<template>
  <div class="ap-fr">
    <div class="ap-fr-head"><b>Friends</b><span>This week</span></div>
    <article v-for="p in FRIEND_FEED.slice(0, count)" :key="p.id" class="ap-fr-post" :style="{ '--sc': `var(--ap-${p.sport})` }">
      <div class="who">
        <i :style="{ background: `hsl(${p.hue} 55% 55%)` }">{{ p.initials }}</i>
        <div>
          <b>{{ p.who }}</b>
          <small>{{ p.when }}</small>
        </div>
        <svg class="sp" viewBox="0 0 24 24"><path :d="SPORT_ICON[p.sport]" /></svg>
      </div>
      <h5>{{ p.title }}</h5>
      <p v-if="p.highlight" class="hl">{{ p.highlight }}</p>
      <dl>
        <div v-for="s in p.stats" :key="s[0]"><dt>{{ s[0] }}</dt><dd>{{ s[1] }}</dd></div>
      </dl>
      <div class="foot">
        <span v-for="c in counts(p)" :key="c.k" class="rx" :class="{ me: mine[p.id] === c.k }" :title="REACTION_META[c.k].label">
          <FriendsReactionGlyph :kind="c.k" :size="14" :animate="burst === p.id && mine[p.id] === c.k" />{{ c.n }}
        </span>
        <div class="react">
          <button :class="{ on: !!mine[p.id] }" :aria-expanded="open === p.id" @click="open = open === p.id ? null : p.id">
            <FriendsReactionGlyph :kind="mine[p.id] ?? 'nod'" :size="14" />
            {{ mine[p.id] ? REACTION_META[mine[p.id]!].label : 'React' }}
          </button>
          <Transition name="ap-tray">
            <div v-if="open === p.id" class="tray" role="menu">
              <button v-for="k in REACTION_KINDS" :key="k" role="menuitem" :title="REACTION_META[k].hint" :class="{ me: mine[p.id] === k }" @click="pick(p.id, k)">
                <FriendsReactionGlyph :kind="k" :size="20" /><small>{{ REACTION_META[k].label }}</small>
              </button>
            </div>
          </Transition>
        </div>
      </div>
    </article>
    <p v-if="privacy" class="ap-fr-priv">
      <svg viewBox="0 0 24 24"><path d="M6 10V8a6 6 0 0 1 12 0v2M5 10h14v11H5z" /></svg>
      Friends never see your heart rate, HRV, sleep, notes or map.
    </p>
  </div>
</template>

<style scoped>
.ap-fr {
  padding: 18px;
  border-radius: 22px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
  color: var(--ap-ink);
  font-family: 'Sora', system-ui, sans-serif;
  text-align: left;
}
.ap-fr-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: 12px;
}
.ap-fr-head b {
  font-family: 'Anybody', sans-serif;
  font-variation-settings: 'wdth' 90;
  font-weight: 800;
  font-size: 20px;
  letter-spacing: -0.02em;
}
.ap-fr-head span,
small,
dt,
.n {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ap-mute);
}
.ap-fr-post {
  padding: 14px 0;
  border-top: 1px solid var(--ap-line);
}
.who {
  display: flex;
  align-items: center;
  gap: 10px;
}
.who > i {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  font-style: normal;
  font-size: 11px;
  font-weight: 700;
  color: #fff;
}
.who b {
  display: block;
  font-size: 14px;
}
.who .sp {
  width: 18px;
  height: 18px;
  margin-left: auto;
  fill: none;
  stroke: var(--sc);
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}
h5 {
  margin: 10px 0 8px;
  padding-left: 10px;
  border-left: 3px solid var(--sc);
  font-size: 15px;
  font-weight: 600;
}
dl {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin: 0;
}
dd {
  margin: 2px 0 0;
  font-family: 'Anybody', sans-serif;
  font-weight: 800;
  font-size: 15px;
}
.hl {
  display: inline-block;
  margin: -2px 0 8px;
  padding: 2px 8px;
  border-radius: 99px;
  background: color-mix(in srgb, var(--sc) 16%, transparent);
  color: var(--sc);
  font-size: 11px;
  font-weight: 600;
}
.foot {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 12px;
}
.rx {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px;
  border-radius: 99px;
  background: color-mix(in srgb, var(--ap-line) 60%, transparent);
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  color: var(--ap-ink2);
}
.rx.me {
  background: color-mix(in srgb, var(--ap-accent) 20%, transparent);
  color: var(--ap-accent);
}
.react {
  position: relative;
  margin-left: auto;
}
.react > button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 99px;
  border: 1px solid var(--ap-line);
  font-size: 12px;
  color: var(--ap-ink2);
  transition:
    background 0.25s,
    color 0.25s,
    border-color 0.25s;
}
.react > button.on {
  background: var(--ap-accent);
  border-color: var(--ap-accent);
  color: #fff;
}
.tray {
  position: absolute;
  right: 0;
  bottom: calc(100% + 6px);
  z-index: 3;
  display: flex;
  gap: 2px;
  padding: 5px;
  border-radius: 16px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
  box-shadow: 0 14px 40px -10px rgba(0, 0, 0, 0.5);
}
.tray button {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  width: 46px;
  padding: 6px 0 4px;
  border-radius: 12px;
  color: var(--ap-ink);
  transition:
    background 0.2s,
    transform 0.2s;
}
.tray button:hover {
  background: color-mix(in srgb, var(--ap-line) 70%, transparent);
  transform: translateY(-2px);
}
.tray button.me {
  color: var(--ap-accent);
}
.tray small {
  font-size: 9px;
  letter-spacing: 0.02em;
  text-transform: none;
}
.ap-tray-enter-active,
.ap-tray-leave-active {
  transition:
    opacity 0.2s,
    transform 0.25s cubic-bezier(0.3, 1.4, 0.5, 1);
}
.ap-tray-enter-from,
.ap-tray-leave-to {
  opacity: 0;
  transform: translateY(6px) scale(0.92);
}
.ap-fr-priv {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 6px 0 0;
  padding-top: 12px;
  border-top: 1px dashed var(--ap-line);
  font-size: 12px;
  color: var(--ap-mute);
}
.ap-fr-priv svg {
  flex: none;
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
}
</style>

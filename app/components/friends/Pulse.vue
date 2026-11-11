<script setup lang="ts">
import { formatDuration } from '~/composables/useFormat'
import { SPORT_ORDER, sportColor, sportLabel } from '~/utils/sport'
import { firstName, shortHours } from './format'
import type { ApiPulse, PulsePerson } from '~~/shared/friends'

/**
 * Squad pulse: the week so far for you and everyone who shares with you.
 * One combined number, the week as a heartbeat trace, the sport mix, then
 * a tile per athlete (sport ring + hours). It only shows; filtering lives in
 * the timeline's filter bar. Only the trace's "now" dot moves.
 */
const props = defineProps<{ pulse: ApiPulse }>()

function orderedSports(by: Record<string, number>): Array<{ sport: string; sec: number }> {
  const known = SPORT_ORDER as readonly string[]
  return Object.entries(by)
    .filter(([, s]) => s > 0)
    .map(([sport, sec]) => ({ sport, sec }))
    .sort((a, b) => (known.indexOf(a.sport) + 99 * +!known.includes(a.sport)) - (known.indexOf(b.sport) + 99 * +!known.includes(b.sport)))
}

const mix = computed(() => orderedSports(props.pulse.total.bySport))
const totalSec = computed(() => props.pulse.total.movingSec)

/** Ring segments (SVG stroke-dasharray) for one person's sport mix. */
const R = 29
const C = 2 * Math.PI * R
function ring(p: PulsePerson) {
  const parts = orderedSports(p.bySport)
  const sum = parts.reduce((s, x) => s + x.sec, 0)
  if (!sum) return []
  const gap = parts.length > 1 ? 3 : 0
  let offset = 0
  return parts.map((x) => {
    const len = Math.max(0, (x.sec / sum) * C - gap)
    const seg = { sport: x.sport, dash: `${len} ${C - len}`, offset: -offset }
    offset += (x.sec / sum) * C
    return seg
  })
}

function tileLabel(p: PulsePerson): string {
  const who = p.mine ? 'You' : firstName(props.pulse.info[p.id]?.name ?? '')
  if (!p.sessions) return `${who}: nothing yet this week`
  return `${who}: ${formatDuration(p.movingSec)}, ${p.sessions} session${p.sessions === 1 ? '' : 's'} this week`
}
</script>

<template>
  <section class="card relative overflow-hidden p-4 md:p-6" aria-labelledby="pulse-title">
    <p id="pulse-title" class="text-[11px] font-mono uppercase tracking-mono text-mute">This week</p>
    <div class="mt-1 flex flex-wrap items-baseline gap-x-4 gap-y-1">
      <span class="font-display font-extrabold tracking-[-0.03em] leading-none text-[44px] md:text-[56px]">{{ shortHours(totalSec) }}</span>
      <span class="text-[13px] text-mute tabular-nums">
        {{ pulse.total.sessions }} session{{ pulse.total.sessions === 1 ? '' : 's' }} · {{ Math.round(pulse.total.distanceM / 1000) }} km
      </span>
    </div>

    <div class="mt-4">
      <FriendsHeartbeat :pulse="pulse" />
      <ul v-if="totalSec" class="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-mute" :aria-label="mix.map((m) => `${sportLabel(m.sport)} ${formatDuration(m.sec)}`).join(', ')">
        <li v-for="m in mix" :key="m.sport" class="inline-flex items-center gap-1.5">
          <span class="h-2 w-2 rounded-full" :style="{ background: sportColor(m.sport) }" aria-hidden="true" />
          {{ sportLabel(m.sport) }} <span class="text-ink tabular-nums">{{ shortHours(m.sec) }}</span>
        </li>
      </ul>
    </div>

    <!-- Athletes -->
    <div class="-mx-4 md:-mx-6 mt-4 overflow-x-auto px-4 md:px-6 snap-x">
      <ul class="flex gap-1 w-max">
        <li v-for="p in pulse.people" :key="p.id" class="snap-start">
          <div class="flex w-[100px] flex-col items-center px-1 pt-2 pb-1" :aria-label="tileLabel(p)" role="group">
            <span class="relative block h-[64px] w-[64px]">
              <svg viewBox="0 0 68 68" class="absolute inset-0 -rotate-90" aria-hidden="true">
                <circle cx="34" cy="34" :r="R" fill="none" stroke="var(--line)" stroke-width="4" />
                <circle
                  v-for="seg in ring(p)"
                  :key="seg.sport"
                  class="ring-seg"
                  cx="34"
                  cy="34"
                  :r="R"
                  fill="none"
                  :stroke="sportColor(seg.sport)"
                  stroke-width="4"
                  stroke-linecap="round"
                  :stroke-dasharray="seg.dash"
                  :stroke-dashoffset="seg.offset"
                />
              </svg>
              <span class="absolute inset-[10px] flex items-center justify-center">
                <UiUserAvatar :size="44" :name="pulse.info[p.id]?.name" :image="pulse.info[p.id]?.image ?? null" :class="{ 'opacity-60 grayscale': !p.sessions }" />
              </span>
            </span>
            <span class="mt-1.5 max-w-full truncate text-[13px] font-semibold">{{ p.mine ? 'You' : firstName(pulse.info[p.id]?.name ?? '') }}</span>
            <span class="text-[12px] tabular-nums" :class="p.sessions ? 'text-mute' : 'text-mute-2'">
              {{ p.sessions ? shortHours(p.movingSec) : 'Rest so far' }}
            </span>
          </div>
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
.ring-seg {
  animation: draw 1s cubic-bezier(0.2, 1, 0.3, 1) both;
}
@keyframes draw {
  from { stroke-dasharray: 0 999; }
}
@media (prefers-reduced-motion: reduce) {
  .ring-seg { animation: none; }
}
</style>

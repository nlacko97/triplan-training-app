<script setup lang="ts">
import type { PreviewSessionSnapshot } from '~~/shared/schemas/coach'

/**
 * Compact before/after diff for a session. Only fields that change are
 * highlighted. Used inside ActionCard.
 *
 * - `current=null, proposed!=null`  → add (renders ADDED row only)
 * - `current!=null, proposed=null`  → delete (renders DELETED row only)
 * - both present                    → diff side-by-side
 */
const props = defineProps<{
  current: PreviewSessionSnapshot | null
  proposed: PreviewSessionSnapshot | null
}>()

type DayMap = Record<number, string>
const DAY_LABELS: DayMap = { 1: 'Mon', 2: 'Tue', 3: 'Wed', 4: 'Thu', 5: 'Fri', 6: 'Sat', 7: 'Sun' }
const SPORT_TONE: Record<string, string> = {
  swim: 'text-sport-swim',
  bike: 'text-sport-bike',
  run: 'text-sport-run',
  brick: 'text-sport-run',
  strength: 'text-sport-strength',
  rest: 'text-mute-2',
  test: 'text-mute',
}

function fmtDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`)
  const day = DAY_LABELS[((d.getUTCDay() + 6) % 7) + 1] ?? '—'
  return `${day} ${d.toLocaleDateString('en-US', { day: '2-digit', month: 'short', timeZone: 'UTC' })}`
}
function fmtDuration(min: number | null): string {
  if (min == null) return '—'
  if (min < 60) return `${min}m`
  const h = Math.floor(min / 60)
  const m = min - h * 60
  return m ? `${h}h ${m}m` : `${h}h`
}

const diffFields = computed(() => {
  if (!props.current || !props.proposed) return null
  const c = props.current
  const p = props.proposed
  return {
    title: c.title !== p.title,
    type: c.type !== p.type,
    duration: c.durationMin !== p.durationMin,
    date: c.scheduledDate !== p.scheduledDate,
    description: (c.description ?? '') !== (p.description ?? ''),
    // The workout itself (sets/intervals/intensity) lives in `target`. Without
    // this, a structure-only edit shows no visible change in the diff.
    target: JSON.stringify(c.target ?? {}) !== JSON.stringify(p.target ?? {}),
  }
})
</script>

<template>
  <!-- ADD only -->
  <div v-if="!current && proposed" class="rounded-card-tight bg-bg border border-positive/30 p-3.5">
    <div class="flex items-center gap-2 mb-2">
      <span class="text-[11px] font-mono uppercase tracking-mono text-positive">+ Added</span>
      <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2">{{
        fmtDate(proposed.scheduledDate)
      }}</span>
    </div>
    <div class="font-display font-bold text-[15px] leading-tight">{{ proposed.title }}</div>
    <div class="flex items-center gap-3 mt-1.5 text-[11px] font-mono">
      <span :class="SPORT_TONE[proposed.type] ?? 'text-ink-2'" class="uppercase tracking-mono">{{
        proposed.type
      }}</span>
      <span class="text-mute">·</span>
      <span class="text-mute">{{ fmtDuration(proposed.durationMin) }}</span>
    </div>
    <p
      v-if="proposed.description"
      class="text-[11.5px] text-mute leading-relaxed mt-2 line-clamp-3"
    >
      {{ proposed.description }}
    </p>
  </div>

  <!-- DELETE only -->
  <div
    v-else-if="current && !proposed"
    class="rounded-card-tight bg-bg border border-accent/30 p-3.5"
  >
    <div class="flex items-center gap-2 mb-2">
      <span class="text-[11px] font-mono uppercase tracking-mono text-accent">− Removed</span>
      <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2">{{
        fmtDate(current.scheduledDate)
      }}</span>
    </div>
    <div class="font-display font-bold text-[15px] leading-tight line-through decoration-accent">
      {{ current.title }}
    </div>
    <div class="flex items-center gap-3 mt-1.5 text-[11px] font-mono text-mute">
      <span :class="SPORT_TONE[current.type] ?? 'text-mute'" class="uppercase tracking-mono">{{
        current.type
      }}</span>
      <span>·</span>
      <span>{{ fmtDuration(current.durationMin) }}</span>
    </div>
  </div>

  <!-- DIFF -->
  <div v-else-if="current && proposed" class="grid grid-cols-2 gap-3">
    <div class="rounded-card-tight bg-bg border border-line p-3.5">
      <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-2">Current</div>
      <div
        class="font-display font-bold text-[14px] leading-tight"
        :class="diffFields?.title ? 'text-mute line-through decoration-mute/60' : ''"
      >
        {{ current.title }}
      </div>
      <div class="flex items-center gap-2 mt-1.5 text-[11px] font-mono">
        <span
          :class="[SPORT_TONE[current.type] ?? 'text-ink-2', diffFields?.type ? 'opacity-60' : '']"
          class="uppercase tracking-mono"
          >{{ current.type }}</span
        >
        <span class="text-mute">·</span>
        <span
          :class="diffFields?.duration ? 'text-mute line-through decoration-mute/60' : 'text-mute'"
          >{{ fmtDuration(current.durationMin) }}</span
        >
      </div>
      <div
        class="text-[11px] font-mono text-mute-2 mt-1.5"
        :class="diffFields?.date ? 'line-through decoration-mute/60' : ''"
      >
        {{ fmtDate(current.scheduledDate) }}
      </div>
    </div>

    <div class="rounded-card-tight bg-card border border-accent/40 p-3.5 relative">
      <div class="absolute top-0 left-0 w-full h-[2px] bg-accent rounded-t-card-tight" />
      <div class="text-[11px] font-mono uppercase tracking-mono text-accent mb-2">Proposed</div>
      <div
        class="font-display font-bold text-[14px] leading-tight"
        :class="
          diffFields?.title ? 'underline decoration-accent decoration-2 underline-offset-2' : ''
        "
      >
        {{ proposed.title }}
      </div>
      <div class="flex items-center gap-2 mt-1.5 text-[11px] font-mono">
        <span
          :class="[
            SPORT_TONE[proposed.type] ?? 'text-ink-2',
            diffFields?.type ? 'underline decoration-accent decoration-2 underline-offset-2' : '',
          ]"
          class="uppercase tracking-mono"
          >{{ proposed.type }}</span
        >
        <span class="text-mute">·</span>
        <span
          :class="
            diffFields?.duration
              ? 'underline decoration-accent decoration-2 underline-offset-2 text-ink'
              : 'text-mute'
          "
          >{{ fmtDuration(proposed.durationMin) }}</span
        >
      </div>
      <div
        class="text-[11px] font-mono text-mute-2 mt-1.5"
        :class="
          diffFields?.date
            ? 'underline decoration-accent decoration-2 underline-offset-2 text-ink'
            : ''
        "
      >
        {{ fmtDate(proposed.scheduledDate) }}
      </div>
      <div v-if="diffFields?.target || diffFields?.description" class="mt-2 flex flex-wrap gap-1.5">
        <span
          v-if="diffFields?.target"
          class="text-[11px] font-mono uppercase tracking-mono text-accent border border-accent/40 rounded-full px-1.5 py-0.5"
          >Workout updated</span
        >
        <span
          v-if="diffFields?.description"
          class="text-[11px] font-mono uppercase tracking-mono text-mute border border-line rounded-full px-1.5 py-0.5"
          >Notes updated</span
        >
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * Consistency & streaks — derived from the daily activity cells we already
 * load. A current/longest streak read plus a per-week "days trained" strip is
 * more motivating (and denser) than a flat heatmap.
 */
import type { SportType } from '~~/shared/types/activity'
type HeatCell = { date: string; sport: SportType | null; load: number; count: number }
const props = defineProps<{ cells: HeatCell[] }>()

function isoToDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y!, (m ?? 1) - 1, d ?? 1)
}
function dateToIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const active = computed(() => {
  const s = new Set<string>()
  for (const c of props.cells) if (c.count > 0) s.add(c.date)
  return s
})

const currentStreak = computed(() => {
  let streak = 0
  const cur = new Date()
  // Allow today to be a rest day without breaking the streak.
  if (!active.value.has(dateToIso(cur))) cur.setDate(cur.getDate() - 1)
  while (active.value.has(dateToIso(cur))) {
    streak++
    cur.setDate(cur.getDate() - 1)
  }
  return streak
})

const longestStreak = computed(() => {
  const days = [...active.value].sort()
  let best = 0
  let run = 0
  let prev: Date | null = null
  for (const iso of days) {
    const d = isoToDate(iso)
    if (prev && (d.getTime() - prev.getTime()) / 86_400_000 === 1) run++
    else run = 1
    if (run > best) best = run
    prev = d
  }
  return best
})

/** Group active days into ISO weeks (Mon-anchored), most recent 12 weeks. */
const weeks = computed(() => {
  if (props.cells.length === 0) return []
  const today = new Date()
  const day = (today.getDay() + 6) % 7 // 0 = Monday
  const thisMonday = new Date(today)
  thisMonday.setDate(today.getDate() - day)
  const out: { start: string; trained: number; days: boolean[] }[] = []
  for (let w = 11; w >= 0; w--) {
    const monday = new Date(thisMonday)
    monday.setDate(thisMonday.getDate() - w * 7)
    const days: boolean[] = []
    let trained = 0
    for (let i = 0; i < 7; i++) {
      const d = new Date(monday)
      d.setDate(monday.getDate() + i)
      const on = active.value.has(dateToIso(d)) && d <= today
      days.push(on)
      if (on) trained++
    }
    out.push({ start: dateToIso(monday), trained, days })
  }
  return out
})

const avgPerWeek = computed(() => {
  const completed = weeks.value.filter((w) => isoToDate(w.start).getTime() + 6 * 86_400_000 < Date.now())
  if (completed.length === 0) return 0
  return Math.round((completed.reduce((s, w) => s + w.trained, 0) / completed.length) * 10) / 10
})
const activeDays = computed(() => active.value.size)
</script>

<template>
  <UiCard padding="p-5 md:p-6">
    <UiMonoLabel class="mb-5">Consistency</UiMonoLabel>

    <div class="grid grid-cols-3 gap-3 mb-6">
      <div>
        <div class="flex items-baseline gap-1">
          <span class="font-display font-extrabold text-[34px] leading-none tnum text-accent">{{ currentStreak }}</span>
          <span class="text-[11px] font-mono text-mute-2">d</span>
        </div>
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute mt-1.5">Current streak</div>
      </div>
      <div>
        <div class="flex items-baseline gap-1">
          <span class="font-display font-extrabold text-[34px] leading-none tnum">{{ longestStreak }}</span>
          <span class="text-[11px] font-mono text-mute-2">d</span>
        </div>
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute mt-1.5">Longest</div>
      </div>
      <div>
        <div class="flex items-baseline gap-1">
          <span class="font-display font-extrabold text-[34px] leading-none tnum">{{ avgPerWeek }}</span>
          <span class="text-[11px] font-mono text-mute-2">/ wk</span>
        </div>
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute mt-1.5">{{ activeDays }} active days</div>
      </div>
    </div>

    <!-- 12-week dots grid -->
    <div class="flex items-end gap-[3px] overflow-hidden">
      <div v-for="wk in weeks" :key="wk.start" class="flex flex-col gap-[3px]">
        <span
          v-for="(on, di) in wk.days"
          :key="di"
          class="w-[9px] h-[9px] rounded-[2px]"
          :class="on ? 'bg-ink' : 'bg-line'"
        />
      </div>
    </div>
    <div class="flex justify-between mt-2 text-[11px] font-mono uppercase tracking-mono text-mute-2">
      <span>12 weeks ago</span>
      <span>This week</span>
    </div>
  </UiCard>
</template>

<script setup lang="ts">
/**
 * Side panel (bottom sheet on mobile) for the selected day / week: planned vs
 * actual sessions, with links through to the activity detail page.
 */
import type { SeasonResponse } from '~~/server/services/season/types'
import { fmtDate, fmtMinutes, type SeasonSelection } from './scale'

const props = defineProps<{ data: SeasonResponse; selection: SeasonSelection }>()
const emit = defineEmits<{ close: [] }>()

const single = computed(() => props.selection.start === props.selection.end)
const inRange = (d: string) => d >= props.selection.start && d <= props.selection.end

const title = computed(() =>
  single.value
    ? fmtDate(props.selection.start, { weekday: 'long', day: 'numeric', month: 'short' })
    : `${fmtDate(props.selection.start, { day: 'numeric', month: 'short' })} – ${fmtDate(props.selection.end, { day: 'numeric', month: 'short' })}`,
)

const planned = computed(() => props.data.planned.filter((p) => inRange(p.date)))
const activities = computed(() => props.data.activities.filter((a) => inRange(a.date)))
const markers = computed(() => props.data.markers.filter((m) => inRange(m.date)))
const races = computed(() => props.data.races.filter((r) => inRange(r.date)))
const days = computed(() => props.data.days.filter((d) => inRange(d.date)))

const totals = computed(() => ({
  plannedMin: days.value.reduce((a, d) => a + d.plannedMin, 0),
  actualMin: days.value.reduce((a, d) => a + d.actualMin, 0),
  load: days.value.reduce((a, d) => a + d.load, 0),
  plannedLoad: days.value.reduce((a, d) => a + d.plannedLoad, 0),
}))
const last = computed(() => days.value[days.value.length - 1] ?? null)
const dateLabel = (iso: string) => fmtDate(iso, { weekday: 'short', day: 'numeric' })

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') emit('close')
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <aside
    class="fixed inset-x-0 bottom-0 z-40 max-h-[70vh] overflow-y-auto rounded-t-card border border-line bg-card shadow-soft p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] lg:static lg:z-auto lg:max-h-none lg:rounded-card lg:pb-4"
    aria-label="Selected days"
  >
    <div class="flex items-start justify-between gap-3">
      <div>
        <UiMonoLabel class="mb-1">{{ single ? 'Day' : 'Week' }}</UiMonoLabel>
        <h2 class="font-display font-extrabold text-[20px] leading-tight">{{ title }}</h2>
      </div>
      <button type="button" class="text-mute hover:text-ink text-[18px] leading-none px-1" aria-label="Close" @click="emit('close')">×</button>
    </div>

    <div class="mt-3 grid grid-cols-2 gap-2 text-[11px] font-mono">
      <div class="rounded-card-tight border border-line px-3 py-2">
        <div class="text-mute uppercase tracking-mono text-[11px]">Planned</div>
        <div class="text-ink tnum">{{ fmtMinutes(totals.plannedMin) }}</div>
      </div>
      <div class="rounded-card-tight border border-line px-3 py-2">
        <div class="text-mute uppercase tracking-mono text-[11px]">Actual</div>
        <div class="text-ink tnum">{{ fmtMinutes(totals.actualMin) }} · {{ Math.round(totals.load) }} TSS</div>
      </div>
    </div>
    <div v-if="last && last.ctl !== null" class="mt-2 text-[11px] font-mono text-mute tnum">
      {{ last.projected ? 'Projected ' : '' }}CTL {{ Math.round(last.ctl) }}
      <template v-if="last.atl !== null"> · ATL {{ Math.round(last.atl) }}</template>
      <template v-if="last.tsb !== null"> · TSB {{ Math.round(last.tsb) }}</template>
    </div>

    <div v-for="r in races" :key="r.id" class="mt-3 rounded-card-tight bg-accent-soft text-accent px-3 py-2 text-[12px] font-mono">
      {{ r.priority ? `${r.priority}-race` : 'Race' }} · {{ r.name }} · {{ r.distance }}
    </div>
    <div v-for="(m, k) in markers" :key="`m${k}`" class="mt-2 text-[12px] text-ink-2">
      {{ m.kind === 'test' ? '◆' : '○' }} {{ m.label }}
      <span class="text-mute-2 font-mono text-[11px]">{{ m.source }}</span>
    </div>

    <section class="mt-4">
      <UiMonoLabel class="mb-1.5">Planned</UiMonoLabel>
      <p v-if="!planned.length" class="text-[12px] text-mute">Nothing planned.</p>
      <ul v-else class="space-y-1.5">
        <li v-for="p in planned" :key="p.key" class="flex items-center gap-2.5 text-[12.5px]">
          <span class="w-1 self-stretch rounded-full" :style="{ background: sportColor(p.type) }" />
          <div class="min-w-0 flex-1">
            <div class="truncate text-ink">{{ p.title }}</div>
            <div class="text-[11px] font-mono text-mute">
              <template v-if="!single">{{ dateLabel(p.date) }} · </template>{{ sportLabel(p.type) }} · {{ fmtMinutes(p.durationMin) }}
            </div>
          </div>
          <NuxtLink
            v-if="p.externalId"
            :to="`/activities/${p.externalId}`"
            class="text-[11px] font-mono uppercase tracking-mono"
            :class="p.status === 'skipped' ? 'text-warn' : 'text-positive'"
          >
            done →
          </NuxtLink>
          <span v-else-if="p.status === 'skipped'" class="text-[11px] font-mono uppercase tracking-mono text-warn">skipped</span>
        </li>
      </ul>
    </section>

    <section class="mt-4">
      <UiMonoLabel class="mb-1.5">Actual</UiMonoLabel>
      <p v-if="!activities.length" class="text-[12px] text-mute">No activities.</p>
      <ul v-else class="space-y-1.5">
        <li v-for="a in activities" :key="a.externalId">
          <NuxtLink :to="`/activities/${a.externalId}`" class="flex items-center gap-2.5 text-[12.5px] hover:bg-line/40 rounded-card-tight -mx-1 px-1 py-0.5">
            <span class="w-1 self-stretch rounded-full" :style="{ background: sportColor(a.sport) }" />
            <div class="min-w-0 flex-1">
              <div class="truncate text-ink">{{ a.title }}</div>
              <div class="text-[11px] font-mono text-mute tnum">
                <template v-if="!single">{{ dateLabel(a.date) }} · </template>{{ fmtMinutes(a.durationMin) }}
                <template v-if="a.distanceKm"> · {{ a.distanceKm.toFixed(1) }} km</template>
                <template v-if="a.load"> · {{ Math.round(a.load) }} TSS</template>
              </div>
            </div>
          </NuxtLink>
        </li>
      </ul>
    </section>
  </aside>
</template>

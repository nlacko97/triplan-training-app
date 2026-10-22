<script setup lang="ts">
import type { ApiWeeklyCheckinEntry } from '~~/shared/schemas/plan'

const props = defineProps<{
  weekNumber: number
  checkin: ApiWeeklyCheckinEntry | null
}>()

const emit = defineEmits<{ open: [] }>()

const scoreBar = (v: number | null) => {
  if (v === null) return 0
  return Math.max(0, Math.min(100, (v / 10) * 100))
}

const submittedAt = computed(() => {
  if (!props.checkin) return ''
  return new Date(props.checkin.checkinAt).toLocaleDateString('en-US', {
    day: 'numeric',
    month: 'short',
  })
})
</script>

<template>
  <div class="bg-card border border-line rounded-card-tight p-5">
    <div class="flex items-center justify-between gap-2 mb-3">
      <UiMonoLabel>Weekly check-in</UiMonoLabel>
      <button
        type="button"
        class="text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink transition"
        @click="emit('open')"
      >
        {{ checkin ? 'Edit' : 'Add →' }}
      </button>
    </div>

    <div v-if="!checkin" class="rounded-card-tight border border-dashed border-line p-4">
      <p class="text-[12.5px] text-mute leading-relaxed">
        How did this week feel? A 30-second rating helps the AI coach calibrate next week.
      </p>
    </div>

    <div v-else class="space-y-3">
      <div>
        <div class="flex items-center justify-between text-[11px] font-mono mb-1">
          <span class="text-mute">Sleep</span>
          <span class="font-semibold">{{ checkin.sleep ?? '—' }}/10</span>
        </div>
        <div class="h-1 rounded-full bg-line overflow-hidden">
          <div class="h-full bg-positive" :style="{ width: `${scoreBar(checkin.sleep)}%` }" />
        </div>
      </div>
      <div>
        <div class="flex items-center justify-between text-[11px] font-mono mb-1">
          <span class="text-mute">Soreness</span>
          <span class="font-semibold">{{ checkin.soreness ?? '—' }}/10</span>
        </div>
        <div class="h-1 rounded-full bg-line overflow-hidden">
          <div class="h-full bg-warn" :style="{ width: `${scoreBar(checkin.soreness)}%` }" />
        </div>
      </div>
      <div>
        <div class="flex items-center justify-between text-[11px] font-mono mb-1">
          <span class="text-mute">Motivation</span>
          <span class="font-semibold">{{ checkin.motivation ?? '—' }}/10</span>
        </div>
        <div class="h-1 rounded-full bg-line overflow-hidden">
          <div class="h-full bg-accent" :style="{ width: `${scoreBar(checkin.motivation)}%` }" />
        </div>
      </div>
      <p v-if="checkin.comments" class="text-[12px] text-ink-2 italic border-l-2 border-line pl-2.5 leading-relaxed">
        "{{ checkin.comments }}"
      </p>
      <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2">
        Logged {{ submittedAt }}
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * Branded intro before any thread exists. Six prompt cards = curated entry
 * points the coach is *known good* at answering. Two-column grid on >=sm.
 */
const emit = defineEmits<{ start: [prompt: string] }>()

const PROMPTS: Array<{ label: string; sub: string }> = [
  { label: 'How did my last session go?', sub: 'Splits, HR, sets, and how it compares with similar sessions.' },
  { label: 'Plan my next week', sub: 'Around your constraints and notebook; you confirm before it is saved.' },
  { label: "I'm tired — should I back off?", sub: 'Checks HRV, sleep, load and what you told it.' },
  { label: 'Am I getting fitter?', sub: 'Pace and power at the same effort, over months.' },
  { label: 'Are my zones still right?', sub: 'Thresholds against recent tests and hard sessions.' },
  { label: 'What should I focus on this block?', sub: 'Weak links against your A-race.' },
]
</script>

<template>
  <div class="space-y-6">
    <div class="text-center pt-2">
      <h2 class="font-display font-extrabold text-[30px] md:text-[40px] leading-[0.95] tracking-tight">
        Talk to your coach.
      </h2>
      <p class="text-[13px] md:text-[14px] text-mute mt-2 max-w-[440px] mx-auto leading-relaxed">
        It reads your sessions, recovery, plan and notebook before it answers.
        Changes come back as cards you confirm. Nothing is saved without you.
      </p>
    </div>

    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
      <button
        v-for="p in PROMPTS"
        :key="p.label"
        type="button"
        class="text-left bg-card border border-line hover:border-accent rounded-card-tight p-4 transition group"
        @click="emit('start', p.label)"
      >
        <div class="flex items-start justify-between mb-1">
          <div class="font-display font-bold text-[14px] leading-snug text-ink">
            {{ p.label }}
          </div>
          <span class="text-mute group-hover:text-accent transition shrink-0 ml-2 font-mono text-[14px]">
            →
          </span>
        </div>
        <p class="text-[11.5px] text-mute leading-relaxed">{{ p.sub }}</p>
      </button>
    </div>
  </div>
</template>

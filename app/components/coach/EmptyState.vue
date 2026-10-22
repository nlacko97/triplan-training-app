<script setup lang="ts">
/**
 * Branded intro before any thread exists. Six prompt cards = curated entry
 * points the coach is *known good* at answering. Two-column grid on >=sm.
 */
const emit = defineEmits<{ start: [prompt: string] }>()

const PROMPTS: Array<{ tone: 'plan' | 'recovery' | 'planning' | 'race' | 'why' | 'fix'; label: string; sub: string }> = [
  { tone: 'plan', label: 'How is my training trending?', sub: 'Reads your last 14 days vs. plan target.' },
  { tone: 'recovery', label: "I'm sore — should I deload?", sub: 'Cross-checks RPE + sleep + weekly load.' },
  { tone: 'planning', label: 'Move my long run to Sunday', sub: 'Within the same week — preview before apply.' },
  { tone: 'race', label: 'What is my biggest risk this block?', sub: 'Looks at gaps in swim / bike / run balance.' },
  { tone: 'fix', label: 'Lighten this week 20%', sub: 'Shaves volume keeping key sessions intact.' },
  { tone: 'why', label: 'Explain Tuesday\'s session in plain English', sub: 'Translates Z3, sweet spot, threshold, etc.' },
]
</script>

<template>
  <div class="space-y-6">
    <div class="text-center pt-2">
      <h2 class="font-display font-extrabold text-[30px] md:text-[40px] leading-[0.95] tracking-tight">
        Talk to your coach.
      </h2>
      <p class="text-[13px] md:text-[14px] text-mute mt-2 max-w-[440px] mx-auto leading-relaxed">
        AI tactician with full read access to your plan, your fitness, and your
        recent training. Suggests changes, never surprises.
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

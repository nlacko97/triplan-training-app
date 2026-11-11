<script setup lang="ts">
/**
 * "Evidence B · Good": how strong the science behind an article is. Metric
 * explainers use the explainer scale instead ("Measure B · Validated model":
 * how solid the number is). Links to the rubric on /learn; `plain` renders a
 * span (for use inside another link).
 */
import { GRADE_SCALES, GRADE_SCALE_NOUN, type EvidenceGrade, type GradeScale } from '~~/shared/learn/schema'

const props = withDefaults(defineProps<{ grade: EvidenceGrade; scale?: GradeScale; compact?: boolean; plain?: boolean }>(), {
  scale: 'evidence',
  compact: false,
  plain: false,
})
const g = computed(() => GRADE_SCALES[props.scale][props.grade])
const noun = computed(() => GRADE_SCALE_NOUN[props.scale])
const anchor = computed(() => (props.scale === 'explainer' ? '/learn?grades=explainer' : '/learn#evidence-grades'))
const tone = computed(() =>
  props.grade === 'A' ? 'bg-positive-soft text-positive' : props.grade === 'B' ? 'bg-ink text-bg' : props.grade === 'C' ? 'bg-warn-soft text-warn' : 'bg-accent-soft text-accent',
)
const text = computed(() => (props.grade === 'debated' ? (props.compact ? 'Debated' : `${noun.value} debated`) : props.compact ? `${noun.value} ${props.grade}` : `${noun.value} ${g.value.label}`))
</script>

<template>
  <span v-if="plain" class="chip font-mono" :class="tone" :title="`${g.label}: ${g.means}`">{{ text }}</span>
  <NuxtLink
    v-else
    :to="anchor"
    class="chip font-mono focus-coral"
    :class="tone"
    :title="`${g.label}: ${g.means}`"
    :aria-label="`${noun} grade ${g.label}. ${g.means} What the grades mean.`"
  >
    {{ text }}
  </NuxtLink>
</template>

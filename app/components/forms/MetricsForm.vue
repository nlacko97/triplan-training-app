<script setup lang="ts">
import type { AthleteMetricsInput } from '~~/shared/schemas/metrics'

const props = defineProps<{
  initial: AthleteMetricsInput
  submitLabel: string
  skippable?: boolean
  saving?: boolean
}>()
const emit = defineEmits<{
  submit: [data: AthleteMetricsInput]
  skip: []
}>()

const FTP_TEST_TYPES = ['ramp', '20min', 'mmp', 'estimate'] as const
type FtpTestType = (typeof FTP_TEST_TYPES)[number]
// Older rows can hold free text (e.g. "field-climb-20min") that the API's enum
// would reject on save. Map recognisable legacy values onto the enum instead of
// silently dropping them; anything else becomes null.
function validTestType(v: string | null | undefined): FtpTestType | null {
  if ((FTP_TEST_TYPES as readonly string[]).includes(v ?? '')) return v as FtpTestType
  const s = (v ?? '').toLowerCase()
  if (s.includes('ramp')) return 'ramp'
  if (s.includes('20')) return '20min'
  if (s.includes('mmp') || s.includes('curve')) return 'mmp'
  if (s.includes('estim')) return 'estimate'
  return null
}

const form = reactive<AthleteMetricsInput>({
  ftpWatts: props.initial.ftpWatts ?? null,
  ftpTestDate: props.initial.ftpTestDate ?? null,
  ftpTestType: validTestType(props.initial.ftpTestType),
  cssSecondsPer100m: props.initial.cssSecondsPer100m ?? null,
  cssTestDate: props.initial.cssTestDate ?? null,
  run5kSeconds: props.initial.run5kSeconds ?? null,
  run10kSeconds: props.initial.run10kSeconds ?? null,
  thresholdPacePerKmSeconds: props.initial.thresholdPacePerKmSeconds ?? null,
  easyPacePerKmSeconds: props.initial.easyPacePerKmSeconds ?? null,
  maxHr: props.initial.maxHr ?? null,
  hrZone1Bpm: props.initial.hrZone1Bpm ?? null,
  hrZone2Bpm: props.initial.hrZone2Bpm ?? null,
  hrZone3Bpm: props.initial.hrZone3Bpm ?? null,
  hrZone4Bpm: props.initial.hrZone4Bpm ?? null,
})

// CSS and pace are entered as mm:ss in the UI, but stored as integer seconds.
// These mirrors keep both sides in sync without re-rendering the inputs.
const cssText = ref(secondsToText(form.cssSecondsPer100m))
const thresholdText = ref(secondsToText(form.thresholdPacePerKmSeconds))
const easyText = ref(secondsToText(form.easyPacePerKmSeconds))
const run5kText = ref(secondsToText(form.run5kSeconds, true))
const run10kText = ref(secondsToText(form.run10kSeconds, true))

// Re-sync when the parent reloads metrics (e.g. after accepting a detected threshold).
watch(
  () => props.initial,
  (v) => {
    form.ftpWatts = v.ftpWatts ?? null
    form.ftpTestDate = v.ftpTestDate ?? null
    form.ftpTestType = validTestType(v.ftpTestType)
    form.cssSecondsPer100m = v.cssSecondsPer100m ?? null
    form.cssTestDate = v.cssTestDate ?? null
    form.run5kSeconds = v.run5kSeconds ?? null
    form.run10kSeconds = v.run10kSeconds ?? null
    form.thresholdPacePerKmSeconds = v.thresholdPacePerKmSeconds ?? null
    form.easyPacePerKmSeconds = v.easyPacePerKmSeconds ?? null
    form.maxHr = v.maxHr ?? null
    form.hrZone1Bpm = v.hrZone1Bpm ?? null
    form.hrZone2Bpm = v.hrZone2Bpm ?? null
    form.hrZone3Bpm = v.hrZone3Bpm ?? null
    form.hrZone4Bpm = v.hrZone4Bpm ?? null
    cssText.value = secondsToText(v.cssSecondsPer100m)
    thresholdText.value = secondsToText(v.thresholdPacePerKmSeconds)
    easyText.value = secondsToText(v.easyPacePerKmSeconds)
    run5kText.value = secondsToText(v.run5kSeconds, true)
    run10kText.value = secondsToText(v.run10kSeconds, true)
  },
)

function secondsToText(s: number | null | undefined, hours = false): string {
  if (s === null || s === undefined) return ''
  if (hours) {
    const h = Math.floor(s / 3600)
    const m = Math.floor((s % 3600) / 60)
    const sec = s % 60
    return h > 0
      ? `${h}:${m.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`
      : `${m}:${sec.toString().padStart(2, '0')}`
  }
  const m = Math.floor(s / 60)
  const sec = s % 60
  return `${m}:${sec.toString().padStart(2, '0')}`
}

function textToSeconds(text: string): number | null {
  const t = text.trim()
  if (!t) return null
  const parts = t.split(':').map(Number)
  if (parts.some((p) => !Number.isFinite(p))) return null
  if (parts.length === 1) return parts[0] ?? null
  if (parts.length === 2) return (parts[0] ?? 0) * 60 + (parts[1] ?? 0)
  if (parts.length === 3)
    return (parts[0] ?? 0) * 3600 + (parts[1] ?? 0) * 60 + (parts[2] ?? 0)
  return null
}

function nullableNum(v: number | null | undefined): number | null {
  if (v === null || v === undefined) return null
  return Number.isFinite(v) ? v : null
}

function onSubmit() {
  const payload: AthleteMetricsInput = {
    ftpWatts: nullableNum(form.ftpWatts),
    ftpTestDate: form.ftpTestDate || null,
    ftpTestType: validTestType(form.ftpTestType),
    cssSecondsPer100m: textToSeconds(cssText.value),
    cssTestDate: form.cssTestDate || null,
    run5kSeconds: textToSeconds(run5kText.value),
    run10kSeconds: textToSeconds(run10kText.value),
    thresholdPacePerKmSeconds: textToSeconds(thresholdText.value),
    easyPacePerKmSeconds: textToSeconds(easyText.value),
    maxHr: nullableNum(form.maxHr),
    hrZone1Bpm: nullableNum(form.hrZone1Bpm),
    hrZone2Bpm: nullableNum(form.hrZone2Bpm),
    hrZone3Bpm: nullableNum(form.hrZone3Bpm),
    hrZone4Bpm: nullableNum(form.hrZone4Bpm),
  }
  emit('submit', payload)
}
</script>

<template>
  <form class="space-y-6" @submit.prevent="onSubmit">
    <!-- Bike -->
    <fieldset>
      <UiMonoLabel class="mb-2">Bike</UiMonoLabel>
      <div class="grid grid-cols-2 gap-3">
        <label class="block">
          <div class="text-[11px] text-mute mb-1">FTP · watts</div>
          <input
            v-model.number="form.ftpWatts"
            type="number"
            min="50"
            max="600"
            placeholder="—"
            class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm font-mono focus:outline-none focus:border-ink"
          />
        </label>
        <label class="block">
          <div class="text-[11px] text-mute mb-1">FTP test type</div>
          <select
            v-model="form.ftpTestType"
            class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm focus:outline-none focus:border-ink"
          >
            <option :value="null">—</option>
            <option value="ramp">Ramp</option>
            <option value="20min">20 min</option>
            <option value="mmp">MMP / race</option>
            <option value="estimate">Estimate</option>
          </select>
        </label>
      </div>
    </fieldset>

    <!-- Swim -->
    <fieldset>
      <UiMonoLabel class="mb-2">Swim</UiMonoLabel>
      <label class="block">
        <div class="text-[11px] text-mute mb-1">CSS · per 100 m (mm:ss)</div>
        <input
          v-model="cssText"
          type="text"
          inputmode="numeric"
          placeholder="1:30"
          class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm font-mono focus:outline-none focus:border-ink"
        />
      </label>
    </fieldset>

    <!-- Run -->
    <fieldset>
      <UiMonoLabel class="mb-2">Run</UiMonoLabel>
      <div class="grid grid-cols-2 gap-3">
        <label class="block">
          <div class="text-[11px] text-mute mb-1">Threshold pace · per km</div>
          <input
            v-model="thresholdText"
            type="text"
            inputmode="numeric"
            placeholder="4:30"
            class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm font-mono focus:outline-none focus:border-ink"
          />
        </label>
        <label class="block">
          <div class="text-[11px] text-mute mb-1">Easy pace · per km</div>
          <input
            v-model="easyText"
            type="text"
            inputmode="numeric"
            placeholder="5:30"
            class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm font-mono focus:outline-none focus:border-ink"
          />
        </label>
      </div>
      <div class="grid grid-cols-2 gap-3 mt-3">
        <label class="block">
          <div class="text-[11px] text-mute mb-1">5K time (mm:ss)</div>
          <input
            v-model="run5kText"
            type="text"
            inputmode="numeric"
            placeholder="22:30"
            class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm font-mono focus:outline-none focus:border-ink"
          />
        </label>
        <label class="block">
          <div class="text-[11px] text-mute mb-1">10K time (mm:ss or h:mm:ss)</div>
          <input
            v-model="run10kText"
            type="text"
            inputmode="numeric"
            placeholder="48:00"
            class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm font-mono focus:outline-none focus:border-ink"
          />
        </label>
      </div>
    </fieldset>

    <!-- Heart rate -->
    <fieldset>
      <UiMonoLabel class="mb-2">Heart rate</UiMonoLabel>
      <label class="block mb-3">
        <div class="text-[11px] text-mute mb-1">Max HR · bpm</div>
        <input
          v-model.number="form.maxHr"
          type="number"
          min="100"
          max="230"
          placeholder="—"
          class="w-full bg-bg border border-line rounded-card-tight px-3.5 py-3 text-sm font-mono focus:outline-none focus:border-ink"
        />
      </label>
      <div class="text-[11px] text-mute mb-2">
        Zone boundaries · bpm
        <span class="text-mute-2 ml-1">(optional — overrides max HR derivation)</span>
      </div>
      <div class="grid grid-cols-4 gap-2">
        <label class="block">
          <div class="text-[11px] text-mute-2 mb-1">Z1 max</div>
          <input
            v-model.number="form.hrZone1Bpm"
            type="number"
            min="50"
            max="220"
            placeholder="—"
            class="w-full bg-bg border border-line rounded-card-tight px-2.5 py-2.5 text-sm font-mono focus:outline-none focus:border-ink"
          />
        </label>
        <label class="block">
          <div class="text-[11px] text-mute-2 mb-1">Z2 max</div>
          <input
            v-model.number="form.hrZone2Bpm"
            type="number"
            min="50"
            max="220"
            placeholder="—"
            class="w-full bg-bg border border-line rounded-card-tight px-2.5 py-2.5 text-sm font-mono focus:outline-none focus:border-ink"
          />
        </label>
        <label class="block">
          <div class="text-[11px] text-mute-2 mb-1">Z3 max</div>
          <input
            v-model.number="form.hrZone3Bpm"
            type="number"
            min="50"
            max="220"
            placeholder="—"
            class="w-full bg-bg border border-line rounded-card-tight px-2.5 py-2.5 text-sm font-mono focus:outline-none focus:border-ink"
          />
        </label>
        <label class="block">
          <div class="text-[11px] text-mute-2 mb-1">Z4 max <span class="text-mute">(LTHR)</span></div>
          <input
            v-model.number="form.hrZone4Bpm"
            type="number"
            min="50"
            max="220"
            placeholder="—"
            class="w-full bg-bg border border-line rounded-card-tight px-2.5 py-2.5 text-sm font-mono focus:outline-none focus:border-ink"
          />
        </label>
      </div>
      <p class="text-[11px] text-mute-2 mt-2 leading-relaxed">
        Set all 4 to override. Z4 max is your lactate-threshold HR (LTHR). Z5 is everything above it. Leave blank to derive from max HR.
      </p>
    </fieldset>

    <p class="text-[12px] text-mute-2 leading-relaxed">
      Don't know a number? Leave it blank. Training zones compute from whatever
      you provide — FTP → power zones, threshold pace → run zones, max HR → HR zones.
    </p>

    <div class="flex items-center justify-between gap-3 pt-2">
      <button
        v-if="skippable"
        type="button"
        class="text-[12px] font-mono uppercase tracking-mono text-mute hover:text-ink transition"
        @click="emit('skip')"
      >
        Skip for now
      </button>
      <span v-else />
      <button
        type="submit"
        :disabled="saving"
        class="px-6 py-3 rounded-card-tight font-medium text-sm bg-ink text-bg disabled:opacity-50"
      >
        {{ saving ? 'Saving…' : submitLabel }}
      </button>
    </div>
  </form>
</template>

<script setup lang="ts">
import type { ParseResult, QuickFix, WorkoutSport } from '~~/shared/workout/types'
import type { ApiVerifyResult } from '~~/shared/schemas/workouts'
import { fmtDistance, fmtDuration, fmtSpeedAsPace, defaultPaceUnit } from '~~/shared/workout/format'
import { complete } from '~~/shared/workout/complete'
import { workoutTemplates, type WorkoutTemplate } from '~~/shared/workout/templates'
import { applyEdits, retargetIntensity, setStepLength, setStepTarget, stepAt } from '~~/shared/workout/edit'
import { parseWorkout } from '~~/shared/workout/parse'

/**
 * The workout builder: text editor (intervals.icu syntax) beside a live
 * preview resolved against the athlete's intervals.icu settings. The parent
 * page owns persistence (save / schedule / push) through the `actions` slot.
 */
const props = defineProps<{
  modelValue: string
  sport: WorkoutSport
}>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const api = useApi()
const text = computed({
  get: () => props.modelValue,
  set: (v: string) => emit('update:modelValue', v),
})
const sport = computed(() => props.sport)
const { settings, loading: settingsLoading, refresh: refreshSettings } = useWorkoutSettings()
const { parsed, resolved } = useWorkoutPreview(text, sport, settings)

const editor = ref<{ insert: (s: string) => void; focusLine: (l: number) => void } | null>(null)
const { confirm } = useConfirm()

/* ── templates ── */
const templates = computed(() => workoutTemplates(props.sport))
const showTemplates = ref(false)
async function useTemplate(t: WorkoutTemplate) {
  if (text.value.trim() && text.value !== t.text) {
    const ok = await confirm({
      title: `Replace with “${t.name}”?`,
      message: 'Your current text is replaced by the template.',
      confirmLabel: 'Replace',
    })
    if (!ok) return
  }
  text.value = t.text
  showTemplates.value = false
}

/* ── autocomplete ── */
const completer = (line: string, caret: number) =>
  complete(line, caret, {
    sport: props.sport,
    settings: settings.value?.settings[props.sport] ?? null,
    zoneCounts: settings.value?.zoneCounts[props.sport],
  })

/* ── quick fixes ── */
function applyFix(fix: QuickFix) {
  text.value = applyEdits(text.value, fix.edits)
}
/** Apply the first fix of every warning/error, re-parsing between fixes (offsets move). */
function fixAll() {
  let t = text.value
  for (let i = 0; i < 50; i++) {
    const p = parseWorkout(t, { sport: props.sport, zoneCounts: settings.value?.zoneCounts[props.sport] })
    const d = p.diagnostics.find((x) => x.severity !== 'info' && x.fixes?.length)
    if (!d) break
    t = applyEdits(t, d.fixes![0]!.edits)
  }
  text.value = t
}

/* ── chart drag → text ── */
// Every drag event recomputes from the text as it was when the drag began,
// so rounding doesn't accumulate and the edit stays exact.
const dragBase = ref<{ text: string; parsed: ParseResult; fromFrac: number | null } | null>(null)
function baseFor(path: number[]) {
  if (!dragBase.value) {
    const r = resolved.value.timeline.find((s) => pathKey(s.path) === pathKey(path))
    const f = r?.intensity ? (r.intensity.start + r.intensity.end) / 2 : null
    dragBase.value = { text: text.value, parsed: parsed.value, fromFrac: f }
  }
  return dragBase.value
}
function onResize(path: number[], seconds: number, done: boolean) {
  const base = baseFor(path)
  const step = stepAt(base.parsed.doc.steps, path)
  if (!step) return
  if (step.distance !== undefined) {
    const r = resolved.value.timeline.find((s) => pathKey(s.path) === pathKey(path))
    const speed = r && r.duration ? step.distance / r.duration : null
    if (speed) {
      const m = seconds * speed
      const snap = m >= 1000 ? 100 : m >= 200 ? 50 : 25
      text.value = setStepLength(base.text, base.parsed, path, { distance: Math.max(snap, Math.round(m / snap) * snap) })
    }
  } else {
    text.value = setStepLength(base.text, base.parsed, path, { duration: seconds })
  }
  selected.value = pathKey(path)
  if (done) dragBase.value = null
}
function onRetarget(path: number[], frac: number, done: boolean) {
  const base = baseFor(path)
  const step = stepAt(base.parsed.doc.steps, path)
  const r = resolved.value.timeline.find((s) => pathKey(s.path) === pathKey(path))
  const kind = r?.primary
  if (step && kind && base.fromFrac && step[kind]) {
    const spec = retargetIntensity(kind, step[kind]!, base.fromFrac, frac, settings.value?.settings[props.sport] ?? {})
    if (spec) {
      text.value = setStepTarget(base.text, base.parsed, path, kind, spec, settings.value?.zoneCounts[props.sport].power)
    }
  }
  selected.value = pathKey(path)
  if (done) dragBase.value = null
}

/* ── chart ⇄ editor linking ── */
const cursorLine = ref<number | null>(null)
const selected = ref<string | null>(null)
watch(cursorLine, (l) => {
  if (l == null) return
  const info = parsed.value.lines[l]
  selected.value = info?.stepPath ? pathKey(info.stepPath) : null
})
function selectPath(path: number[]) {
  const key = pathKey(path)
  selected.value = key
  const line = parsed.value.lines.findIndex((l) => l.stepPath && pathKey(l.stepPath) === key)
  if (line >= 0) {
    cursorLine.value = line
    editor.value?.focusLine(line)
  }
}

/* ── summary ── */
const totals = computed(() => resolved.value.totals)
const sportSettings = computed(() => settings.value?.settings[props.sport] ?? null)
const thresholdLabel = computed(() => {
  const t = resolved.value.timeline.find((s) => s.primary)?.primary
  return t === 'pace' ? 'threshold pace' : t === 'hr' ? 'LTHR' : 'FTP'
})
const settingsLine = computed(() => {
  const s = sportSettings.value
  if (!s) return null
  const parts: string[] = []
  if (props.sport === 'bike' && s.ftp) parts.push(`FTP ${s.ftp} W`)
  if (props.sport === 'run' && s.thresholdPace) parts.push(`threshold ${fmtSpeedAsPace(s.thresholdPace, defaultPaceUnit(s.paceUnits))}`)
  if (s.lthr) parts.push(`LTHR ${s.lthr}`)
  return parts.join(' · ')
})

const problems = computed(() =>
  [...parsed.value.diagnostics].sort((a, b) => a.line - b.line || (a.severity === 'error' ? -1 : 1)),
)
const blocking = computed(() => problems.value.filter((d) => d.severity !== 'info'))
const fixable = computed(() => blocking.value.filter((d) => d.fixes?.length).length)
const showInfo = ref(false)

/* ── intervals check ── */
const verifying = ref(false)
const verify = ref<ApiVerifyResult | null>(null)
const verifyError = ref<string | null>(null)
const verifiedText = ref<string | null>(null)
async function runVerify() {
  if (verifying.value || !text.value.trim()) return
  verifying.value = true
  verifyError.value = null
  try {
    verify.value = await api<ApiVerifyResult>('/api/workouts/verify', {
      method: 'POST',
      body: { sport: props.sport, text: text.value },
    })
    verifiedText.value = text.value
  } catch (e) {
    verify.value = null
    verifyError.value = extractError(e)
  } finally {
    verifying.value = false
  }
}
const verifyStale = computed(() => verifiedText.value !== null && verifiedText.value !== text.value)

function extractError(e: unknown): string {
  const err = e as { data?: { statusMessage?: string }; statusMessage?: string; message?: string }
  return err?.data?.statusMessage || err?.statusMessage || err?.message || 'Something went wrong'
}

function diffLabel(d: ApiVerifyResult['diffs'][number]): string {
  const [i, j] = d.path.split('.').map(Number)
  const top = parsed.value.doc.steps[i!]
  const where = j !== undefined ? `Step ${j + 1} of repeat ${i! + 1}` : top?.steps ? `Repeat ${i! + 1}` : `Step ${i! + 1}`
  const show = (v: unknown) => (v == null || v === false ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v))
  return `${where}: ${d.field} — preview ${show(d.ours)}, intervals ${show(d.theirs)}`
}

defineExpose({ hasSteps: computed(() => parsed.value.doc.steps.length > 0), totals })
</script>

<template>
  <div class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] gap-4 items-start">
    <!-- Left: editor -->
    <div class="space-y-3 min-w-0">
      <!-- Templates -->
      <div>
        <div class="flex items-center justify-between mb-1.5">
          <button
            type="button"
            class="text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink transition"
            :aria-expanded="showTemplates || !text.trim()"
            @click="showTemplates = !showTemplates"
          >
            Templates {{ showTemplates || !text.trim() ? '▴' : '▾' }}
          </button>
          <span class="text-[11px] text-mute-2 hidden sm:inline">Type for suggestions · Tab to accept</span>
        </div>
        <div
          v-if="showTemplates || !text.trim()"
          class="flex gap-2 overflow-x-auto pb-1.5 -mx-1 px-1 snap-x"
        >
          <button
            v-for="t in templates"
            :key="t.id"
            type="button"
            class="snap-start shrink-0 w-[168px] text-left rounded-card-tight border border-line bg-card px-3 py-2 hover:border-ink transition"
            @click="useTemplate(t)"
          >
            <span class="block text-[12.5px] font-semibold text-ink leading-tight">{{ t.name }}</span>
            <span class="block text-[11px] text-mute leading-snug mt-0.5">{{ t.blurb }}</span>
          </button>
        </div>
      </div>

      <WorkoutEditor
        ref="editor"
        v-model="text"
        :lines="parsed.lines"
        :diagnostics="parsed.diagnostics"
        :completer="completer"
        :active-line="cursorLine"
        :placeholder="sport === 'run' ? 'Warmup\n- 15m Z1 Pace\n\nMain set 5x\n- 3m Z4 Pace\n- 2m Z1 Pace\n\nCooldown\n- 10m Z1 Pace' : 'Warmup\n- 15m ramp 50-70%\n\nMain set 3x\n- 10m 90-95% 90rpm\n- 5m 55%\n\nCooldown\n- 10m 50%'"
        @cursor="(l) => (cursorLine = l)"
      />

      <!-- Problems -->
      <div v-if="problems.length" class="rounded-card-tight border border-line bg-card">
        <div v-if="fixable > 1" class="flex justify-end px-3 pt-2">
          <button
            type="button"
            class="text-[11px] font-mono uppercase tracking-mono text-accent hover:underline"
            @click="fixAll"
          >
            Fix all ({{ fixable }})
          </button>
        </div>
        <ul class="divide-y divide-line">
          <li
            v-for="(d, i) in problems.filter((p) => showInfo || p.severity !== 'info')"
            :key="i"
            class="flex items-start gap-1"
          >
            <button
              type="button"
              class="flex-1 min-w-0 text-left flex gap-2.5 px-3 py-2 hover:bg-bg transition"
              @click="editor?.focusLine(d.line); cursorLine = d.line"
            >
              <span
                class="mt-[5px] w-2 h-2 rounded-full shrink-0"
                :class="d.severity === 'error' ? 'bg-danger' : d.severity === 'warning' ? 'bg-warn' : 'bg-mute-2'"
                aria-hidden="true"
              />
              <span class="text-[12px] leading-snug">
                <span class="font-mono text-mute-2 mr-1.5">L{{ d.line + 1 }}</span>
                <span class="sr-only">{{ d.severity }}: </span>
                <span class="text-ink-2">{{ d.message }}</span>
              </span>
            </button>
            <div v-if="d.fixes?.length" class="flex flex-col items-end gap-1 py-1.5 pr-2 shrink-0 max-w-[45%]">
              <button
                v-for="f in d.fixes"
                :key="f.label"
                type="button"
                class="text-[11px] px-2 py-0.5 rounded-full border border-line hover:border-ink hover:text-ink text-ink-2 transition text-right"
                @click="applyFix(f)"
              >
                {{ f.label }}
              </button>
            </div>
          </li>
        </ul>
        <button
          v-if="problems.length > blocking.length"
          type="button"
          class="w-full text-left px-3 py-1.5 text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink border-t border-line"
          @click="showInfo = !showInfo"
        >
          {{ showInfo ? 'Hide notes' : `Show ${problems.length - blocking.length} note${problems.length - blocking.length > 1 ? 's' : ''}` }}
        </button>
      </div>

      <details class="rounded-card-tight border border-line bg-card group">
        <summary class="cursor-pointer list-none px-3 py-2.5 flex items-center justify-between text-[12px] font-mono uppercase tracking-mono text-mute hover:text-ink">
          Syntax help
          <span class="transition group-open:rotate-180" aria-hidden="true">▾</span>
        </summary>
        <div class="px-3 pb-3">
          <WorkoutSyntaxHelp :sport="sport" @insert="(s) => editor?.insert(s)" />
        </div>
      </details>
    </div>

    <!-- Right: preview -->
    <div class="space-y-3 min-w-0 lg:sticky lg:top-4">
      <UiCard tight padding="p-4">
        <div class="grid grid-cols-4 gap-2 mb-4">
          <div>
            <UiMonoLabel>Time</UiMonoLabel>
            <div class="font-display font-bold text-[16px] sm:text-[20px] leading-tight tabular-nums whitespace-nowrap">
              {{ totals.duration ? `${totals.estimated ? '≈' : ''}${fmtDuration(totals.duration)}` : '–' }}
            </div>
          </div>
          <div>
            <UiMonoLabel>Distance</UiMonoLabel>
            <div class="font-display font-bold text-[16px] sm:text-[20px] leading-tight tabular-nums whitespace-nowrap">
              {{ totals.distance ? fmtDistance(totals.distance) : '–' }}
            </div>
          </div>
          <div>
            <UiMonoLabel>Load</UiMonoLabel>
            <div class="font-display font-bold text-[16px] sm:text-[20px] leading-tight tabular-nums whitespace-nowrap">{{ totals.load ?? '–' }}</div>
          </div>
          <div>
            <UiMonoLabel>IF</UiMonoLabel>
            <div class="font-display font-bold text-[16px] sm:text-[20px] leading-tight tabular-nums whitespace-nowrap">
              {{ totals.intensityFactor != null ? totals.intensityFactor.toFixed(2) : '–' }}
            </div>
          </div>
        </div>

        <WorkoutChart
          :timeline="resolved.timeline"
          :selected="selected"
          :threshold-label="thresholdLabel"
          editable
          @select="selectPath"
          @resize="onResize"
          @retarget="onRetarget"
        />
        <p v-if="resolved.timeline.length" class="text-[10.5px] text-mute-2 mt-1 hidden md:block">
          Drag a bar's right edge to change its length, or its top to change intensity.
        </p>

        <div class="flex items-center justify-between gap-2 mt-3 text-[11px] text-mute">
          <span v-if="settingsLoading && !settings">Loading your settings…</span>
          <span v-else-if="settings?.source === 'none'">Set your thresholds in Settings → Metrics to see watts and paces.</span>
          <span v-else-if="settingsLine">
            {{ settings?.source === 'app' ? 'From your thresholds' : 'From intervals.icu' }}: {{ settingsLine }}<span v-if="settings?.source === 'cached'"> (saved copy)</span>
          </span>
          <span v-else />
          <button
            v-if="settings && settings.source !== 'none'"
            type="button"
            class="font-mono uppercase tracking-mono hover:text-ink shrink-0"
            :disabled="settingsLoading"
            @click="refreshSettings()"
          >
            {{ settingsLoading ? 'Refreshing…' : 'Refresh' }}
          </button>
        </div>
        <p v-if="resolved.missing.length" class="text-[11px] text-warn mt-1">
          Your {{ settings?.source === 'app' ? 'thresholds have' : 'intervals.icu settings have' }} no {{ resolved.missing.join(', ') }}, so those targets show as % only. Your watch will
          get them the same way.
        </p>
      </UiCard>

      <UiCard v-if="resolved.timeline.length" tight padding="p-2">
        <WorkoutStepList :resolved="resolved" :selected="selected" @select="selectPath" />
      </UiCard>

      <!-- intervals check -->
      <UiCard tight padding="p-4">
        <div class="flex items-center justify-between gap-3">
          <div class="min-w-0">
            <UiMonoLabel class="mb-0.5">intervals.icu check</UiMonoLabel>
            <p v-if="!verify && !verifyError" class="text-[12px] text-mute leading-snug">
              Runs the text through intervals.icu's own parser. Nothing goes on your calendar.
            </p>
            <p v-else-if="verifyError" class="text-[12px] text-danger leading-snug">{{ verifyError }}</p>
            <p v-else-if="verify && !verify.diffs.length" class="text-[12px] text-positive leading-snug font-semibold">
              ✓ intervals reads this exactly like the preview
              <span v-if="verify.intervals.load != null" class="text-mute font-normal">· their load {{ verify.intervals.load }}</span>
              <span v-if="verifyStale" class="text-mute font-normal"> · text changed since</span>
            </p>
            <p v-else-if="verify" class="text-[12px] text-warn leading-snug font-semibold">
              intervals reads {{ verify.diffs.length }} thing{{ verify.diffs.length > 1 ? 's' : '' }} differently
              <span v-if="verifyStale" class="text-mute font-normal"> · text changed since</span>
            </p>
          </div>
          <button
            type="button"
            class="shrink-0 px-3 py-1.5 rounded-full text-[11px] font-mono uppercase tracking-mono border border-line hover:border-ink hover:text-ink transition disabled:opacity-50"
            :disabled="verifying || !text.trim()"
            @click="runVerify"
          >
            {{ verifying ? 'Checking…' : verify ? 'Check again' : 'Check with intervals' }}
          </button>
        </div>
        <ul v-if="verify?.diffs.length" class="mt-2 space-y-1">
          <li v-for="(d, i) in verify.diffs.slice(0, 8)" :key="i" class="text-[11.5px] font-mono text-ink-2 break-words">
            {{ diffLabel(d) }}
          </li>
        </ul>
      </UiCard>

      <slot name="actions" :has-steps="parsed.doc.steps.length > 0" :totals="totals" />
    </div>
  </div>
</template>

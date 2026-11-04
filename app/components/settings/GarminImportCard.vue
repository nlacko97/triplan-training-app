<script setup lang="ts">
/**
 * Import years of Garmin history from the "Export Your Data" zip.
 * Works without a Garmin API key; see docs/GARMIN_EXPORT_IMPORT_PLAN.md.
 */
const { stage, detail, error, progress, stats, summary, busy, run } = useGarminImport()
const input = ref<HTMLInputElement | null>(null)
const dragging = ref(false)

function pick(file: File | undefined | null) {
  if (file && !busy.value) run(file)
}
function onDrop(e: DragEvent) {
  dragging.value = false
  pick(e.dataTransfer?.files?.[0])
}

const pct = computed(() => (progress.total ? Math.round((progress.done / progress.total) * 100) : 0))
const stageLabel = computed(
  () => ({ reading: 'Reading zip', records: 'Uploading activities', files: 'Uploading recordings', processing: 'Processing' })[stage.value as string] ?? '',
)
</script>

<template>
  <section class="mb-8">
    <UiMonoLabel class="mb-3">Import Garmin history</UiMonoLabel>
    <UiCard>
      <p class="text-[13px] leading-relaxed text-mute mb-4">
        Bring in your whole training history without an API key. In Garmin Connect (web) open
        <span class="text-ink">Account settings → Data Management → Export Your Data</span> and request an export. Garmin emails a download link,
        usually within a few days. Then drop the zip here. Use a desktop browser: the file can be several GB, and it is opened on your
        computer. Only activities and recordings are uploaded.
      </p>

      <div v-if="stage === 'done' && summary" class="card-tight p-4 mb-4">
        <UiChipLabel tone="positive" dot class="mb-3">Imported</UiChipLabel>
        <p class="text-[13px] leading-relaxed">
          {{ summary.activities }} activities<template v-if="summary.from"> from {{ summary.from }} to {{ summary.to }}</template>,
          {{ summary.wellnessDays }} days of wellness.
          <span v-if="summary.withoutFile" class="text-mute">
            {{ summary.withoutFile }} had no recording file, so their load is estimated from the summary.
          </span>
        </p>
      </div>

      <p v-if="error" class="card-tight px-4 py-3 mb-4 text-[12.5px] font-mono text-warn">{{ error }}</p>

      <div v-if="busy" class="mb-4" role="status" aria-live="polite">
        <div class="flex items-center justify-between text-[11px] font-mono uppercase tracking-mono text-mute mb-2">
          <span>{{ stageLabel }}</span>
          <span v-if="progress.total && stage !== 'processing'" class="tabular-nums">{{ progress.done }} / {{ progress.total }}</span>
        </div>
        <div class="h-1.5 rounded-full bg-line/50 overflow-hidden">
          <div
            class="h-full bg-accent transition-all"
            :class="stage === 'processing' || stage === 'reading' ? 'animate-pulse w-full' : ''"
            :style="stage === 'processing' || stage === 'reading' ? undefined : { width: `${pct}%` }"
          />
        </div>
        <p class="text-[11.5px] text-mute-2 mt-2">{{ detail }}</p>
        <p class="text-[11.5px] text-mute-2">Keep this tab open until it finishes.</p>
      </div>

      <label
        v-else
        class="block rounded-card-tight border border-dashed px-4 py-8 text-center cursor-pointer transition"
        :class="dragging ? 'border-ink bg-surface' : 'border-line hover:border-ink'"
        @dragover.prevent="dragging = true"
        @dragleave="dragging = false"
        @drop.prevent="onDrop"
      >
        <span class="text-[13px] font-medium">{{ stage === 'done' ? 'Import another export' : 'Choose your Garmin export (.zip)' }}</span>
        <span class="block text-[11.5px] text-mute-2 mt-1">or drop it here</span>
        <input ref="input" type="file" accept=".zip,application/zip" class="sr-only" @change="pick(($event.target as HTMLInputElement).files?.[0])" />
      </label>

      <p v-if="stage === 'done'" class="text-[11px] font-mono text-mute-2 mt-3">
        Uploaded {{ stats.activities }} new activities, {{ stats.days }} days and {{ stats.filesUploaded }} recordings.
      </p>
    </UiCard>
  </section>
</template>

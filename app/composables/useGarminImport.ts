import { EXPORT_PATHS, FIT_MATCH_TOLERANCE_MS, exportBiometricsToThresholds, fitFileHeader, type ExportThresholdChange } from '~~/shared/garminExport'

/**
 * Imports Garmin's "Export Your Data" zip. The zip is opened in the browser
 * (central directory only, entries read on demand), so memory stays flat and
 * only the summaries, wellness JSON and the FIT files that belong to an
 * activity are uploaded. Safe to re-run: the server skips what it has.
 */

export type ImportStage = 'idle' | 'reading' | 'records' | 'files' | 'processing' | 'done' | 'error'

export type ImportSummary = {
  activities: number
  from: string | null
  to: string | null
  wellnessDays: number
  withoutFile: number
}

const RECORD_BATCH = 200
const FILE_BATCH = 25
const FILE_BATCH_BYTES = 5 * 1024 * 1024
const MAX_FIT_BYTES = 5 * 1024 * 1024
const POLL_MS = 3000

type Obj = Record<string, unknown>
type ZipEntry = import('@zip.js/zip.js').FileEntry

export function useGarminImport() {
  const api = useApi()
  const stage = ref<ImportStage>('idle')
  const detail = ref('')
  const error = ref<string | null>(null)
  const progress = reactive({ done: 0, total: 0 })
  const summary = ref<ImportSummary | null>(null)
  const stats = reactive({ activities: 0, days: 0, filesUploaded: 0, filesUnmatched: 0 })

  const busy = computed(() => ['reading', 'records', 'files', 'processing'].includes(stage.value))

  async function readJson(entry: ZipEntry): Promise<unknown> {
    const { TextWriter } = await import('@zip.js/zip.js')
    return JSON.parse(await entry.getData(new TextWriter()))
  }

  async function postRecords(body: { activities?: Obj[]; uds?: Obj[]; sleep?: Obj[]; health?: Obj[]; hrZones?: Obj[]; thresholds?: ExportThresholdChange[] }) {
    const r = await api<{ activities: number; days: number }>('/api/import/garmin/records', { method: 'POST', body })
    stats.activities += r.activities
    stats.days += r.days
  }

  async function sendBatches(kind: 'activities' | 'uds' | 'sleep' | 'health', rows: Obj[]) {
    for (let i = 0; i < rows.length; i += RECORD_BATCH) {
      await postRecords({ [kind]: rows.slice(i, i + RECORD_BATCH) })
      progress.done += Math.min(RECORD_BATCH, rows.length - i)
    }
  }

  async function uploadFiles(batch: Array<{ name: string; data: Uint8Array }>) {
    const form = new FormData()
    for (const f of batch) form.append('files', new Blob([f.data as BlobPart]), f.name)
    const r = await api<{ matched: number; unmatched: string[] }>('/api/import/garmin/files', { method: 'POST', body: form })
    stats.filesUploaded += r.matched
    stats.filesUnmatched += r.unmatched.length
  }

  async function run(file: File) {
    error.value = null
    summary.value = null
    stats.activities = stats.days = stats.filesUploaded = stats.filesUnmatched = 0
    try {
      const zip = await import('@zip.js/zip.js')
      stage.value = 'reading'
      detail.value = 'Reading the zip index…'
      const reader = new zip.ZipReader(new zip.BlobReader(file))
      const entries = (await reader.getEntries()).filter((e): e is ZipEntry => !e.directory)
      const pick = (re: RegExp) => entries.filter((e) => re.test(e.filename))
      const summaries = pick(EXPORT_PATHS.summaries)
      const uploadedZips = pick(EXPORT_PATHS.uploadedZip)
      if (!summaries.length) {
        throw new Error('This does not look like a Garmin export: no activity summaries found. Pick the zip Garmin emailed you.')
      }

      // 1. Activities, then wellness.
      stage.value = 'records'
      const activities: Obj[] = []
      for (const e of summaries) {
        const json = (await readJson(e)) as Array<{ summarizedActivitiesExport?: Obj[] }>
        for (const part of json) activities.push(...(part.summarizedActivitiesExport ?? []))
      }
      const uds: Obj[] = []
      for (const e of pick(EXPORT_PATHS.uds)) uds.push(...((await readJson(e)) as Obj[]))
      const sleep: Obj[] = []
      for (const e of pick(EXPORT_PATHS.sleep)) sleep.push(...((await readJson(e)) as Obj[]))
      const health: Obj[] = []
      for (const e of pick(EXPORT_PATHS.health)) health.push(...((await readJson(e)) as Obj[]))
      progress.done = 0
      progress.total = activities.length + uds.length + sleep.length + health.length
      detail.value = 'Uploading activities and wellness…'
      await sendBatches('activities', activities)
      await sendBatches('uds', uds)
      await sendBatches('sleep', sleep)
      await sendBatches('health', health)
      for (const e of pick(EXPORT_PATHS.hrZones)) await postRecords({ hrZones: (await readJson(e)) as Obj[] })
      // Garmin's dated LTHR / threshold pace / FTP, before the load recompute.
      const bio: Obj[] = []
      for (const e of pick(EXPORT_PATHS.bioMetrics)) bio.push(...((await readJson(e)) as Obj[]))
      if (bio.length) await postRecords({ thresholds: exportBiometricsToThresholds(bio) })

      // 2. Recording files that belong to an activity.
      stage.value = 'files'
      const { items } = await api<{ items: Array<{ id: string; startMs: number }> }>('/api/import/garmin/pending-files')
      const wanted = items.map((i) => i.startMs).sort((a, b) => a - b)
      const isWanted = (ms: number) => {
        let lo = 0
        let hi = wanted.length - 1
        while (lo <= hi) {
          const mid = (lo + hi) >> 1
          const d = wanted[mid]! - ms
          if (Math.abs(d) <= FIT_MATCH_TOLERANCE_MS) return true
          if (d < 0) lo = mid + 1
          else hi = mid - 1
        }
        return false
      }
      progress.done = 0
      progress.total = items.length
      let batch: Array<{ name: string; data: Uint8Array }> = []
      let batchBytes = 0
      const flush = async () => {
        if (!batch.length) return
        const sent = batch
        batch = []
        batchBytes = 0
        await uploadFiles(sent)
        progress.done = Math.min(progress.total, stats.filesUploaded)
      }
      for (const z of uploadedZips) {
        if (!items.length) break
        detail.value = `Scanning ${z.filename.split('/').pop()}…`
        const inner = new zip.ZipReader(new zip.BlobReader(await z.getData(new zip.BlobWriter())))
        for (const fit of await inner.getEntries()) {
          if (fit.directory || !/\.fit$/i.test(fit.filename) || fit.uncompressedSize > MAX_FIT_BYTES || fit.uncompressedSize < 200) continue
          const data = await fit.getData(new zip.Uint8ArrayWriter())
          const head = fitFileHeader(data)
          if (!head || head.type !== 4 || head.timeCreatedMs === null || !isWanted(head.timeCreatedMs)) continue
          batch.push({ name: fit.filename.split('/').pop()!, data })
          batchBytes += data.length
          if (batch.length >= FILE_BATCH || batchBytes >= FILE_BATCH_BYTES) await flush()
        }
        await flush()
        await inner.close()
      }
      await reader.close()

      // 3. Heavy part runs on the server.
      stage.value = 'processing'
      detail.value = 'Computing training load…'
      await api('/api/import/garmin/finish', { method: 'POST' })
      await pollUntilDone()
    } catch (e) {
      stage.value = 'error'
      error.value =
        (e as { data?: { statusMessage?: string } })?.data?.statusMessage ?? (e as Error)?.message ?? 'Import failed.'
    }
  }

  async function pollUntilDone() {
    for (;;) {
      await new Promise((r) => setTimeout(r, POLL_MS))
      const { job } = await api<{ job: { status: string; error: string | null; stats: Record<string, unknown> } | null }>(
        '/api/import/garmin/status',
      )
      if (!job) continue
      const stageName = String(job.stats.stage ?? '')
      detail.value = stageName === 'thresholds' ? 'Checking thresholds…' : 'Computing training load…'
      if (job.status === 'failed') throw new Error(job.error ?? 'Processing failed on the server.')
      if (job.status === 'succeeded') {
        summary.value = {
          activities: Number(job.stats.activities ?? 0),
          from: (job.stats.from as string | null) ?? null,
          to: (job.stats.to as string | null) ?? null,
          wellnessDays: Number(job.stats.wellnessDays ?? 0),
          withoutFile: Number(job.stats.withoutFile ?? 0),
        }
        stage.value = 'done'
        return
      }
    }
  }

  return { stage, detail, error, progress, stats, summary, busy, run }
}

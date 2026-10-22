<script setup lang="ts">
import { Marked } from 'marked'

definePageMeta({ middleware: ['auth', 'admin'] })

type ListItem = { name: string; size: number; mtime: string }
type ReportPayload = { name: string; content: string; size: number; mtime: string }

const api = useApi()

const items = ref<ListItem[]>([])
const listLoading = ref(false)
const listError = ref<string | null>(null)

const selected = ref<string | null>(null)
const report = ref<ReportPayload | null>(null)
const reportLoading = ref(false)
const reportError = ref<string | null>(null)

/*
 * Reports are markdown written by an analysis tool from athlete data (notes,
 * activity names…), so treat them as untrusted before v-html:
 *   1. escape-first — any raw HTML in the markdown (block or inline) is
 *      rendered as escaped text, never as markup;
 *   2. URL allowlist — href/src must be http(s), mailto, a fragment or a
 *      relative path; anything else (javascript:, data:, vbscript:…) → '#'.
 * marked itself only emits a fixed set of tags/attributes and escapes text and
 * attribute values, so after (1) and (2) the output has no script vector.
 */
const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ESCAPES[c]!)
const SAFE_URL = /^(?:https?:|mailto:|#|\/(?!\/)|\.{0,2}\/|[^:/?#]*(?:[/?#]|$))/i

function sanitizeUrls(html: string): string {
  return html.replace(/\s(href|src)="([^"]*)"/gi, (_m, attr: string, raw: string) => {
    // marked HTML-escapes attribute values; decode entities before checking
    // so "&#106;avascript:" can't sneak past, and strip control/space chars
    // browsers ignore inside schemes.
    const decoded = raw
      .replace(/&#x([0-9a-f]+);?/gi, (_x, h: string) => String.fromCharCode(parseInt(h, 16)))
      .replace(/&#(\d+);?/g, (_x, d: string) => String.fromCharCode(Number(d)))
      .replace(/&(amp|quot|lt|gt|apos|colon|tab|newline);/gi, (_x, n: string) =>
        ({ amp: '&', quot: '"', lt: '<', gt: '>', apos: "'", colon: ':', tab: '', newline: '' })[n.toLowerCase()] ?? '',
      )
      // eslint-disable-next-line no-control-regex -- strip control chars that browsers ignore in URL schemes
      .replace(/[\u0000-\u0020\u007f]+/g, '')
    return SAFE_URL.test(decoded) ? ` ${attr}="${raw}"` : ` ${attr}="#"`
  })
}

const md = new Marked({ breaks: false, gfm: true })
md.use({ renderer: { html: ({ text }) => escapeHtml(text) } })

const rendered = computed(() =>
  report.value ? sanitizeUrls(md.parse(report.value.content, { async: false }) as string) : '',
)

async function loadList() {
  listLoading.value = true
  listError.value = null
  try {
    const { items: rows } = await api<{ items: ListItem[] }>('/api/admin/analyses')
    items.value = rows
    if (!selected.value && rows.length) await select(rows[0]!.name)
  } catch (e) {
    listError.value = e instanceof Error ? e.message : 'Failed to load reports.'
  } finally {
    listLoading.value = false
  }
}

async function select(name: string) {
  selected.value = name
  reportLoading.value = true
  reportError.value = null
  report.value = null
  try {
    report.value = await api<ReportPayload>(
      `/api/admin/analyses/${encodeURIComponent(name)}`,
    )
  } catch (e) {
    reportError.value = e instanceof Error ? e.message : 'Failed to load report.'
  } finally {
    reportLoading.value = false
  }
}

await loadList()

function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(2)} MB`
}
function fmtWhen(iso: string) {
  const d = new Date(iso)
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}
</script>

<template>
  <div class="pt-6 pb-12">
    <div class="flex items-start justify-between gap-4 mb-6">
      <div>
        <div class="text-[11px] uppercase tracking-mono font-mono text-mute mb-1">Admin</div>
        <h1 class="font-display font-bold text-3xl">Training analyses</h1>
        <p class="text-[12px] text-mute mt-1">
          Reports saved to <code class="font-mono text-[11px]">tmp/analyses/</code> by the
          <code class="font-mono text-[11px]">/analyze-training</code> skill.
        </p>
      </div>
      <button
        type="button"
        class="px-3 py-1.5 text-[12px] font-mono rounded-[10px] border border-line bg-card text-mute hover:text-ink transition"
        :disabled="listLoading"
        @click="loadList"
      >
        {{ listLoading ? 'Refreshing…' : 'Refresh' }}
      </button>
    </div>

    <div v-if="listError" class="card-tight p-4 text-warn text-sm mb-6">{{ listError }}</div>

    <div class="grid md:grid-cols-[280px_1fr] gap-6">
      <!-- List -->
      <aside class="card p-3 self-start max-h-[calc(100dvh-12rem)] overflow-y-auto">
        <div class="text-[11px] uppercase tracking-mono font-mono text-mute px-2 py-2">
          {{ items.length }} report{{ items.length === 1 ? '' : 's' }}
        </div>
        <div v-if="!items.length && !listLoading" class="px-2 py-3 text-[12px] text-mute">
          No reports yet. Run the <code class="font-mono">/analyze-training</code> skill to
          generate one.
        </div>
        <ul class="space-y-1">
          <li v-for="item in items" :key="item.name">
            <button
              type="button"
              class="w-full text-left px-2.5 py-2 rounded-[10px] transition border"
              :class="
                selected === item.name
                  ? 'bg-accent text-white border-accent'
                  : 'border-transparent hover:bg-line/40'
              "
              @click="select(item.name)"
            >
              <div class="font-mono text-[11px] truncate">{{ item.name }}</div>
              <div
                class="text-[11px] font-mono mt-0.5"
                :class="selected === item.name ? 'text-white/70' : 'text-mute'"
              >
                {{ fmtWhen(item.mtime) }} · {{ fmtBytes(item.size) }}
              </div>
            </button>
          </li>
        </ul>
      </aside>

      <!-- Viewer -->
      <section class="card p-6 md:p-8 min-h-[60dvh] min-w-0">
        <div v-if="reportError" class="text-warn text-sm">{{ reportError }}</div>
        <div v-else-if="reportLoading" class="text-[12px] text-mute font-mono">Loading…</div>
        <div v-else-if="!report" class="text-[12px] text-mute">Select a report from the list.</div>
        <article
          v-else
          class="report-md max-w-none"
          v-html="rendered"
        />
      </section>
    </div>
  </div>
</template>

<style scoped>
.report-md {
  min-width: 0;
  overflow-wrap: anywhere;
}
.report-md :deep(code) {
  overflow-wrap: anywhere;
}
.report-md :deep(h1) {
  font-family: 'Anybody', system-ui, sans-serif;
  font-weight: 700;
  font-variation-settings: 'wdth' 90;
  letter-spacing: -0.02em;
  font-size: 1.9rem;
  line-height: 1.15;
  margin-top: 0;
  margin-bottom: 0.75rem;
}
.report-md :deep(h2) {
  font-family: 'Anybody', system-ui, sans-serif;
  font-weight: 700;
  font-variation-settings: 'wdth' 90;
  letter-spacing: -0.01em;
  font-size: 1.35rem;
  margin-top: 2rem;
  margin-bottom: 0.5rem;
  padding-bottom: 0.4rem;
  border-bottom: 1px solid var(--line);
}
.report-md :deep(h3) {
  font-family: 'Anybody', system-ui, sans-serif;
  font-weight: 700;
  font-variation-settings: 'wdth' 92;
  font-size: 1.05rem;
  margin-top: 1.4rem;
  margin-bottom: 0.4rem;
}
.report-md :deep(p) {
  font-size: 0.92rem;
  line-height: 1.55;
  color: var(--ink-2);
  margin: 0.6rem 0;
}
.report-md :deep(strong) {
  color: var(--ink);
}
.report-md :deep(ul),
.report-md :deep(ol) {
  font-size: 0.92rem;
  line-height: 1.55;
  color: var(--ink-2);
  padding-left: 1.2rem;
  margin: 0.5rem 0 0.8rem;
}
.report-md :deep(ul) {
  list-style: disc;
}
.report-md :deep(ol) {
  list-style: decimal;
}
.report-md :deep(li) {
  margin: 0.2rem 0;
}
.report-md :deep(li::marker) {
  color: var(--mute-2);
}
.report-md :deep(code) {
  font-family: 'JetBrains Mono', ui-monospace, monospace;
  font-size: 0.82em;
  background: var(--bg);
  padding: 0.05em 0.35em;
  border-radius: 4px;
  border: 1px solid var(--line);
}
.report-md :deep(pre) {
  background: var(--bg);
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 0.9rem 1rem;
  overflow-x: auto;
  font-size: 0.82rem;
  line-height: 1.5;
}
.report-md :deep(pre code) {
  background: transparent;
  border: 0;
  padding: 0;
  font-size: inherit;
}
.report-md :deep(table) {
  display: block;
  width: max-content;
  max-width: 100%;
  overflow-x: auto;
  border-collapse: collapse;
  margin: 0.8rem 0;
  font-size: 0.82rem;
  font-family: 'JetBrains Mono', ui-monospace, monospace;
}
.report-md :deep(thead) {
  background: var(--bg);
}
.report-md :deep(th) {
  text-align: left;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  font-size: 0.68rem;
  color: var(--mute);
  padding: 0.55rem 0.7rem;
  border-bottom: 1px solid var(--line);
}
.report-md :deep(td) {
  padding: 0.5rem 0.7rem;
  border-bottom: 1px solid var(--line);
  vertical-align: top;
}
.report-md :deep(tbody tr:last-child td) {
  border-bottom: 0;
}
.report-md :deep(blockquote) {
  border-left: 3px solid var(--accent);
  padding: 0.25rem 0 0.25rem 0.9rem;
  margin: 0.8rem 0;
  color: var(--mute);
}
.report-md :deep(hr) {
  border: 0;
  border-top: 1px solid var(--line);
  margin: 1.8rem 0;
}
.report-md :deep(a) {
  color: var(--accent);
  text-decoration: underline;
  text-underline-offset: 2px;
}
</style>

/**
 * Client-side PNG export of a rendered slide or summary card. The node is laid
 * out at its natural size (1080 wide) off-screen, so the image is pixel-exact
 * whatever the screen is. Colours are the resolved CSS variables of the current
 * theme, and web fonts are embedded by html-to-image.
 */

export type ExportSpec = { kind: 'slide'; index: number } | { kind: 'summary'; format: 'square' | 'story' }

export async function renderPng(node: HTMLElement, width: number, height: number): Promise<Blob> {
  const { toBlob } = await import('html-to-image')
  await document.fonts.ready
  const opts = { width, height, pixelRatio: 1, cacheBust: true, style: { transform: 'none', left: '0', top: '0' } }
  // Safari draws web fonts and images only on the second pass.
  const safari = /Safari/.test(navigator.userAgent) && !/Chrome|Chromium|Android/.test(navigator.userAgent)
  if (safari) await toBlob(node, opts)
  const blob = await toBlob(node, opts)
  if (!blob) throw new Error('Could not render the image')
  return blob
}

/** Share the PNG with the native sheet when the browser supports files, else download it. */
export async function shareOrDownload(blob: Blob, filename: string, title: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = new File([blob], filename, { type: 'image/png' })
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean }
  if (nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title })
      return 'shared'
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled'
    }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return 'downloaded'
}

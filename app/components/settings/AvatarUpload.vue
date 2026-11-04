<script setup lang="ts">
/**
 * Profile picture picker. The image is centre-cropped and re-encoded in the
 * browser to a 160 px WebP (≈3–8 KB) before upload, so storage stays tiny.
 */
const user = useCurrentUser()
const input = ref<HTMLInputElement | null>(null)
const busy = ref(false)
const error = ref<string | null>(null)
const SIZE = 160

async function toSmallWebp(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file)
  const side = Math.min(bitmap.width, bitmap.height)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIZE
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, SIZE, SIZE)
  bitmap.close()
  for (const q of [0.62, 0.45, 0.3]) {
    const url = canvas.toDataURL('image/webp', q)
    const type = url.startsWith('data:image/webp') ? 'webp' : 'other'
    // Safari encodes WebP as PNG; fall back to JPEG there.
    const out = type === 'webp' ? url : canvas.toDataURL('image/jpeg', q)
    if (out.length < 24_000) return out
  }
  throw new Error('Could not shrink that picture enough.')
}

async function save(image: string | null) {
  const res = await $fetch<{ image: string | null }>('/api/account/avatar', { method: 'PUT', body: { image } })
  if (user.value) user.value = { ...user.value, image: res.image }
}

async function onPick(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0]
  ;(e.target as HTMLInputElement).value = ''
  if (!file) return
  error.value = null
  busy.value = true
  try {
    if (!file.type.startsWith('image/')) throw new Error('Pick an image file.')
    await save(await toSmallWebp(file))
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Upload failed.'
  } finally {
    busy.value = false
  }
}

async function remove() {
  busy.value = true
  error.value = null
  try {
    await save(null)
  } catch {
    error.value = 'Could not remove the picture.'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section class="card-tight px-4 py-4 mb-6 flex items-center gap-4" aria-labelledby="avatar-heading">
    <UiUserAvatar :size="64" />
    <div class="min-w-0">
      <h2 id="avatar-heading" class="text-[14px] font-medium">Profile picture</h2>
      <p class="text-[12px] text-mute mt-0.5">Shrunk to about 5 KB on your device before it is saved.</p>
      <div class="mt-2.5 flex flex-wrap gap-2">
        <button
          type="button"
          :disabled="busy"
          class="px-3.5 py-1.5 rounded-full text-[12px] font-medium bg-ink text-bg disabled:opacity-50"
          @click="input?.click()"
        >
          {{ busy ? 'Saving…' : user?.image ? 'Change' : 'Upload' }}
        </button>
        <button
          v-if="user?.image"
          type="button"
          :disabled="busy"
          class="px-3.5 py-1.5 rounded-full text-[12px] text-mute border border-line hover:text-ink disabled:opacity-50"
          @click="remove"
        >
          Remove
        </button>
      </div>
      <p v-if="error" class="text-[12px] text-warn font-mono mt-2">{{ error }}</p>
    </div>
    <input ref="input" type="file" accept="image/*" class="hidden" @change="onPick" />
  </section>
</template>

<script setup lang="ts">
import { wrappedYear } from '~/components/wrapped/format'

definePageMeta({ middleware: 'auth', layout: false })
await navigateTo(`/wrapped/${wrappedYear(localTodayIso())}`, { replace: true })
</script>

<template>
  <div class="min-h-dvh bg-bg" />
</template>

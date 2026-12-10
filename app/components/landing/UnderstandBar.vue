<script setup lang="ts">
/** The landing header for the "understand your training" options: wordmark, sign in, request access. */
withDefaults(defineProps<{ overlay?: boolean }>(), { overlay: true })
</script>

<template>
  <header class="ub" :class="{ overlay }">
    <NuxtLink to="/welcome" class="ub-logo"><i />TriPlan</NuxtLink>
    <nav>
      <NuxtLink to="/login">Sign in</NuxtLink>
      <NuxtLink to="/register" class="ub-btn">Request access</NuxtLink>
    </nav>
  </header>
</template>

<style scoped>
.ub {
  z-index: 5;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 22px clamp(16px, 4vw, 48px);
  color: var(--ap-ink);
}
.ub.overlay {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
}
.ub-logo {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-family: var(--display, 'Sora'), sans-serif;
  font-weight: 600;
  font-size: 22px;
  letter-spacing: -0.02em;
}
.ub-logo i {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: var(--hi, var(--ap-pos));
  box-shadow: 0 0 16px var(--hi, var(--ap-pos));
}
nav {
  display: flex;
  align-items: center;
  gap: 18px;
  font-size: 14px;
}
.ub-btn {
  padding: 8px 16px;
  border-radius: 99px;
  background: var(--ap-ink);
  color: var(--ap-bg);
  font-weight: 600;
  font-size: 13px;
}
nav a:focus-visible,
.ub-logo:focus-visible {
  outline: 2px solid var(--hi, var(--ap-pos));
  outline-offset: 3px;
}
@media (max-width: 560px) {
  nav a:not(.ub-btn) {
    display: none;
  }
}
</style>

<script setup lang="ts">
/** Closing call to action and footer for the landing options. Themed through --ap-*, --hi, --display. */
withDefaults(defineProps<{ title?: string; em?: string; line?: string }>(), {
  title: 'See what your training',
  em: 'is really doing.',
  line: 'Connect your Garmin or intervals.icu. Your history comes with you. Free during the beta.',
})
</script>

<template>
  <div>
    <section class="le">
      <h2>{{ title }} <em>{{ em }}</em></h2>
      <p>{{ line }}</p>
      <NuxtLink to="/register" class="le-btn">Request access</NuxtLink>
    </section>
    <footer class="lf">
      <span>© TriPlan</span>
      <nav><NuxtLink to="/learn">Learn</NuxtLink><NuxtLink to="/privacy">Privacy</NuxtLink><NuxtLink to="/terms">Terms</NuxtLink><NuxtLink to="/legal">Legal</NuxtLink></nav>
    </footer>
  </div>
</template>

<style scoped>
.le {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 20px;
  padding: 170px 16px 150px;
  text-align: center;
  color: var(--ap-ink);
}
h2 {
  max-width: 900px;
  margin: 0;
  font-family: var(--display, 'Sora'), sans-serif;
  font-weight: 600;
  font-size: clamp(36px, 5vw, 72px);
  line-height: 1.02;
  letter-spacing: -0.04em;
  text-wrap: balance;
}
h2 em {
  display: block;
  font-style: normal;
  font-weight: 400;
  color: var(--hi, var(--ap-pos));
}
p {
  max-width: 520px;
  margin: 0 0 12px;
  font-size: 17px;
  line-height: 1.6;
  color: var(--ap-ink2);
}
.le-btn {
  padding: 15px 28px;
  border-radius: 99px;
  background: var(--ap-ink);
  color: var(--ap-bg);
  font-weight: 600;
  font-size: 16px;
}
.le-btn:focus-visible {
  outline: 2px solid var(--hi, var(--ap-pos));
  outline-offset: 3px;
}
.lf {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  padding: 26px clamp(16px, 4vw, 48px);
  border-top: 1px solid var(--ap-line);
  font-size: 13px;
  color: var(--ap-mute);
}
.lf nav {
  display: flex;
  gap: 18px;
}
@media (max-width: 560px) {
  .le {
    padding: 110px 16px 100px;
  }
}
</style>

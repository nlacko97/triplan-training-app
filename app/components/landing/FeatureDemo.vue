<script setup lang="ts">
/**
 * The live demo for one catalogue feature (`utils/landing-features.ts`),
 * picked by its `demo` key. Used by the feature index and goals pages.
 */
import type { FeatureDemo } from '~/utils/landing-features'
import { RECORDS } from '~/utils/landing-app'
defineProps<{ demo: FeatureDemo; compact?: boolean }>()
</script>

<template>
  <div class="lfd" :class="[`d-${demo}`, { compact }]">
    <LandingAppRace v-if="demo === 'race'" />
    <LandingAppWeek v-else-if="demo === 'week'" event="travel" ghosts :rows-below="560" />
    <LandingAppMonth v-else-if="demo === 'month'" />
    <LandingAppSunday v-else-if="demo === 'sunday'" />
    <LandingAppChat v-else-if="demo === 'chat'" event="travel" />
    <LandingAppToday v-else-if="demo === 'today'" strained :stack="compact" />
    <LandingAppProposal v-else-if="demo === 'proposal'" />
    <LandingAppNotebook v-else-if="demo === 'notebook'" writing :count="1" />
    <div v-else-if="demo === 'ring'" class="lfd-ring"><LandingAppRing strained :size="190" /></div>
    <LandingAppHrv v-else-if="demo === 'hrv'" />
    <LandingAppSleep v-else-if="demo === 'sleep'" />
    <LandingAppDebrief v-else-if="demo === 'debrief'" />
    <LandingAppTelemetry v-else-if="demo === 'telemetry'" :compact="compact" />
    <LandingAppPlanActual v-else-if="demo === 'planactual'" />
    <LandingAppZones v-else-if="demo === 'zones'" />
    <LandingAppGhost v-else-if="demo === 'ghost'" />
    <LandingAppBuilder v-else-if="demo === 'builder'" />
    <div v-else-if="demo === 'watch'" class="lfd-ring"><LandingAppWatch :size="230" :speed="50" /></div>
    <LandingAppFitness v-else-if="demo === 'fitness'" />
    <LandingAppRecord v-else-if="demo === 'record'" :rec="RECORDS[1]!" />
    <LandingAppForm v-else-if="demo === 'form'" />
    <LandingAppRacePlan v-else-if="demo === 'raceplan'" />
    <LandingAppFriends v-else-if="demo === 'friends'" :count="2" />
    <LandingAppShared v-else-if="demo === 'shared'" />
    <LandingAppPulse v-else-if="demo === 'pulse'" />
    <div v-else-if="demo === 'wrapped'" class="lfd-ring"><LandingAppWrapped :width="230" /></div>
  </div>
</template>

<style scoped>
.lfd {
  min-width: 0;
}
.lfd-ring {
  display: grid;
  place-items: center;
  padding: 24px;
  border-radius: 22px;
  background: var(--ap-card);
  border: 1px solid var(--ap-line);
}
</style>

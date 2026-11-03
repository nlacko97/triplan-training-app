<script setup lang="ts">
import { COMPANY, LEGAL_UPDATED, PROCESSORS, SOURCES } from '~/utils/legal'

definePageMeta({ layout: 'public' })
useHead({ title: 'Privacy policy · TriPlan' })
</script>

<template>
  <LegalDoc title="Privacy policy" :updated="LEGAL_UPDATED">
    <p>
      TriPlan is an AI-coached triathlon training app. To coach you it needs your training and health data, so this page explains plainly what we
      collect, why, who else touches it, and how you get it back or delete it.
    </p>

    <h2>Who we are</h2>
    <p>
      The controller of your personal data is {{ COMPANY.name }}, {{ COMPANY.address }}, {{ COMPANY.country }} (trade register
      {{ COMPANY.registration }}, fiscal code {{ COMPANY.taxId }}). For anything about your data, write to
      <a :href="`mailto:${COMPANY.privacyEmail}`">{{ COMPANY.privacyEmail }}</a>.
    </p>

    <h2>What we collect</h2>
    <ul>
      <li><strong>Account:</strong> your name, email address and either a password (stored only as a hash) or your Google sign-in.</li>
      <li v-for="s in SOURCES" :key="s.name"><strong>From {{ s.name }}</strong>, only if you connect it: {{ s.data }}.</li>
      <li>
        <strong>What you enter:</strong> profile, fitness thresholds, races, training plans, check-ins, how a session felt, messages to the coach,
        and the coach's notebook about you.
      </li>
      <li><strong>Technical:</strong> a session cookie that keeps you signed in, and server logs (IP address, time, request) kept for security.</li>
    </ul>
    <p>
      Heart rate, heart-rate variability, sleep and similar measurements are health data. We process them only because you ask us to, by connecting
      a service or entering them, and only to coach you.
    </p>

    <h2>Why we use it, and on what legal basis</h2>
    <ul>
      <li><strong>To run the service you signed up for</strong> (contract, GDPR Art. 6(1)(b)): syncing your activities, computing load and fitness, building plans, answering your coach questions, sending workouts to your watch.</li>
      <li><strong>Health data</strong> (your explicit consent, Art. 9(2)(a)), given when you connect a source or enter the data. You withdraw it by disconnecting the source or deleting your account.</li>
      <li><strong>Security and abuse prevention</strong> (legitimate interest, Art. 6(1)(f)): server logs, rate limits, AI spending caps.</li>
      <li><strong>Account emails</strong> (contract): verification and password reset. We send no marketing.</li>
    </ul>

    <h2>How the AI coach uses your data</h2>
    <p>
      When you ask the coach something, or a session is debriefed, or a week is drafted, the app sends OpenAI the question and the parts of your data
      needed to answer it (for example that session's laps, your recent recovery, your notes). Under OpenAI's API terms this data is not used to train
      their models. We do not train any AI model on your data, and data from Garmin is never used for model training. AI answers can be wrong; they are
      coaching suggestions, not medical advice.
    </p>

    <h2>Who else processes it</h2>
    <p>We share data only with the providers that run TriPlan for us, under data-processing agreements:</p>
    <table>
      <thead>
        <tr><th>Provider</th><th>Purpose</th><th>Location</th></tr>
      </thead>
      <tbody>
        <tr v-for="p in PROCESSORS" :key="p.name">
          <td>{{ p.name }}</td>
          <td>{{ p.purpose }}</td>
          <td>{{ p.location }}</td>
        </tr>
      </tbody>
    </table>
    <p>We do not sell your data, show ads, or share it with anyone else unless the law requires it.</p>

    <h2>How long we keep it</h2>
    <ul>
      <li>Your data stays while your account exists.</li>
      <li>When you delete your account, everything is deleted from the live database immediately. Backups roll over and are gone within 30 days.</li>
      <li>Server logs are kept for at most 30 days.</li>
    </ul>

    <h2>Your rights</h2>
    <p>
      You can access, correct, export or delete your data, restrict or object to processing, and withdraw consent at any time. Most of this is
      self-service: <strong>Settings → Profile</strong> has "Download my data" (a JSON file of everything we hold) and "Delete account".
      For anything else, email <a :href="`mailto:${COMPANY.privacyEmail}`">{{ COMPANY.privacyEmail }}</a>; we answer within one month.
      You can also complain to the
      <a :href="COMPANY.authority.url" target="_blank" rel="noopener">{{ COMPANY.authority.name }}</a>
      or the authority where you live.
    </p>

    <h2>Cookies</h2>
    <p>We use one essential cookie to keep you signed in. No analytics, advertising or tracking cookies, so there is nothing to consent to.</p>

    <h2>Age</h2>
    <p>TriPlan is for people aged 16 and over.</p>

    <h2>Changes</h2>
    <p>If we change this policy in a way that matters, we will tell you in the app before it applies. The date at the top shows the current version.</p>
  </LegalDoc>
</template>

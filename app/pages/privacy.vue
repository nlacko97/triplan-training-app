<script setup lang="ts">
import { COMPANY, LEGAL_UPDATED, PROCESSORS, SOURCES } from '~/utils/legal'
import { GARMIN_AI_CONSENT_LABEL } from '~~/shared/consent'

definePageMeta({ layout: 'public' })
useHead({ title: 'Privacy policy · TriPlan' })
usePublicSeo({ path: '/privacy' })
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

    <h2 id="ai">AI transparency statement</h2>
    <p>
      TriPlan's coaching is written by AI. This section says what the AI does with your data, so you can decide whether to allow it.
    </p>
    <ul>
      <li>
        <strong>What it does:</strong> answers your questions in the coach chat, writes a short debrief after each session, drafts training plans
        and weeks (including the Sunday re-plan), and writes the story of your Season Wrapped. A plan change only happens after you accept it.
      </li>
      <li>
        <strong>What it reads:</strong> for each request, the app sends OpenAI the question and only the data needed to answer it, for example
        that session's laps, your recent recovery, your plan and your notes. Nothing is sent in bulk.
      </li>
      <li>
        <strong>No training:</strong> we do not train any AI model on your data. Under OpenAI's API terms your data is not used to train their
        models, and OpenAI keeps it for at most 30 days for abuse monitoring.
      </li>
      <li>
        <strong>It can be wrong:</strong> AI answers are coaching suggestions, not medical advice. Numbers in the coach's replies are checked
        against your data before you see them, but check anything that looks off.
      </li>
    </ul>
    <p>
      <strong>Garmin data needs your explicit consent.</strong> If you connect Garmin Connect (or import a Garmin export), the AI reads that
      data only after you tick "{{ GARMIN_AI_CONSENT_LABEL }}", either when you connect or later in
      <strong>Settings → Integrations → Garmin</strong>. Turn the same switch off at any time to withdraw consent: from that moment the coach,
      debriefs, week drafts and Wrapped stop reading your Garmin data, while syncing and showing it in the app carry on. Answers written before
      you withdrew stay until you delete them or your account. If Garmin is your only data source, the AI coach is off while consent is off.
      We record when you gave and withdrew consent. If we change what the AI does with Garmin data, we ask you again.
    </p>
    <p>We update this statement when the law, Garmin's rules or our use of AI change; the date at the top shows the last change.</p>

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

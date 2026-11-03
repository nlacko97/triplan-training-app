<script setup lang="ts">
import { COMPANY } from '~/utils/legal'

definePageMeta({ layout: 'public' })
useHead({ title: 'Company details · TriPlan' })
</script>

<template>
  <LegalDoc title="Company details">
    <p>{{ COMPANY.product }} is published by:</p>
    <table>
      <tbody>
        <tr><th>Company</th><td>{{ COMPANY.name }}</td></tr>
        <tr><th>Registered office</th><td>{{ COMPANY.address }}, {{ COMPANY.country }}</td></tr>
        <tr><th>Trade register</th><td>{{ COMPANY.registration }}</td></tr>
        <tr><th>Fiscal code</th><td>{{ COMPANY.taxId }}</td></tr>
        <tr><th>Contact</th><td><a :href="`mailto:${COMPANY.email}`">{{ COMPANY.email }}</a></td></tr>
        <tr><th>Data protection</th><td><a :href="`mailto:${COMPANY.privacyEmail}`">{{ COMPANY.privacyEmail }}</a></td></tr>
      </tbody>
    </table>
    <p>
      Consumers in the EU can also use the European Commission's
      <a href="https://consumer-redress.ec.europa.eu" target="_blank" rel="noopener">consumer redress portal</a>.
    </p>
  </LegalDoc>
</template>

<script setup lang="ts">
import {onMounted, ref} from 'vue';
import type {OpsBridgeAuth} from '../../../packages/auth-client/src/index';

const props = defineProps<{auth: OpsBridgeAuth}>();
const api = import.meta.env.VITE_API_URL ?? 'http://localhost:8080/api/v1';
const dashboard = import.meta.env.VITE_OPERATIONS_DASHBOARD_URL ?? 'http://localhost:5173';
const catalog: Record<string, {name: string; category: string; color: string}> = {
  stripe: {name: 'Stripe', category: 'Billing', color: '#635bff'},
  whatsapp: {name: 'WhatsApp', category: 'Messaging', color: '#267d49'},
  'whatsapp-cloud': {name: 'WhatsApp Cloud', category: 'Messaging', color: '#267d49'},
  email: {name: 'Email', category: 'Messaging', color: '#3b6980'},
  'google-drive': {name: 'Google Drive', category: 'Documents', color: '#4285f4'},
  'microsoft-graph': {name: 'Microsoft Graph', category: 'Productivity', color: '#ba450c'},
  docusign: {name: 'DocuSign', category: 'E-signature', color: '#82610b'},
  vapi: {name: 'Vapi', category: 'Voice AI', color: '#7656d6'},
  vodex: {name: 'Vodex', category: 'Voice AI', color: '#6f43a8'},
  'linkedin-sandbox': {name: 'LinkedIn sandbox', category: 'Outreach simulator', color: '#2466a8'},
};

interface Connector { id: string; configured: boolean; mode: string }
const connectors = ref<Connector[]>([]);
const loading = ref(true);
const error = ref('');
const notice = ref('');
const openingBilling = ref(false);

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const response = await fetch(`${api}/integrations`, {headers: await props.auth.headers()});
    if (!response.ok) throw new Error('Connector service unavailable');
    const data = await response.json();
    if (!Array.isArray(data.items)) throw new Error('Connector catalog was invalid');
    connectors.value = data.items;
  } catch {
    error.value = 'Could not load the connector catalog. Try refreshing.';
  } finally {
    loading.value = false;
  }
}

async function openBilling() {
  openingBilling.value = true;
  notice.value = '';
  try {
    const response = await fetch(`${api}/billing/checkout`, {
      method: 'POST', headers: {'Content-Type': 'application/json', ...await props.auth.headers()},
      body: JSON.stringify({successUrl: location.href, cancelUrl: location.href}),
    });
    const result = await response.json();
    if (!response.ok || !result.url) throw new Error(result.message || result.error || 'Checkout is unavailable.');
    location.href = result.url;
  } catch (error) {
    notice.value = error instanceof Error ? error.message : 'Billing service is unavailable.';
  } finally {
    openingBilling.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div class="app">
    <aside>
      <h2><i>O</i> opsbridge</h2>
      <a :href="dashboard">Operations overview</a>
      <a class="on" href="/" aria-current="page">Integrations</a>
      <div class="tenant">{{props.auth.displayName}}<br><b>Workspace admin</b></div>
    </aside>
    <main>
      <small>PLATFORM / CONNECTORS</small>
      <h1>Integrations</h1>
      <p class="intro">Connector availability for this workspace.</p>
      <button v-if="props.auth.enabled" class="signout" @click="props.auth.logout()">Sign out</button>
      <div v-if="error" class="notice" role="alert">{{error}} <button @click="load">Refresh catalog</button></div>
      <p v-if="loading" role="status">Loading connectors…</p>
      <p v-if="notice" class="notice" role="status">{{notice}}</p>
      <section v-if="connectors.length">
        <div v-for="connector in connectors" :key="connector.id" class="connector">
          <div class="logo" aria-hidden="true" :style="{'--brand': catalog[connector.id]?.color ?? '#648171'}">{{(catalog[connector.id]?.name ?? connector.id).slice(0, 1)}}</div>
          <div class="info"><b>{{catalog[connector.id]?.name ?? connector.id}}</b><small>{{catalog[connector.id]?.category ?? 'Connector'}} · {{connector.mode}}</small></div>
          <span :class="['status', {ready: connector.configured}]">{{connector.mode === 'simulator only' ? 'Drafts only' : connector.configured ? 'Configured' : 'Needs credentials'}}</span>
          <button v-if="connector.id === 'stripe' && connector.configured" :disabled="openingBilling" @click="openBilling">Open billing</button>
        </div>
      </section>
      <p v-else-if="!error && !loading">No connectors are available.</p>
      <footer>Connectors are configured server-side.</footer>
    </main>
  </div>
</template>

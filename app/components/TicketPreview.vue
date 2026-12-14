<script setup lang="ts">
import QRCode from 'qrcode'
import type { Attendee } from '~/types/conference'

const props = defineProps<{ attendee: Attendee }>()
const qrDataUrl = ref('')

watch(
  () => props.attendee.ticketQrCode,
  async (value) => {
    qrDataUrl.value = await QRCode.toDataURL(value, {
      width: 320,
      margin: 2,
      color: { dark: '#172033', light: '#ffffff' }
    })
  },
  { immediate: true }
)

function printTicket(): void {
  window.print()
}

function downloadTicket(): void {
  if (!qrDataUrl.value) return
  const anchor = document.createElement('a')
  anchor.href = qrDataUrl.value
  anchor.download = `${props.attendee.registrationCode}-qrcode.png`
  anchor.click()
}
</script>

<template>
  <article class="ticket-preview">
    <div class="ticket-heading">
      <p class="eyebrow">年度產業研討會</p>
      <h3>{{ attendee.name }}</h3>
      <p>{{ attendee.companyName || '參加者' }}</p>
    </div>
    <img
      v-if="qrDataUrl"
      :src="qrDataUrl"
      :alt="`${attendee.name} 的報到 QR code`"
      class="qr-image"
    />
    <p class="registration-code">{{ attendee.registrationCode }}</p>
    <p class="ticket-help">報到時請出示此 QR code；若遺失，櫃台可協助補發。</p>
    <div class="ticket-actions">
      <button type="button" @click="downloadTicket">下載 QR 圖片</button>
      <button type="button" class="secondary-action" @click="printTicket">
        列印憑證
      </button>
    </div>
  </article>
</template>

<style scoped>
.ticket-preview {
  margin-top: 14px;
  padding: 18px;
  border: 2px dashed #9ba8bb;
  border-radius: 16px;
  background: #fff;
  text-align: center;
}

.ticket-heading h3,
.ticket-heading p {
  margin: 0;
}

.ticket-heading h3 {
  font-size: 22px;
}

.ticket-heading p {
  margin-top: 5px;
  color: #69738a;
}

.qr-image {
  display: block;
  width: min(100%, 260px);
  height: auto;
  margin: 16px auto 8px;
}

.registration-code {
  margin: 0;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 15px;
  font-weight: 800;
}

.ticket-help {
  margin: 10px 0 0;
  color: #69738a;
  font-size: 13px;
}

.ticket-actions {
  display: flex;
  gap: 8px;
  margin-top: 14px;
}

.ticket-actions button {
  flex: 1;
  min-height: 44px;
  border: 0;
  border-radius: 10px;
  color: #fff;
  background: #1f6f4a;
  font-weight: 800;
}

.ticket-actions .secondary-action {
  color: #24324a;
  background: #edf1f7;
}

@media print {
  .ticket-actions {
    display: none;
  }

  .ticket-preview {
    width: 90mm;
    margin: 0 auto;
  }
}
</style>

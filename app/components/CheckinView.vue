<script setup lang="ts">
import type { Html5Qrcode } from 'html5-qrcode'
import type { Attendee } from '~/types/conference'
import TicketPreview from '~/components/TicketPreview.vue'

type CheckinChannel = 'qr' | 'name' | 'mobile'

const counterId = ref('counter-1')
const checkinCode = ref('')
const searchQuery = ref('')
const searchResults = ref<Attendee[]>([])
const searching = ref(false)
const checkingIn = ref(false)
const checkinMessage = ref('')
const checkinMessageType = ref<'success' | 'duplicate' | 'error' | ''>('')
const qrScanner = shallowRef<Html5Qrcode | null>(null)
const scanning = ref(false)
const scannerError = ref('')
const onSiteForm = reactive({
  name: '',
  companyName: '',
  mobile: '',
  email: ''
})
const registering = ref(false)
const registeredAttendee = ref<Attendee | null>(null)
const ticketAttendee = ref<Attendee | null>(null)
const replacingAttendee = ref<Attendee | null>(null)
const replacementForm = reactive({
  name: '',
  mobile: '',
  email: '',
  reason: ''
})
const replacing = ref(false)
const cancelling = ref(false)

async function searchAttendees(): Promise<void> {
  const query = searchQuery.value.trim()
  if (!query) {
    searchResults.value = []
    return
  }
  searching.value = true
  checkinMessage.value = ''
  checkinMessageType.value = ''
  try {
    const response = await $fetch<{ data: Attendee[] }>(
      `/api/attendees/search?q=${encodeURIComponent(query)}`,
      {}
    )
    searchResults.value = response.data
  } catch (error) {
    searchResults.value = []
    checkinMessage.value =
      error instanceof Error ? error.message : '參加者查詢失敗，請重試。'
    checkinMessageType.value = 'error'
  } finally {
    searching.value = false
  }
}

async function submitCheckin(
  registrationCode: string,
  channel: CheckinChannel
): Promise<void> {
  const code = registrationCode.trim()
  if (!code) return
  checkingIn.value = true
  checkinMessage.value = ''
  checkinMessageType.value = ''
  try {
    const response = await $fetch<{
      data: { attendee: Attendee | null; log: { result: string } }
    }>('/api/checkins', {
      method: 'POST',
      body: {
        registrationCode: code,
        channel,
        counterId: counterId.value.trim() || 'counter-unknown'
      }
    })
    if (response.data.log.result === 'success') {
      checkinMessage.value = `${response.data.attendee?.name ?? '參加者'} 報到成功`
      checkinMessageType.value = 'success'
    } else if (response.data.log.result === 'duplicate') {
      checkinMessage.value = `${response.data.attendee?.name ?? '參加者'} 已完成報到，不可重複報到`
      checkinMessageType.value = 'duplicate'
    }
  } catch (error) {
    const statusCode =
      typeof error === 'object' && error !== null && 'statusCode' in error
        ? error.statusCode
        : null
    checkinMessage.value =
      statusCode === 404
        ? '找不到參加者'
        : error instanceof Error
          ? error.message
          : '報到失敗，請重試'
    checkinMessageType.value = 'error'
  } finally {
    checkingIn.value = false
  }
}

async function registerOnSite(): Promise<void> {
  registering.value = true
  registeredAttendee.value = null
  checkinMessage.value = ''
  checkinMessageType.value = ''
  try {
    const response = await $fetch<{ data: Attendee }>(
      '/api/attendees/on-site',
      {
        method: 'POST',
        body: {
          name: onSiteForm.name,
          companyName: onSiteForm.companyName,
          mobile: onSiteForm.mobile,
          email: onSiteForm.email || null
        }
      }
    )
    registeredAttendee.value = response.data
    checkinCode.value = response.data.registrationCode
    searchQuery.value = response.data.name
    await submitCheckin(response.data.registrationCode, 'name')
    Object.assign(onSiteForm, {
      name: '',
      companyName: '',
      mobile: '',
      email: ''
    })
  } catch (error) {
    checkinMessage.value =
      error instanceof Error ? error.message : '現場報名失敗，請重試。'
    checkinMessageType.value = 'error'
  } finally {
    registering.value = false
  }
}

function beginReplacement(attendee: Attendee): void {
  replacingAttendee.value = attendee
  Object.assign(replacementForm, {
    name: '',
    mobile: '',
    email: '',
    reason: ''
  })
  checkinMessage.value = ''
  checkinMessageType.value = ''
}

async function replaceSelectedAttendee(): Promise<void> {
  const original = replacingAttendee.value
  if (!original) return
  replacing.value = true
  checkinMessage.value = ''
  checkinMessageType.value = ''
  try {
    const response = await $fetch<{
      data: {
        originalAttendee: Attendee
        replacement: Attendee
        replacementRecord: { id: string }
      }
    }>(`/api/attendees/${original.id}/replace`, {
      method: 'POST',
      body: {
        name: replacementForm.name,
        mobile: replacementForm.mobile,
        email: replacementForm.email || null,
        reason: replacementForm.reason || undefined
      }
    })
    checkinCode.value = response.data.replacement.registrationCode
    searchQuery.value = response.data.replacement.name
    searchResults.value = [response.data.replacement]
    await submitCheckin(response.data.replacement.registrationCode, 'name')
    registeredAttendee.value = response.data.replacement
    replacingAttendee.value = null
  } catch (error) {
    checkinMessage.value =
      error instanceof Error ? error.message : '更換參加者失敗，請重試。'
    checkinMessageType.value = 'error'
  } finally {
    replacing.value = false
  }
}

async function cancelRegistration(attendee: Attendee): Promise<void> {
  if (!window.confirm(`確認取消 ${attendee.name} 的報名嗎？此操作無法復原。`)) {
    return
  }

  cancelling.value = true
  checkinMessage.value = ''
  checkinMessageType.value = ''
  try {
    const response = await $fetch<{ data: Attendee }>(
      `/api/attendees/${attendee.id}/cancel`,
      { method: 'POST' }
    )
    searchResults.value = [response.data]
    ticketAttendee.value = null
    checkinMessage.value = `${response.data.name} 的報名已取消`
    checkinMessageType.value = 'success'
  } catch (error) {
    const fetchMessage =
      typeof error === 'object' &&
      error !== null &&
      'data' in error &&
      typeof error.data === 'object' &&
      error.data !== null &&
      'statusMessage' in error.data
        ? String(error.data.statusMessage)
        : null
    checkinMessage.value =
      fetchMessage ||
      (error instanceof Error ? error.message : '取消報名失敗，請重試。')
    checkinMessageType.value = 'error'
  } finally {
    cancelling.value = false
  }
}

async function stopScanner(): Promise<void> {
  if (!qrScanner.value) return
  try {
    await qrScanner.value.stop()
  } catch {
    // Scanner state is handled in the cleanup below.
  } finally {
    qrScanner.value.clear()
    qrScanner.value = null
    scanning.value = false
  }
}

async function startScanner(): Promise<void> {
  scannerError.value = ''
  if (scanning.value) {
    await stopScanner()
    return
  }
  try {
    const { Html5Qrcode } = await import('html5-qrcode')
    const scanner = new Html5Qrcode('checkin-qr-reader')
    qrScanner.value = scanner
    scanning.value = true
    await scanner.start(
      { facingMode: 'environment' },
      { fps: 10, qrbox: { width: 260, height: 260 }, aspectRatio: 1 },
      async (decodedText) => {
        checkinCode.value = decodedText
        await stopScanner()
        await submitCheckin(decodedText, 'qr')
      },
      () => {}
    )
  } catch (error) {
    await stopScanner()
    scannerError.value =
      error instanceof Error
        ? `無法開啟相機：${error.message}`
        : '無法開啟相機，請確認瀏覽器權限。'
  }
}

onBeforeUnmount(stopScanner)
</script>

<template>
  <section class="checkin-panel">
    <header class="topbar">
      <div>
        <p class="eyebrow">工作人員</p>
        <h1>櫃台報到</h1>
      </div>
    </header>

    <div class="staff-settings">
      <label>
        櫃台編號
        <input v-model="counterId" type="text" autocomplete="off" />
      </label>
    </div>

    <form class="code-form" @submit.prevent="submitCheckin(checkinCode, 'qr')">
      <label for="checkin-code">QR code 或報名編號</label>
      <button
        type="button"
        class="scanner-toggle"
        :disabled="checkingIn"
        @click="startScanner"
      >
        {{ scanning ? '關閉相機' : '開啟相機掃描 QR code' }}
      </button>
      <div
        v-show="scanning"
        id="checkin-qr-reader"
        class="qr-reader"
        aria-label="QR code 相機掃描區"
      ></div>
      <p v-if="scannerError" class="scanner-error" role="alert">
        {{ scannerError }}
      </p>
      <div class="code-input-row">
        <input
          id="checkin-code"
          v-model="checkinCode"
          type="text"
          autocomplete="off"
          placeholder="掃描結果或 QR-REG-..."
        />
        <button type="submit" :disabled="checkingIn || !checkinCode.trim()">
          {{ checkingIn ? '處理中' : '報到' }}
        </button>
      </div>
    </form>

    <form class="search-form" @submit.prevent="searchAttendees">
      <label for="search-query">姓名或手機末三碼</label>
      <div class="code-input-row">
        <input
          id="search-query"
          v-model="searchQuery"
          type="search"
          autocomplete="off"
          placeholder="例如：王小明 或 333"
        />
        <button type="submit" :disabled="searching || !searchQuery.trim()">
          {{ searching ? '查詢中' : '查詢' }}
        </button>
      </div>
    </form>

    <p
      v-if="checkinMessage"
      class="checkin-message"
      :class="checkinMessageType"
      role="status"
    >
      {{ checkinMessage }}
    </p>

    <div v-if="searchResults.length" class="attendee-list">
      <article
        v-for="attendee in searchResults"
        :key="attendee.id"
        class="attendee-card"
      >
        <div>
          <h3>{{ attendee.name }}</h3>
          <p>{{ attendee.companyName }}</p>
          <p>{{ attendee.mobile }} · {{ attendee.registrationCode }}</p>
        </div>
        <div class="attendee-actions">
          <button
            type="button"
            :disabled="checkingIn"
            @click="
              submitCheckin(
                attendee.registrationCode,
                /^\d{3}$/.test(searchQuery) ? 'mobile' : 'name'
              )
            "
          >
            報到
          </button>
          <button
            type="button"
            class="secondary-action"
            :disabled="attendee.status !== 'registered'"
            @click="beginReplacement(attendee)"
          >
            更換人員
          </button>
          <button
            type="button"
            class="danger-action"
            :disabled="
              cancelling ||
              attendee.status !== 'registered' ||
              attendee.checkinAt !== null
            "
            @click="cancelRegistration(attendee)"
          >
            取消報名
          </button>
          <button
            type="button"
            class="secondary-action"
            @click="ticketAttendee = attendee"
          >
            補發憑證
          </button>
        </div>
      </article>
    </div>
    <p v-else-if="searchQuery.trim() && !searching" class="empty-search">
      沒有符合的參加者。
    </p>

    <section v-if="replacingAttendee" class="replacement-section">
      <div class="section-heading">
        <p class="eyebrow">同公司更換參加者</p>
        <h2>更換 {{ replacingAttendee.name }}</h2>
      </div>
      <p class="replacement-note">
        公司維持為 {{ replacingAttendee.companyName || '未填公司名稱' }}，
        原報名資料與換人紀錄會保留。
      </p>
      <form class="onsite-form" @submit.prevent="replaceSelectedAttendee">
        <label>
          新參加者姓名
          <input
            v-model="replacementForm.name"
            type="text"
            autocomplete="name"
            required
          />
        </label>
        <label>
          手機
          <input
            v-model="replacementForm.mobile"
            type="tel"
            inputmode="tel"
            autocomplete="tel"
            required
          />
        </label>
        <label>
          Email（選填）
          <input
            v-model="replacementForm.email"
            type="email"
            autocomplete="email"
          />
        </label>
        <label>
          更換原因（選填）
          <input v-model="replacementForm.reason" type="text" />
        </label>
        <div class="form-actions">
          <button type="submit" :disabled="replacing">
            {{ replacing ? '處理中' : '確認更換並報到' }}
          </button>
          <button
            type="button"
            class="secondary-action"
            :disabled="replacing"
            @click="replacingAttendee = null"
          >
            取消
          </button>
        </div>
      </form>
    </section>

    <section class="onsite-section">
      <div class="section-heading">
        <div>
          <p class="eyebrow">找不到報名資料時</p>
          <h2>現場臨時報名</h2>
        </div>
      </div>
      <form class="onsite-form" @submit.prevent="registerOnSite">
        <label>
          姓名
          <input
            v-model="onSiteForm.name"
            type="text"
            autocomplete="name"
            required
          />
        </label>
        <label>
          公司名稱（選填）
          <input
            v-model="onSiteForm.companyName"
            type="text"
            autocomplete="organization"
          />
        </label>
        <label>
          手機
          <input
            v-model="onSiteForm.mobile"
            type="tel"
            inputmode="tel"
            autocomplete="tel"
            required
          />
        </label>
        <label>
          Email（選填）
          <input v-model="onSiteForm.email" type="email" autocomplete="email" />
        </label>
        <button type="submit" :disabled="registering">
          {{ registering ? '建立中' : '建立並完成報到' }}
        </button>
      </form>
      <article v-if="registeredAttendee" class="registration-result">
        <p class="eyebrow">臨時報名已建立</p>
        <h3>{{ registeredAttendee.name }}</h3>
        <p>{{ registeredAttendee.companyName || '未填公司名稱' }}</p>
        <p>報名編號：{{ registeredAttendee.registrationCode }}</p>
        <p>QR 內容：{{ registeredAttendee.ticketQrCode }}</p>
        <button type="button" @click="ticketAttendee = registeredAttendee">
          產生報到憑證
        </button>
      </article>
      <TicketPreview v-if="ticketAttendee" :attendee="ticketAttendee" />
    </section>
  </section>
</template>

<style scoped>
.checkin-panel {
  min-height: 70vh;
}

.staff-settings {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  gap: 8px;
  margin-bottom: 14px;
}

.staff-settings label,
.code-form label,
.search-form label,
.onsite-form label {
  display: flex;
  flex-direction: column;
  gap: 6px;
  color: #69738a;
  font-size: 13px;
  font-weight: 700;
}

.staff-settings input,
.staff-settings select,
.code-input-row input,
.onsite-form input {
  width: 100%;
  min-height: 44px;
  padding: 10px 12px;
  border: 1px solid #ccd3df;
  border-radius: 10px;
  color: #172033;
  background: #fff;
  font: inherit;
  font-size: 16px;
}

.code-form,
.search-form {
  margin-top: 12px;
}

.scanner-toggle {
  width: 100%;
  min-height: 44px;
  margin: 8px 0;
  border: 1px solid #1f6f4a;
  border-radius: 10px;
  color: #1f6f4a;
  background: #fff;
  font-weight: 800;
}

.qr-reader {
  overflow: hidden;
  width: 100%;
  max-width: 320px;
  margin: 8px auto 12px;
  border: 2px solid #1f6f4a;
  border-radius: 14px;
  background: #172033;
}

.scanner-error {
  margin: 8px 0;
  color: #8f1d2c;
  font-size: 13px;
  font-weight: 700;
}

.code-input-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 8px;
  margin-top: 6px;
}

.code-input-row button,
.attendee-card button,
.onsite-form button {
  min-height: 44px;
  padding: 10px 14px;
  border: 0;
  border-radius: 10px;
  color: #fff;
  background: #1f6f4a;
  font-weight: 800;
}

button:disabled {
  opacity: 0.55;
}

.checkin-message {
  margin: 14px 0 0;
  padding: 14px;
  border-radius: 12px;
  font-weight: 800;
}

.checkin-message.success {
  color: #155d3b;
  background: #daf4e5;
}

.checkin-message.duplicate {
  color: #805400;
  background: #fff1c7;
}

.checkin-message.error {
  color: #8f1d2c;
  background: #ffe2e5;
}

.attendee-list {
  display: grid;
  gap: 8px;
  margin-top: 14px;
}

.attendee-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px;
  border: 1px solid #e2e6ed;
  border-radius: 14px;
  background: #fff;
}

.attendee-card h3,
.attendee-card p {
  margin: 0;
}

.attendee-card h3 {
  font-size: 16px;
}

.attendee-card p {
  margin-top: 4px;
  color: #69738a;
  font-size: 13px;
}

.attendee-actions,
.form-actions {
  display: flex;
  gap: 8px;
}

.attendee-actions {
  flex-direction: column;
}

.secondary-action {
  color: #24324a !important;
  background: #edf1f7 !important;
}

.danger-action {
  color: #8f1d2c !important;
  background: #ffe2e5 !important;
}

.empty-search {
  margin: 14px 0;
  color: #69738a;
  text-align: center;
}

.replacement-section,
.onsite-section {
  margin-top: 28px;
}

.onsite-section {
  padding-top: 22px;
  border-top: 1px solid #dbe1eb;
}

.section-heading h2 {
  margin: 0;
  font-size: 22px;
}

.replacement-note {
  margin: 8px 0 0;
  color: #69738a;
  font-size: 14px;
  line-height: 1.5;
}

.onsite-form {
  display: grid;
  gap: 12px;
  margin-top: 14px;
  padding: 14px;
  border: 1px solid #e2e6ed;
  border-radius: 14px;
  background: #fff;
}

.form-actions button {
  flex: 1;
}

.registration-result {
  margin-top: 12px;
  padding: 14px;
  border: 1px solid #acd9bf;
  border-radius: 14px;
  color: #155d3b;
  background: #edf9f2;
}

.registration-result h3,
.registration-result p {
  margin: 0;
}

.registration-result p:not(:first-child) {
  margin-top: 6px;
}

.registration-result button {
  min-height: 42px;
  margin-top: 12px;
  padding: 9px 12px;
  border: 0;
  border-radius: 10px;
  color: #fff;
  background: #1f6f4a;
  font-weight: 800;
}

@media (max-width: 420px) {
  .staff-settings {
    grid-template-columns: 1fr;
  }
}
</style>

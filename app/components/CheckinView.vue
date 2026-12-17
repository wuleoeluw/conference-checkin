<script setup lang="ts">
import { onBeforeUnmount } from 'vue'
import TicketPreview from '~/components/TicketPreview.vue'
import QrScanner from '~/components/QrScanner.vue'
import { useCheckin } from '~/composables/useCheckin'

const props = defineProps<{
  counterId: string
}>()

const {
  counterId,
  checkinCode,
  searchQuery,
  searchResults,
  searching,
  checkingIn,
  checkinMessage,
  checkinMessageType,
  onSiteForm,
  registering,
  registeredAttendee,
  ticketAttendee,
  replacingAttendee,
  replacementForm,
  replacing,
  cancelling,
  queuedCheckins,
  pendingCheckinCount,
  syncingQueue,
  offlineSearchResults,
  usingOfflineSearch,
  offlineAttendeeCache,
  syncingAttendeeCache,
  attendeeCacheError,
  loadQueue,
  loadOfflineAttendeeCache,
  syncOfflineAttendeeCache,
  syncQueuedCheckins,
  acknowledgeQueuedCheckin,
  searchAttendees,
  submitCheckin,
  registerOnSite,
  beginReplacement,
  replaceSelectedAttendee,
  cancelRegistration
} = useCheckin(props.counterId)

function queueStatusLabel(status: string): string {
  const labels: Record<string, string> = {
    pending: '待同步／未確認',
    syncing: '正在確認',
    success: '伺服器確認成功',
    duplicate: '已由先前操作報到',
    invalid: '無效票券',
    error: '同步失敗／待重試'
  }
  return labels[status] ?? '狀態未知'
}

function formatQueueTime(value: string | null): string {
  return value ? new Date(value).toLocaleString() : '尚未嘗試'
}

function handleOnline(): void {
  void syncQueuedCheckins()
  void syncOfflineAttendeeCache()
}

function handleOffline(): void {
  loadOfflineAttendeeCache()
}

function closeReplacementModal(): void {
  replacingAttendee.value = null
}

function closeTicketModal(): void {
  ticketAttendee.value = null
}

function handleKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return
  if (ticketAttendee.value) {
    closeTicketModal()
    return
  }
  if (replacingAttendee.value) {
    closeReplacementModal()
  }
}

onMounted(() => {
  loadQueue()
  loadOfflineAttendeeCache()
  void syncOfflineAttendeeCache()
  void syncQueuedCheckins()
  window.addEventListener('online', handleOnline)
  window.addEventListener('offline', handleOffline)
  window.addEventListener('keydown', handleKeydown)
})
onBeforeUnmount(() => {
  window.removeEventListener('online', handleOnline)
  window.removeEventListener('offline', handleOffline)
  window.removeEventListener('keydown', handleKeydown)
})
</script>

<template>
  <section class="checkin-panel">
    <header class="topbar">
      <div>
        <h1>櫃台報到</h1>
      </div>
    </header>

    <div class="staff-settings">
      <label>
        櫃台編號
        <input :value="counterId" type="text" readonly />
      </label>
    </div>

    <section class="attendee-cache" aria-label="離線名單快取">
      <div>
        <strong>離線名單</strong>
        <p v-if="offlineAttendeeCache">
          最後同步：{{ formatQueueTime(offlineAttendeeCache.syncedAt) }}。
          快取報到狀態不是即時狀態，離線報到須等伺服器核對。
        </p>
        <p v-else>尚無可用名單快取；請先保持連線並同步，才能離線查詢。</p>
        <p v-if="attendeeCacheError" class="cache-error" role="status">
          {{ attendeeCacheError }}
        </p>
      </div>
      <button
        type="button"
        :disabled="syncingAttendeeCache"
        @click="syncOfflineAttendeeCache()"
      >
        {{ syncingAttendeeCache ? '同步名單中' : '同步離線名單' }}
      </button>
    </section>

    <section
      v-if="queuedCheckins.length"
      class="offline-queue"
      aria-label="離線報到待確認清單"
    >
      <div class="offline-queue-heading">
        <div>
          <strong>離線報到結果（此裝置）</strong>
          <p role="status">
            {{ pendingCheckinCount }} 筆尚待同步或重試；
            {{ queuedCheckins.length - pendingCheckinCount }}
            筆已有伺服器結果待確認。
            暫存不代表報到成功，未確認成功前請勿交付正式識別證。
          </p>
        </div>
        <button
          type="button"
          :disabled="syncingQueue || !pendingCheckinCount"
          @click="syncQueuedCheckins()"
        >
          {{ syncingQueue ? '正在核對' : '同步待處理項目' }}
        </button>
      </div>
      <ul class="offline-queue-list">
        <li
          v-for="item in queuedCheckins"
          :key="item.id"
          class="offline-queue-item"
          :class="item.status"
        >
          <div class="queue-item-details">
            <strong>{{ item.registrationCode }}</strong>
            <span>{{ queueStatusLabel(item.status) }}</span>
            <p>{{ item.lastResultMessage }}</p>
            <small>
              櫃台 {{ item.counterId }} · 暫存
              {{ formatQueueTime(item.queuedAt) }} · 嘗試 {{ item.attempts }} 次
              · 最近同步
              {{ formatQueueTime(item.lastAttemptAt) }}
              <template v-if="item.lastLogId">
                · 稽核紀錄 {{ item.lastLogId }}
              </template>
            </small>
          </div>
          <button
            v-if="item.status === 'error'"
            type="button"
            :disabled="syncingQueue"
            @click="syncQueuedCheckins(item.id)"
          >
            重試此筆
          </button>
          <button
            v-else-if="
              ['success', 'duplicate', 'invalid'].includes(item.status)
            "
            type="button"
            class="secondary-action"
            @click="acknowledgeQueuedCheckin(item.id)"
          >
            確認結果並移除
          </button>
        </li>
      </ul>
    </section>

    <Transition name="checkin-message">
      <p
        v-if="checkinMessage"
        class="checkin-message"
        :class="checkinMessageType"
        role="status"
      >
        {{ checkinMessage }}
      </p>
    </Transition>

    <section class="primary-flow">
      <div class="section-heading">
        <p class="eyebrow">主要流程</p>
        <h2>QR / 報名編號</h2>
      </div>
      <form
        class="code-form"
        @submit.prevent="submitCheckin(checkinCode, 'qr')"
      >
        <label for="checkin-code">QR code 或報名編號</label>
        <QrScanner
          :disabled="checkingIn"
          @scanned="
            (code) => {
              checkinCode = code
              submitCheckin(code, 'qr')
            }
          "
        />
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
    </section>

    <section class="fallback-flow">
      <details>
        <summary>姓名 / 手機查詢</summary>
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
      </details>
    </section>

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
            :disabled="
              checkingIn ||
              attendee.status === 'replaced' ||
              attendee.checkinAt !== null
            "
            @click="
              submitCheckin(
                attendee.registrationCode,
                /^\d{3}$/.test(searchQuery) ? 'mobile' : 'name'
              )
            "
          >
            {{
              attendee.status === 'replaced'
                ? '已更換'
                : attendee.checkinAt !== null
                  ? '已報到'
                  : '報到'
            }}
          </button>
          <button
            type="button"
            class="secondary-action"
            :disabled="
              attendee.status !== 'registered' || attendee.checkinAt !== null
            "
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
            :disabled="
              attendee.status === 'replaced' || attendee.checkinAt !== null
            "
            @click="ticketAttendee = attendee"
          >
            補發憑證
          </button>
        </div>
      </article>
    </div>
    <div
      v-if="offlineSearchResults.length"
      class="attendee-list"
      aria-label="離線名單搜尋結果"
    >
      <article
        v-for="attendee in offlineSearchResults"
        :key="attendee.registrationCode"
        class="attendee-card"
      >
        <div>
          <h3>{{ attendee.name }}</h3>
          <p>{{ attendee.companyName || '未填公司名稱' }}</p>
          <p>手機末三碼：{{ attendee.mobileLast3 }}</p>
          <p>報名編號：{{ attendee.registrationCode }}</p>
          <p class="offline-attendee-note">
            快取報到狀態未即時更新；送出後仍待伺服器確認。
          </p>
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
            {{ usingOfflineSearch ? '加入待同步報到' : '報到' }}
          </button>
        </div>
      </article>
    </div>
    <p
      v-else-if="
        searchQuery.trim() &&
        !searching &&
        (usingOfflineSearch || !searchResults.length)
      "
      class="empty-search"
    >
      沒有符合的參加者。
    </p>

    <details class="onsite-section">
      <summary>找不到名單？展開臨時報名</summary>
      <p class="onsite-offline-note">
        臨時報名僅限線上建立；離線時不會建立報名或加入待同步報到佇列。
      </p>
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
          公司名稱
          <input
            v-model="onSiteForm.companyName"
            type="text"
            autocomplete="organization"
            required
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
    </details>

    <div
      v-if="replacingAttendee"
      class="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="更換參加者"
      @click.self="closeReplacementModal"
    >
      <section class="replacement-section modal-card">
        <button
          type="button"
          class="modal-close"
          aria-label="關閉更換參加者視窗"
          @click="closeReplacementModal"
        >
          ×
        </button>
        <div class="section-heading">
          <p class="eyebrow">同公司更換參加者</p>
          <h2>更換作業</h2>
        </div>
        <p class="replacement-target">
          目前更換對象：{{ replacingAttendee.name }}
        </p>
        <p class="replacement-note">
          公司將維持「{{ replacingAttendee.companyName || '未填公司名稱' }}」，
          並保留原報名與換人紀錄。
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
              @click="closeReplacementModal"
            >
              取消
            </button>
          </div>
        </form>
      </section>
    </div>

    <div
      v-if="ticketAttendee"
      class="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="QR 憑證預覽"
      @click.self="closeTicketModal"
    >
      <div class="modal-card">
        <button
          type="button"
          class="modal-close"
          aria-label="關閉 QR 憑證視窗"
          @click="closeTicketModal"
        >
          ×
        </button>
        <TicketPreview :attendee="ticketAttendee" />
      </div>
    </div>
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

.attendee-cache {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 14px;
  padding: 11px 12px;
  border: 1px solid #cbd9ed;
  border-radius: 11px;
  color: #24324a;
  background: #f0f5fc;
  font-size: 13px;
}

.attendee-cache p {
  margin: 5px 0 0;
  line-height: 1.5;
}

.attendee-cache button {
  flex: 0 0 auto;
  min-height: 36px;
  padding: 7px 10px;
  border: 1px solid #9aacc8;
  border-radius: 9px;
  color: #24324a;
  background: #fff;
  font-weight: 800;
}

.attendee-cache .cache-error {
  color: #8f1d2c;
}

.offline-queue {
  margin: 0 0 14px;
  padding: 11px 12px;
  border-radius: 11px;
  color: #805400;
  background: #fff1c7;
  font-size: 13px;
  font-weight: 700;
}

.offline-queue-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.offline-queue-heading p {
  margin: 5px 0 0;
  line-height: 1.5;
}

.offline-queue button {
  min-height: 36px;
  padding: 7px 10px;
  border: 1px solid #c18a1e;
  border-radius: 9px;
  color: #805400;
  background: #fff;
  font-weight: 800;
}

.offline-queue-list {
  display: grid;
  gap: 8px;
  margin: 12px 0 0;
  padding: 0;
  list-style: none;
}

.offline-queue-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px;
  border: 1px solid #e4c56f;
  border-radius: 10px;
  background: #fffaf0;
}

.queue-item-details {
  min-width: 0;
}

.queue-item-details > span {
  display: inline-block;
  margin-left: 8px;
}

.queue-item-details p,
.queue-item-details small {
  display: block;
  margin: 5px 0 0;
  overflow-wrap: anywhere;
}

.queue-item-details small {
  color: #69738a;
  font-weight: 500;
}

.offline-queue-item.success {
  border-color: #acd9bf;
  background: #edf9f2;
}

.offline-queue-item.duplicate,
.offline-queue-item.invalid,
.offline-queue-item.error {
  border-color: #e8a7ad;
  background: #fff4f4;
}

.code-form,
.search-form {
  margin-top: 12px;
}

.primary-flow,
.fallback-flow,
.onsite-section {
  margin-top: 18px;
  padding: 18px;
  border-radius: 16px;
}

.primary-flow {
  border: 2px solid #9bd0b5;
  background: #f2fbf6;
}

.fallback-flow {
  border: 1px solid #dbe1eb;
  background: #f8fafc;
}

.fallback-flow summary,
.onsite-section summary {
  cursor: pointer;
  font-weight: 800;
}

.fallback-flow details[open] summary,
.onsite-section[open] summary {
  margin-bottom: 14px;
}

.onsite-offline-note {
  margin: 0 0 12px;
  color: #805400;
  font-size: 13px;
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

.checkin-message-enter-active,
.checkin-message-leave-active {
  transition:
    opacity 180ms ease,
    transform 180ms ease;
}

.checkin-message-enter-from,
.checkin-message-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}

.checkin-message.success {
  color: #155d3b;
  background: #daf4e5;
}

.checkin-message.duplicate {
  color: #805400;
  background: #fff1c7;
}

.checkin-message.pending {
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

.offline-attendee-note {
  color: #805400 !important;
}

.replacement-section {
  margin-top: 28px;
}

.onsite-section {
  border: 1px dashed #d6b879;
  background: #fff9e8;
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

.replacement-target {
  margin: 10px 0 0;
  color: #172033;
  font-size: 15px;
  font-weight: 700;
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

.modal-overlay {
  position: fixed;
  inset: 0;
  z-index: 20;
  display: grid;
  place-items: center;
  padding: 16px;
  background: rgb(23 32 51 / 48%);
}

.modal-card {
  position: relative;
  width: min(100%, 520px);
  max-height: calc(100vh - 32px);
  padding: 18px;
  overflow: auto;
  border-radius: 16px;
  background: #fff;
  box-shadow: 0 16px 40px rgb(23 32 51 / 24%);
}

.modal-card.replacement-section {
  margin-top: 0;
}

.modal-close {
  position: absolute;
  top: 16px;
  right: 16px;
  width: 36px;
  height: 36px;
  border: 0;
  border-radius: 999px;
  color: #24324a;
  background: #edf1f7;
  font-size: 24px;
  line-height: 1;
  cursor: pointer;
  z-index: 1;
}

@media (max-width: 420px) {
  .staff-settings {
    grid-template-columns: 1fr;
  }

  .offline-queue-heading,
  .offline-queue-item,
  .attendee-cache {
    align-items: stretch;
    flex-direction: column;
  }
}
</style>

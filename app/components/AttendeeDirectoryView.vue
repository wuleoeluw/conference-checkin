<script setup lang="ts">
import { onBeforeUnmount } from 'vue'
import TicketPreview from '~/components/TicketPreview.vue'
import type { Attendee } from '~/types/conference'
import { readableApiError } from '~/utils/api-error'

type StatusFilter = 'all' | 'registered' | 'cancelled' | 'replaced'
type CheckinFilter = 'all' | 'checked_in' | 'not_checked_in'

const keyword = ref('')
const status = ref<StatusFilter>('all')
const checkin = ref<CheckinFilter>('all')
const attendees = ref<Attendee[]>([])
const loading = ref(false)
const errorMessage = ref('')
const ticketAttendee = ref<Attendee | null>(null)

function closeTicketPreview(): void {
  ticketAttendee.value = null
}

function handleKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    closeTicketPreview()
  }
}

function statusLabel(value: Attendee['status']): string {
  if (value === 'registered') return '有效報名'
  if (value === 'cancelled') return '已取消'
  return '已更換'
}

function checkinLabel(attendee: Attendee): string {
  if (attendee.status === 'cancelled') return '已取消'
  if (attendee.status === 'replaced') return '已更換'
  if (!attendee.checkinAt) return '未報到'
  return '已報到'
}

function checkinBadgeClass(attendee: Attendee): string {
  if (attendee.status === 'cancelled') return 'cancelled'
  if (attendee.status === 'replaced') return 'replaced'
  return attendee.checkinAt ? 'checked-in' : 'not-checked-in'
}

async function loadDirectory(): Promise<void> {
  loading.value = true
  errorMessage.value = ''
  try {
    const params = new URLSearchParams()
    if (keyword.value.trim()) params.set('q', keyword.value.trim())
    if (status.value !== 'all') params.set('status', status.value)
    if (checkin.value !== 'all') params.set('checkin', checkin.value)
    const response = await $fetch<{ data: Attendee[] }>(
      `/api/attendees?${params.toString()}`
    )
    attendees.value = response.data
  } catch (error) {
    attendees.value = []
    errorMessage.value = readableApiError(error, '載入名單失敗，請稍後再試。')
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  void loadDirectory()
  window.addEventListener('keydown', handleKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKeydown)
})
</script>

<template>
  <section class="directory-panel">
    <header class="topbar">
      <div>
        <p class="eyebrow">Admin 專用</p>
        <h1>名單查閱</h1>
      </div>
      <button
        type="button"
        class="refresh-button"
        :disabled="loading"
        @click="loadDirectory"
      >
        {{ loading ? '更新中' : '重新整理' }}
      </button>
    </header>

    <form class="filter-form" @submit.prevent="loadDirectory">
      <label>
        關鍵字
        <input
          v-model="keyword"
          type="search"
          autocomplete="off"
          placeholder="姓名、公司、手機、報名編號"
        />
      </label>
      <label>
        名單狀態
        <select v-model="status">
          <option value="all">全部</option>
          <option value="registered">有效報名</option>
          <option value="cancelled">已取消</option>
          <option value="replaced">已更換</option>
        </select>
      </label>
      <label>
        報到狀態
        <select v-model="checkin">
          <option value="all">全部</option>
          <option value="checked_in">已報到</option>
          <option value="not_checked_in">未報到</option>
        </select>
      </label>
      <button type="submit" :disabled="loading">
        {{ loading ? '查詢中' : '套用篩選' }}
      </button>
    </form>

    <p v-if="errorMessage" class="error-message" role="alert">
      {{ errorMessage }}
    </p>

    <p class="result-meta">共 {{ attendees.length }} 筆</p>

    <div v-if="attendees.length" class="attendee-list">
      <article
        v-for="attendee in attendees"
        :key="attendee.id"
        class="attendee-card"
      >
        <div class="card-title-row">
          <h3>{{ attendee.name }}</h3>
          <span class="checkin-badge" :class="checkinBadgeClass(attendee)">
            {{ checkinLabel(attendee) }}
          </span>
        </div>
        <p>{{ attendee.companyName || '未填公司名稱' }}</p>
        <p>{{ attendee.mobile }} · {{ attendee.registrationCode }}</p>
        <p>Email：{{ attendee.email || '未填' }}</p>
        <p>名單：{{ statusLabel(attendee.status) }}</p>
        <p v-if="attendee.checkinAt">
          報到時間：{{ new Date(attendee.checkinAt).toLocaleString('zh-TW') }}
        </p>
        <div class="card-actions">
          <button type="button" @click="ticketAttendee = attendee">
            查看 QR 憑證
          </button>
        </div>
      </article>
    </div>
    <p v-else-if="!loading" class="empty-state">目前沒有符合條件的名單。</p>

    <div
      v-if="ticketAttendee"
      class="ticket-modal"
      role="dialog"
      aria-modal="true"
      aria-label="QR 憑證預覽"
      @click.self="closeTicketPreview"
    >
      <div class="ticket-modal-content">
        <button
          type="button"
          class="ticket-modal-close"
          aria-label="關閉 QR 憑證視窗"
          @click="closeTicketPreview"
        >
          ×
        </button>
        <TicketPreview :attendee="ticketAttendee" />
      </div>
    </div>
  </section>
</template>

<style scoped>
.filter-form {
  display: grid;
  gap: 10px;
  margin-bottom: 14px;
  padding: 14px;
  border: 1px solid #e2e6ed;
  border-radius: 14px;
  background: #fff;
}

.filter-form label {
  display: flex;
  flex-direction: column;
  gap: 6px;
  color: #69738a;
  font-size: 13px;
  font-weight: 700;
}

.filter-form input,
.filter-form select,
.filter-form button,
.refresh-button {
  min-height: 44px;
  padding: 10px 12px;
  border-radius: 10px;
  font: inherit;
}

.filter-form input,
.filter-form select {
  border: 1px solid #ccd3df;
  background: #fff;
}

.filter-form button,
.refresh-button {
  border: 0;
  color: #fff;
  background: #1f6f4a;
  font-weight: 800;
}

.refresh-button {
  min-height: 36px;
  padding: 7px 10px;
}

.result-meta {
  margin: 0 0 8px;
  color: #69738a;
  font-size: 13px;
  font-weight: 700;
}

.attendee-list {
  display: grid;
  gap: 8px;
}

.attendee-card {
  padding: 12px;
  border: 1px solid #e2e6ed;
  border-radius: 14px;
  background: #fff;
}

.card-title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.attendee-card h3,
.attendee-card p {
  margin: 0;
}

.checkin-badge {
  padding: 4px 8px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 800;
}

.checkin-badge.checked-in {
  color: #155d3b;
  background: #daf4e5;
}

.checkin-badge.not-checked-in {
  color: #805400;
  background: #fff1c7;
}

.checkin-badge.cancelled {
  color: #8f1d2c;
  background: #ffe2e5;
}

.checkin-badge.replaced {
  color: #4a2d8d;
  background: #ece1ff;
}

.attendee-card p {
  margin-top: 5px;
  color: #69738a;
  font-size: 13px;
}

.card-actions {
  margin-top: 10px;
}

.card-actions button {
  min-height: 36px;
  padding: 8px 10px;
  border: 0;
  border-radius: 9px;
  color: #fff;
  background: #1f6f4a;
  font-weight: 800;
}

.empty-state {
  color: #69738a;
  text-align: center;
}

.error-message {
  margin: 0 0 12px;
  padding: 12px;
  border-radius: 12px;
  color: #8f1d2c;
  background: #ffe2e5;
  font-weight: 700;
}

.ticket-modal {
  position: fixed;
  inset: 0;
  z-index: 20;
  display: grid;
  place-items: center;
  padding: 16px;
  background: rgb(23 32 51 / 48%);
}

.ticket-modal-content {
  position: relative;
  width: min(100%, 460px);
}

.ticket-modal-close {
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
}
</style>

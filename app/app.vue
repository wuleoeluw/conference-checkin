<script setup lang="ts">
import type { Html5Qrcode } from 'html5-qrcode'

interface Session {
  id: string
  title: string
  speakerName: string
  venueId: string
  startAt: string
  endAt: string
  status: 'scheduled' | 'changed' | 'cancelled'
}

interface Venue {
  id: string
  name: string
  capacity: number
  occupied: number
  status: 'available' | 'near_full' | 'full'
}

interface CachedAgenda {
  sessions: Session[]
  venues: Venue[]
  syncedAt: string
}

interface Attendee {
  id: string
  registrationCode: string
  name: string
  companyName: string
  mobile: string
  email: string | null
  status: 'registered' | 'cancelled' | 'replaced'
  ticketQrCode: string
  checkinAt: string | null
}

interface SessionUpdate {
  id: number
  sessionId: string
  updateType:
    'room_change' | 'time_change' | 'speaker_change' | 'cancelled' | 'notice'
  payload: Record<string, unknown>
  createdByStaffId: string
  createdAt: string
}

type ViewMode = 'agenda' | 'checkin' | 'updates'
type CheckinChannel = 'qr' | 'name' | 'mobile'

const sessions = ref<Session[]>([])
const venues = ref<Venue[]>([])
const loading = ref(true)
const usingCache = ref(false)
const syncedAt = ref<string | null>(null)
const errorMessage = ref('')
const viewMode = ref<ViewMode>('agenda')

const staffId = ref('staff-001')
const staffRole = ref<'staff' | 'admin'>('staff')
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
const replacingAttendee = ref<Attendee | null>(null)
const replacementForm = reactive({
  name: '',
  mobile: '',
  email: '',
  reason: ''
})
const replacing = ref(false)
const eventStream = shallowRef<EventSource | null>(null)
const streamStatus = ref<'connecting' | 'connected' | 'reconnecting'>(
  'connecting'
)
const lastEventId = ref(0)
const latestUpdate = ref<SessionUpdate | null>(null)
const updateForm = reactive({
  sessionId: '',
  updateType: 'room_change' as SessionUpdate['updateType'],
  venueId: '',
  startAt: '',
  endAt: '',
  speakerName: '',
  message: ''
})
const publishing = ref(false)
const publishMessage = ref('')
const publishMessageType = ref<'success' | 'error' | ''>('')

const CACHE_KEY = 'conference-checkin-agenda-v1'
const UPDATE_CURSOR_KEY = 'conference-checkin-update-cursor-v1'

function staffHeaders(): Record<string, string> {
  return {
    'x-staff-id': staffId.value.trim(),
    'x-staff-role': staffRole.value
  }
}

watch(
  sessions,
  (items) => {
    if (!updateForm.sessionId && items[0]) {
      updateForm.sessionId = items[0].id
    }
  },
  { immediate: true }
)

function payloadForUpdate(): Record<string, unknown> {
  switch (updateForm.updateType) {
    case 'room_change':
      return { venueId: updateForm.venueId }
    case 'time_change':
      return {
        startAt: updateForm.startAt
          ? new Date(updateForm.startAt).toISOString()
          : undefined,
        endAt: updateForm.endAt
          ? new Date(updateForm.endAt).toISOString()
          : undefined
      }
    case 'speaker_change':
      return { speakerName: updateForm.speakerName.trim() }
    case 'notice':
      return { message: updateForm.message.trim() }
    default:
      return {}
  }
}

async function publishUpdate(): Promise<void> {
  publishing.value = true
  publishMessage.value = ''
  publishMessageType.value = ''

  try {
    const response = await $fetch<{ data: SessionUpdate }>(
      '/api/session-updates',
      {
        method: 'POST',
        headers: staffHeaders(),
        body: {
          sessionId: updateForm.sessionId,
          updateType: updateForm.updateType,
          payload: payloadForUpdate()
        }
      }
    )
    applySessionUpdate(response.data)
    publishMessage.value = '場次異動已發布，參加者端將即時收到。'
    publishMessageType.value = 'success'
  } catch (error) {
    publishMessage.value =
      error instanceof Error ? error.message : '發布異動失敗，請重試。'
    publishMessageType.value = 'error'
  } finally {
    publishing.value = false
  }
}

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
      { headers: staffHeaders() }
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
      headers: staffHeaders(),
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
    if (statusCode === 404) {
      checkinMessage.value = '找不到參加者'
    } else {
      checkinMessage.value =
        error instanceof Error ? error.message : '報到失敗，請重試'
    }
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
        headers: staffHeaders(),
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
      headers: staffHeaders(),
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

async function stopScanner(): Promise<void> {
  if (!qrScanner.value) return

  try {
    await qrScanner.value.stop()
  } catch {
    // Scanner state is handled in the final cleanup below.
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
      {
        fps: 10,
        qrbox: { width: 260, height: 260 },
        aspectRatio: 1
      },
      async (decodedText) => {
        checkinCode.value = decodedText
        await stopScanner()
        await submitCheckin(decodedText, 'qr')
      },
      () => {
        // Ignore frames that do not contain a readable code.
      }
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

function readCachedAgenda(): CachedAgenda | null {
  try {
    const cached = localStorage.getItem(CACHE_KEY)
    return cached ? (JSON.parse(cached) as CachedAgenda) : null
  } catch {
    return null
  }
}

function writeCachedAgenda(value: CachedAgenda): void {
  localStorage.setItem(CACHE_KEY, JSON.stringify(value))
}

function persistAgenda(): void {
  if (!syncedAt.value) return
  writeCachedAgenda({
    sessions: sessions.value,
    venues: venues.value,
    syncedAt: syncedAt.value
  })
}

function applySessionUpdate(update: SessionUpdate): void {
  if (update.id <= lastEventId.value) return

  const session = sessions.value.find((item) => item.id === update.sessionId)
  if (session) {
    session.status = update.updateType === 'cancelled' ? 'cancelled' : 'changed'
    if (
      update.updateType === 'room_change' &&
      typeof update.payload.venueId === 'string'
    ) {
      session.venueId = update.payload.venueId
    }
    if (update.updateType === 'time_change') {
      if (typeof update.payload.startAt === 'string') {
        session.startAt = update.payload.startAt
      }
      if (typeof update.payload.endAt === 'string') {
        session.endAt = update.payload.endAt
      }
    }
    if (
      update.updateType === 'speaker_change' &&
      typeof update.payload.speakerName === 'string'
    ) {
      session.speakerName = update.payload.speakerName
    }
  }

  lastEventId.value = update.id
  latestUpdate.value = update
  syncedAt.value = new Date().toISOString()
  localStorage.setItem(UPDATE_CURSOR_KEY, String(update.id))
  persistAgenda()
}

async function replayMissedUpdates(): Promise<void> {
  const savedCursor = Number.parseInt(
    localStorage.getItem(UPDATE_CURSOR_KEY) ?? '0',
    10
  )
  lastEventId.value =
    Number.isFinite(savedCursor) && savedCursor >= 0 ? savedCursor : 0

  const response = await $fetch<{ data: SessionUpdate[] }>(
    `/api/session-updates?since=${lastEventId.value}`
  )
  for (const update of response.data) {
    applySessionUpdate(update)
  }
}

function connectSessionUpdates(): void {
  eventStream.value?.close()
  const source = new EventSource('/api/session-updates/stream')
  eventStream.value = source
  streamStatus.value = 'connecting'

  source.onopen = () => {
    streamStatus.value = 'connected'
    usingCache.value = false
  }
  source.onerror = () => {
    streamStatus.value = 'reconnecting'
  }
  source.addEventListener('session_update', (event) => {
    const message = event as MessageEvent<string>
    try {
      applySessionUpdate(JSON.parse(message.data) as SessionUpdate)
    } catch {
      streamStatus.value = 'reconnecting'
      source.close()
      window.setTimeout(connectSessionUpdates, 1000)
    }
  })
}

function venueName(venueId: string): string {
  return venues.value.find((venue) => venue.id === venueId)?.name ?? venueId
}

function formatTime(value: string): string {
  return new Intl.DateTimeFormat('zh-TW', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(new Date(value))
}

function formatSyncedAt(value: string): string {
  return new Intl.DateTimeFormat('zh-TW', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  }).format(new Date(value))
}

function formatSessionDate(value: string): string {
  return new Intl.DateTimeFormat('zh-TW', {
    month: 'long',
    day: 'numeric',
    weekday: 'short'
  }).format(new Date(value))
}

const groupedSessions = computed(() => {
  const groups = new Map<string, Session[]>()
  for (const session of sessions.value) {
    const date = formatSessionDate(session.startAt)
    const items = groups.get(date) ?? []
    items.push(session)
    groups.set(date, items)
  }
  return Array.from(groups.entries())
})

async function loadAgenda(): Promise<void> {
  loading.value = true
  errorMessage.value = ''

  const cached = readCachedAgenda()
  if (cached) {
    sessions.value = cached.sessions
    venues.value = cached.venues
    syncedAt.value = cached.syncedAt
  }

  try {
    const [sessionsResponse, venuesResponse] = await Promise.all([
      $fetch<{ data: Session[] }>('/api/sessions'),
      $fetch<{ data: Venue[] }>('/api/venues/occupancy')
    ])

    sessions.value = sessionsResponse.data
    venues.value = venuesResponse.data
    usingCache.value = false
    syncedAt.value = new Date().toISOString()
    writeCachedAgenda({
      sessions: sessionsResponse.data,
      venues: venuesResponse.data,
      syncedAt: syncedAt.value
    })
  } catch {
    if (cached) {
      usingCache.value = true
      errorMessage.value = ''
    } else {
      errorMessage.value = '目前無法取得議程，請稍後再試。'
    }
  } finally {
    loading.value = false
  }
}

onMounted(async () => {
  await loadAgenda()
  try {
    await replayMissedUpdates()
  } catch {
    streamStatus.value = 'reconnecting'
  } finally {
    connectSessionUpdates()
  }
})

onBeforeUnmount(() => {
  eventStream.value?.close()
})
</script>

<template>
  <main class="agenda-page">
    <NuxtRouteAnnouncer />

    <nav class="view-switcher" aria-label="主要功能">
      <button
        type="button"
        :class="{ active: viewMode === 'agenda' }"
        @click="viewMode = 'agenda'"
      >
        議程
      </button>
      <button
        type="button"
        :class="{ active: viewMode === 'checkin' }"
        @click="viewMode = 'checkin'"
      >
        櫃台報到
      </button>
      <button
        type="button"
        :class="{ active: viewMode === 'updates' }"
        @click="viewMode = 'updates'"
      >
        發布異動
      </button>
    </nav>

    <section v-if="viewMode === 'checkin'" class="checkin-panel">
      <header class="topbar">
        <div>
          <p class="eyebrow">工作人員</p>
          <h1>櫃台報到</h1>
        </div>
      </header>

      <div class="staff-settings">
        <label>
          工作人員編號
          <input v-model="staffId" type="text" autocomplete="off" />
        </label>
        <label>
          權限
          <select v-model="staffRole">
            <option value="staff">staff</option>
            <option value="admin">admin</option>
          </select>
        </label>
        <label>
          櫃台編號
          <input v-model="counterId" type="text" autocomplete="off" />
        </label>
      </div>

      <form
        class="code-form"
        @submit.prevent="submitCheckin(checkinCode, 'qr')"
      >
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
            <input
              v-model="onSiteForm.email"
              type="email"
              autocomplete="email"
            />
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
        </article>
      </section>
    </section>

    <section v-else-if="viewMode === 'updates'" class="update-panel">
      <header class="topbar">
        <div>
          <p class="eyebrow">指定工作人員</p>
          <h1>發布場次異動</h1>
        </div>
      </header>

      <div class="staff-settings">
        <label>
          工作人員編號
          <input v-model="staffId" type="text" autocomplete="off" />
        </label>
        <label>
          權限
          <select v-model="staffRole">
            <option value="staff">staff</option>
            <option value="admin">admin</option>
          </select>
        </label>
      </div>

      <form class="update-form" @submit.prevent="publishUpdate">
        <label>
          場次
          <select v-model="updateForm.sessionId" required>
            <option
              v-for="session in sessions"
              :key="session.id"
              :value="session.id"
            >
              {{ formatTime(session.startAt) }} · {{ session.title }}
            </option>
          </select>
        </label>
        <label>
          異動類型
          <select v-model="updateForm.updateType">
            <option value="room_change">換廳</option>
            <option value="time_change">時間調整</option>
            <option value="speaker_change">講者更換</option>
            <option value="cancelled">場次取消</option>
            <option value="notice">一般公告</option>
          </select>
        </label>

        <label v-if="updateForm.updateType === 'room_change'">
          新廳別
          <select v-model="updateForm.venueId" required>
            <option value="" disabled>請選擇廳別</option>
            <option v-for="venue in venues" :key="venue.id" :value="venue.id">
              {{ venue.name }}（容量 {{ venue.capacity }}）
            </option>
          </select>
        </label>
        <template v-else-if="updateForm.updateType === 'time_change'">
          <label>
            新開始時間
            <input
              v-model="updateForm.startAt"
              type="datetime-local"
              required
            />
          </label>
          <label>
            新結束時間
            <input v-model="updateForm.endAt" type="datetime-local" required />
          </label>
        </template>
        <label v-else-if="updateForm.updateType === 'speaker_change'">
          新講者姓名
          <input v-model="updateForm.speakerName" type="text" required />
        </label>
        <label v-else-if="updateForm.updateType === 'notice'">
          公告內容
          <textarea v-model="updateForm.message" rows="4" required />
        </label>
        <p v-else class="cancel-warning">
          確認後場次會標示為已取消，參加者將立即收到通知。
        </p>

        <button type="submit" :disabled="publishing || !sessions.length">
          {{ publishing ? '發布中' : '確認發布' }}
        </button>
      </form>

      <p
        v-if="publishMessage"
        class="checkin-message"
        :class="publishMessageType"
        role="status"
      >
        {{ publishMessage }}
      </p>
    </section>

    <section v-else>
      <header class="topbar">
        <div>
          <p class="eyebrow">年度產業研討會</p>
          <h1>議程</h1>
        </div>
        <button
          type="button"
          class="refresh-button"
          :disabled="loading"
          @click="loadAgenda"
        >
          {{ loading ? '更新中' : '重新整理' }}
        </button>
      </header>

      <p v-if="usingCache" class="network-banner">目前為離線快取資料</p>
      <p v-else-if="syncedAt" class="sync-status">
        <span
          class="stream-indicator"
          :class="streamStatus"
          aria-hidden="true"
        ></span>
        {{ streamStatus === 'connected' ? '即時同步中' : '重新連線中' }}
        · 最後更新：{{ formatSyncedAt(syncedAt) }}
      </p>

      <article v-if="latestUpdate" class="update-alert" role="status">
        <strong>議程異動</strong>
        <span>
          {{
            latestUpdate.updateType === 'room_change'
              ? '場次已更換廳別'
              : latestUpdate.updateType === 'time_change'
                ? '場次時間已調整'
                : latestUpdate.updateType === 'speaker_change'
                  ? '講者已更換'
                  : latestUpdate.updateType === 'cancelled'
                    ? '場次已取消'
                    : '已發布新公告'
          }}
        </span>
      </article>

      <p v-if="errorMessage" class="error-banner" role="alert">
        {{ errorMessage }}
      </p>

      <div v-if="loading && sessions.length === 0" class="loading-state">
        議程載入中…
      </div>

      <section
        v-for="[date, items] in groupedSessions"
        :key="date"
        class="day-section"
      >
        <h2>{{ date }}</h2>
        <article
          v-for="session in items"
          :key="session.id"
          class="session-card"
          :class="{ cancelled: session.status === 'cancelled' }"
        >
          <div class="time-column">
            <strong>{{ formatTime(session.startAt) }}</strong>
            <span>{{ formatTime(session.endAt) }}</span>
          </div>
          <div class="session-content">
            <div class="session-heading">
              <h3>{{ session.title }}</h3>
              <span
                v-if="session.status === 'cancelled'"
                class="status cancelled-status"
              >
                已取消
              </span>
              <span
                v-else-if="session.status === 'changed'"
                class="status changed-status"
              >
                已異動
              </span>
            </div>
            <p class="speaker">{{ session.speakerName }}</p>
            <p class="venue">{{ venueName(session.venueId) }}</p>
          </div>
        </article>
      </section>

      <section
        v-if="!loading && sessions.length === 0 && !errorMessage"
        class="empty-state"
      >
        目前尚無議程。
      </section>
    </section>
  </main>
</template>

<style>
:root {
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  color: #172033;
  background: #f4f6fa;
}

* {
  box-sizing: border-box;
}

body {
  margin: 0;
  min-width: 320px;
  background: #f4f6fa;
}

button {
  font: inherit;
}
</style>

<style scoped>
.agenda-page {
  width: min(100%, 680px);
  min-height: 100vh;
  margin: 0 auto;
  padding: 20px 16px 40px;
}

.view-switcher {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 6px;
  margin-bottom: 18px;
  padding: 4px;
  border-radius: 14px;
  background: #e8edf5;
}

.view-switcher button {
  min-height: 44px;
  border: 0;
  border-radius: 10px;
  color: #69738a;
  background: transparent;
  font-weight: 800;
}

.view-switcher button.active {
  color: #172033;
  background: #fff;
  box-shadow: 0 2px 8px rgb(31 48 80 / 8%);
}

.checkin-panel {
  min-height: 70vh;
}

.update-panel {
  min-height: 70vh;
}

.update-form {
  display: grid;
  gap: 12px;
  margin-top: 14px;
  padding: 14px;
  border: 1px solid #e2e6ed;
  border-radius: 14px;
  background: #fff;
}

.update-form label {
  display: flex;
  flex-direction: column;
  gap: 6px;
  color: #69738a;
  font-size: 13px;
  font-weight: 700;
}

.update-form input,
.update-form select,
.update-form textarea {
  min-height: 44px;
  padding: 10px 12px;
  border: 1px solid #ccd3df;
  border-radius: 10px;
  color: #172033;
  background: #fff;
  font: inherit;
  font-size: 16px;
}

.update-form textarea {
  min-height: 96px;
  resize: vertical;
}

.update-form button {
  min-height: 48px;
  border: 0;
  border-radius: 11px;
  color: #fff;
  background: #1f6f4a;
  font-weight: 800;
}

.update-form button:disabled {
  opacity: 0.55;
}

.cancel-warning {
  margin: 0;
  padding: 12px;
  border-radius: 10px;
  color: #8f1d2c;
  background: #ffe2e5;
}

.staff-settings {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  gap: 8px;
  margin-bottom: 14px;
}

.staff-settings label,
.code-form label,
.search-form label {
  display: flex;
  flex-direction: column;
  gap: 6px;
  color: #69738a;
  font-size: 13px;
  font-weight: 700;
}

.staff-settings input,
.staff-settings select,
.code-input-row input {
  width: 100%;
  min-height: 44px;
  border: 1px solid #ccd3df;
  border-radius: 10px;
  color: #172033;
  background: #fff;
  font: inherit;
}

.staff-settings input,
.staff-settings select {
  padding: 8px 10px;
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

.code-input-row input {
  padding: 10px 12px;
  font-size: 16px;
}

.code-input-row button,
.attendee-card button {
  min-height: 44px;
  padding: 10px 14px;
  border: 0;
  border-radius: 10px;
  color: #fff;
  background: #1f6f4a;
  font-weight: 800;
}

.code-input-row button:disabled,
.attendee-card button:disabled {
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

.attendee-card .secondary-action {
  color: #24324a;
  background: #edf1f7;
}

.empty-search {
  margin: 14px 0;
  color: #69738a;
  text-align: center;
}

.replacement-section {
  margin-top: 18px;
}

.replacement-note {
  margin: 8px 0 0;
  color: #69738a;
  font-size: 14px;
  line-height: 1.5;
}

.onsite-section {
  margin-top: 28px;
  padding-top: 22px;
  border-top: 1px solid #dbe1eb;
}

.section-heading h2 {
  margin: 0;
  font-size: 22px;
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

.onsite-form label {
  display: flex;
  flex-direction: column;
  gap: 6px;
  color: #69738a;
  font-size: 13px;
  font-weight: 700;
}

.onsite-form input {
  min-height: 44px;
  padding: 10px 12px;
  border: 1px solid #ccd3df;
  border-radius: 10px;
  color: #172033;
  background: #fff;
  font: inherit;
  font-size: 16px;
}

.onsite-form button {
  min-height: 48px;
  margin-top: 2px;
  border: 0;
  border-radius: 11px;
  color: #fff;
  background: #1f6f4a;
  font-weight: 800;
}

.onsite-form .form-actions button {
  flex: 1;
}

.onsite-form .secondary-action {
  color: #24324a;
  background: #edf1f7;
}

.onsite-form button:disabled {
  opacity: 0.55;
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

.topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 14px;
}

.eyebrow {
  margin: 0 0 2px;
  color: #69738a;
  font-size: 13px;
  font-weight: 700;
}

h1 {
  margin: 0;
  font-size: 28px;
  line-height: 1.15;
}

.refresh-button {
  min-height: 44px;
  padding: 10px 12px;
  border: 1px solid #ccd3df;
  border-radius: 12px;
  color: #24324a;
  background: #fff;
  font-weight: 700;
}

.refresh-button:disabled {
  opacity: 0.65;
}

.network-banner,
.error-banner {
  margin: 0 0 14px;
  padding: 12px 14px;
  border-radius: 12px;
  font-size: 14px;
  font-weight: 700;
}

.network-banner {
  color: #7a4b08;
  background: #fff1c7;
}

.error-banner {
  color: #8f1d2c;
  background: #ffe2e5;
}

.sync-status {
  margin: 0 0 14px;
  color: #69738a;
  font-size: 13px;
}

.stream-indicator {
  display: inline-block;
  width: 8px;
  height: 8px;
  margin-right: 5px;
  border-radius: 50%;
  background: #d48b15;
}

.stream-indicator.connected {
  background: #1f8f5f;
}

.stream-indicator.reconnecting {
  background: #d45454;
}

.update-alert {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 14px;
  padding: 12px 14px;
  border-left: 4px solid #d48b15;
  border-radius: 10px;
  color: #6e4704;
  background: #fff5d9;
}

.update-alert span {
  font-size: 14px;
}

.loading-state,
.empty-state {
  padding: 40px 16px;
  text-align: center;
  color: #69738a;
}

.day-section {
  margin-top: 18px;
}

.day-section h2 {
  margin: 0 0 8px;
  color: #69738a;
  font-size: 15px;
}

.session-card {
  display: grid;
  grid-template-columns: 62px minmax(0, 1fr);
  gap: 12px;
  margin-bottom: 10px;
  padding: 14px;
  border: 1px solid #e2e6ed;
  border-radius: 16px;
  background: #fff;
  box-shadow: 0 3px 12px rgb(31 48 80 / 5%);
}

.session-card.cancelled {
  opacity: 0.72;
}

.time-column {
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: #69738a;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.time-column strong {
  color: #1f6f4a;
  font-size: 16px;
}

.session-heading {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.session-heading h3 {
  margin: 0;
  font-size: 16px;
  line-height: 1.35;
}

.status {
  flex: none;
  padding: 3px 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 800;
}

.changed-status {
  color: #805400;
  background: #fff1c7;
}

.cancelled-status {
  color: #8f1d2c;
  background: #ffe2e5;
}

.speaker,
.venue {
  margin: 7px 0 0;
  font-size: 14px;
}

.speaker {
  color: #354158;
}

.venue {
  color: #69738a;
}

@media (max-width: 420px) {
  .agenda-page {
    padding-inline: 12px;
  }

  .staff-settings {
    grid-template-columns: 1fr;
  }

  .session-card {
    grid-template-columns: 56px minmax(0, 1fr);
  }
}
</style>

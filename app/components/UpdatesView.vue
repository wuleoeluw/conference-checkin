<script setup lang="ts">
import { onBeforeUnmount } from 'vue'
import type {
  Session,
  SessionUpdate,
  Venue,
  VenueOccupancyUpdate
} from '~/types/conference'
import { readableApiError } from '~/utils/api-error'

const props = defineProps<{ sessions: Session[]; venues: Venue[] }>()
const emit = defineEmits<{
  published: [update: SessionUpdate]
  'occupancy-updated': [update: VenueOccupancyUpdate]
}>()
const form = reactive({
  sessionId: '',
  updateType: 'room_change' as SessionUpdate['updateType'],
  venueId: '',
  startAt: '',
  endAt: '',
  speakerName: '',
  message: ''
})
const publishing = ref(false)
const updateMessage = ref('')
const updateMessageType = ref<'success' | 'error' | ''>('')
let updateMessageTimeout: ReturnType<typeof setTimeout> | undefined
const occupancyMessage = ref('')
const occupancyMessageType = ref<'success' | 'error' | ''>('')
let occupancyMessageTimeout: ReturnType<typeof setTimeout> | undefined
const occupancy = reactive<Record<string, number>>({})
const updatingVenueId = ref('')

function clearUpdateMessage(): void {
  if (updateMessageTimeout !== undefined) clearTimeout(updateMessageTimeout)
  updateMessageTimeout = undefined
  updateMessage.value = ''
  updateMessageType.value = ''
}

function showUpdateMessage(message: string, type: 'success' | 'error'): void {
  clearUpdateMessage()
  updateMessage.value = message
  updateMessageType.value = type
  if (type === 'success') {
    updateMessageTimeout = setTimeout(clearUpdateMessage, 3000)
  }
}

function clearOccupancyMessage(): void {
  if (occupancyMessageTimeout !== undefined)
    clearTimeout(occupancyMessageTimeout)
  occupancyMessageTimeout = undefined
  occupancyMessage.value = ''
  occupancyMessageType.value = ''
}

function showOccupancyMessage(
  message: string,
  type: 'success' | 'error'
): void {
  clearOccupancyMessage()
  occupancyMessage.value = message
  occupancyMessageType.value = type
  if (type === 'success') {
    occupancyMessageTimeout = setTimeout(clearOccupancyMessage, 3000)
  }
}

onBeforeUnmount(() => {
  clearUpdateMessage()
  clearOccupancyMessage()
})

watch(
  () => props.sessions,
  (items) => {
    if (!form.sessionId && items[0]) form.sessionId = items[0].id
  },
  { immediate: true }
)

function payloadForUpdate(): Record<string, unknown> {
  switch (form.updateType) {
    case 'room_change':
      return { venueId: form.venueId }
    case 'time_change':
      return {
        startAt: form.startAt
          ? new Date(form.startAt).toISOString()
          : undefined,
        endAt: form.endAt ? new Date(form.endAt).toISOString() : undefined
      }
    case 'speaker_change':
      return { speakerName: form.speakerName.trim() }
    case 'notice':
      return { message: form.message.trim() }
    default:
      return {}
  }
}

async function publishUpdate(): Promise<void> {
  publishing.value = true
  clearUpdateMessage()
  try {
    const response = await $fetch<{ data: SessionUpdate }>(
      '/api/session-updates',
      {
        method: 'POST',
        body: {
          sessionId: form.sessionId,
          updateType: form.updateType,
          payload: payloadForUpdate()
        }
      }
    )
    emit('published', response.data)
    showUpdateMessage(
      form.updateType === 'notice'
        ? '一般公告已發布，參加者端將即時收到。'
        : '場次異動已發布，參加者端將即時收到。',
      'success'
    )
  } catch (error) {
    showUpdateMessage(
      readableApiError(error, '發布異動失敗，請重試。'),
      'error'
    )
  } finally {
    publishing.value = false
  }
}

async function updateOccupancy(venue: Venue): Promise<void> {
  updatingVenueId.value = venue.id
  clearOccupancyMessage()
  try {
    const response = await $fetch<{ data: Venue }>(
      `/api/venues/${venue.id}/occupancy`,
      {
        method: 'PATCH',
        body: { occupied: Number(occupancy[venue.id] ?? venue.occupied) }
      }
    )
    showOccupancyMessage(`${response.data.name} 人數已更新。`, 'success')
    emit('occupancy-updated', {
      venue: response.data,
      updatedAt: new Date().toISOString()
    })
  } catch (error) {
    showOccupancyMessage(
      readableApiError(error, '更新人數失敗，請重試。'),
      'error'
    )
  } finally {
    updatingVenueId.value = ''
  }
}

function formatTime(value: string): string {
  return new Intl.DateTimeFormat('zh-TW', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(new Date(value))
}
</script>

<template>
  <section class="update-panel">
    <header class="topbar">
      <div>
        <h1>發布場次異動</h1>
      </div>
    </header>

    <form class="update-form" @submit.prevent="publishUpdate">
      <label>
        場次
        <select v-model="form.sessionId" required>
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
        <select v-model="form.updateType">
          <option value="room_change">換廳</option>
          <option value="time_change">時間調整</option>
          <option value="speaker_change">講者更換</option>
          <option value="cancelled">場次取消</option>
          <option value="notice">一般公告</option>
        </select>
      </label>
      <label v-if="form.updateType === 'room_change'">
        新廳別
        <select v-model="form.venueId" required>
          <option value="" disabled>請選擇廳別</option>
          <option v-for="venue in venues" :key="venue.id" :value="venue.id">
            {{ venue.name }}（容量 {{ venue.capacity }}）
          </option>
        </select>
      </label>
      <template v-else-if="form.updateType === 'time_change'">
        <label>
          新開始時間
          <input v-model="form.startAt" type="datetime-local" required />
        </label>
        <label>
          新結束時間
          <input v-model="form.endAt" type="datetime-local" required />
        </label>
      </template>
      <label v-else-if="form.updateType === 'speaker_change'">
        新講者姓名
        <input v-model="form.speakerName" type="text" required />
      </label>
      <label v-else-if="form.updateType === 'notice'">
        公告內容
        <textarea v-model="form.message" rows="4" required />
      </label>
      <p v-else class="cancel-warning">
        確認後場次會標示為已取消，參加者將立即收到通知。
      </p>
      <button type="submit" :disabled="publishing || !sessions.length">
        {{ publishing ? '發布中' : '確認發布' }}
      </button>
      <p
        v-if="updateMessage"
        class="action-message"
        :class="updateMessageType"
        role="status"
        aria-live="polite"
      >
        {{ updateMessage }}
      </p>
    </form>

    <section class="occupancy-editor" aria-labelledby="occupancy-editor-title">
      <div class="section-heading">
        <p class="eyebrow">現場即時狀態</p>
        <h2 id="occupancy-editor-title">更新各廳人數</h2>
      </div>
      <p
        v-if="occupancyMessage"
        class="action-message occupancy-message"
        :class="occupancyMessageType"
        role="status"
        aria-live="polite"
      >
        {{ occupancyMessage }}
      </p>
      <article v-for="venue in venues" :key="venue.id" class="venue-editor">
        <div>
          <h3>{{ venue.name }}</h3>
          <p>容量 {{ venue.capacity }}，目前 {{ venue.occupied }} 人</p>
        </div>
        <div class="venue-editor-actions">
          <input
            v-model.number="occupancy[venue.id]"
            type="number"
            inputmode="numeric"
            min="0"
            :max="venue.capacity"
            :placeholder="String(venue.occupied)"
            :aria-label="`${venue.name}目前人數`"
          />
          <button
            type="button"
            :disabled="updatingVenueId === venue.id"
            @click="updateOccupancy(venue)"
          >
            {{ updatingVenueId === venue.id ? '更新中' : '更新' }}
          </button>
        </div>
      </article>
    </section>
  </section>
</template>

<style scoped>
.update-panel {
  min-height: 70vh;
}

.staff-settings {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin-bottom: 14px;
}

.staff-settings label,
.update-form label {
  display: flex;
  flex-direction: column;
  gap: 6px;
  color: #69738a;
  font-size: 13px;
  font-weight: 700;
}

.staff-settings input,
.staff-settings select,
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

.update-form {
  display: grid;
  gap: 12px;
  margin-top: 14px;
  padding: 14px;
  border: 1px solid #e2e6ed;
  border-radius: 14px;
  background: #fff;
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

.action-message {
  margin: 0;
  padding: 14px;
  border-radius: 12px;
  font-weight: 800;
}

.action-message.success {
  color: #155d3b;
  background: #daf4e5;
}

.action-message.error {
  color: #8f1d2c;
  background: #ffe2e5;
}

.occupancy-message {
  margin-top: 10px;
}

.occupancy-editor {
  margin-top: 22px;
  padding-top: 20px;
  border-top: 1px solid #dbe1eb;
}

.section-heading h2 {
  margin: 0;
  font-size: 20px;
}

.venue-editor {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 10px;
  padding: 12px;
  border: 1px solid #e2e6ed;
  border-radius: 12px;
  background: #fff;
}

.venue-editor h3,
.venue-editor p {
  margin: 0;
}

.venue-editor p {
  margin-top: 3px;
  color: #69738a;
  font-size: 12px;
}

.venue-editor-actions {
  display: flex;
  gap: 7px;
}

.venue-editor-actions input {
  width: 92px;
  min-height: 42px;
  padding: 8px;
  border: 1px solid #ccd3df;
  border-radius: 9px;
  font-size: 16px;
}

.venue-editor-actions button {
  min-height: 42px;
  padding: 8px 12px;
  border: 0;
  border-radius: 9px;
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

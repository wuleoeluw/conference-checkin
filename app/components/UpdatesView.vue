<script setup lang="ts">
import type {
  Session,
  SessionUpdate,
  StaffRole,
  Venue
} from '~/types/conference'

const props = defineProps<{ sessions: Session[]; venues: Venue[] }>()
const emit = defineEmits<{ published: [update: SessionUpdate] }>()
const staffId = ref('staff-001')
const staffRole = ref<StaffRole>('staff')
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
const message = ref('')
const messageType = ref<'success' | 'error' | ''>('')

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
  message.value = ''
  messageType.value = ''
  try {
    const response = await $fetch<{ data: SessionUpdate }>(
      '/api/session-updates',
      {
        method: 'POST',
        headers: {
          'x-staff-id': staffId.value.trim(),
          'x-staff-role': staffRole.value
        },
        body: {
          sessionId: form.sessionId,
          updateType: form.updateType,
          payload: payloadForUpdate()
        }
      }
    )
    emit('published', response.data)
    message.value = '場次異動已發布，參加者端將即時收到。'
    messageType.value = 'success'
  } catch (error) {
    message.value =
      error instanceof Error ? error.message : '發布異動失敗，請重試。'
    messageType.value = 'error'
  } finally {
    publishing.value = false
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
    </form>

    <p v-if="message" class="update-message" :class="messageType" role="status">
      {{ message }}
    </p>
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

.update-message {
  margin: 14px 0 0;
  padding: 14px;
  border-radius: 12px;
  font-weight: 800;
}

.update-message.success {
  color: #155d3b;
  background: #daf4e5;
}

.update-message.error {
  color: #8f1d2c;
  background: #ffe2e5;
}

@media (max-width: 420px) {
  .staff-settings {
    grid-template-columns: 1fr;
  }
}
</style>

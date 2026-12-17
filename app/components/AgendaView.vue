<script setup lang="ts">
import type {
  Session,
  SessionUpdate,
  SyncStatus,
  Venue
} from '~/types/conference'
import VenueOccupancy from '~/components/VenueOccupancy.vue'

const props = defineProps<{
  sessions: Session[]
  venues: Venue[]
  loading: boolean
  usingCache: boolean
  syncedAt: string | null
  errorMessage: string
  syncStatus: SyncStatus
  latestUpdate: SessionUpdate | null
}>()

const emit = defineEmits<{ refresh: [] }>()

function venueName(venueId: string): string {
  return props.venues.find((venue) => venue.id === venueId)?.name ?? venueId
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
  for (const session of props.sessions) {
    const date = formatSessionDate(session.startAt)
    const items = groups.get(date) ?? []
    items.push(session)
    groups.set(date, items)
  }
  return Array.from(groups.entries())
})

const updateMessage = computed(() => {
  switch (props.latestUpdate?.updateType) {
    case 'room_change':
      return '場次已更換廳別'
    case 'time_change':
      return '場次時間已調整'
    case 'speaker_change':
      return '講者已更換'
    case 'cancelled':
      return '場次已取消'
    case 'notice':
      return typeof props.latestUpdate.payload.message === 'string'
        ? props.latestUpdate.payload.message
        : '已發布新公告'
    default:
      return '已發布新公告'
  }
})

const updateTitle = computed(() =>
  props.latestUpdate?.updateType === 'notice' ? '一般公告' : '議程異動'
)
</script>

<template>
  <section>
    <header class="topbar">
      <div>
        <h1>議程</h1>
      </div>
      <button
        type="button"
        class="refresh-button"
        :disabled="loading"
        @click="emit('refresh')"
      >
        {{ loading ? '更新中' : '重新整理' }}
      </button>
    </header>

    <p v-if="usingCache" class="network-banner">目前為離線快取資料</p>
    <p v-else-if="syncedAt" class="sync-status">
      <span
        class="stream-indicator"
        :class="syncStatus"
        aria-hidden="true"
      ></span>
      {{
        syncStatus === 'connected'
          ? '定期同步中'
          : syncStatus === 'connecting'
            ? '同步中'
            : '同步中斷，重試中'
      }}
      · 最後更新：{{ formatSyncedAt(syncedAt) }}
    </p>

    <article v-if="latestUpdate" class="update-alert" role="status">
      <strong>{{ updateTitle }}</strong>
      <span>{{ updateMessage }}</span>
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

    <VenueOccupancy v-if="venues.length" :venues="venues" />
  </section>
</template>

<style scoped>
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
  .session-card {
    grid-template-columns: 56px minmax(0, 1fr);
  }
}
</style>

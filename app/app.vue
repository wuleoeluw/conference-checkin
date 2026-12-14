<script setup lang="ts">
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

const sessions = ref<Session[]>([])
const venues = ref<Venue[]>([])
const loading = ref(true)
const usingCache = ref(false)
const syncedAt = ref<string | null>(null)
const errorMessage = ref('')

const CACHE_KEY = 'conference-checkin-agenda-v1'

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

onMounted(loadAgenda)
</script>

<template>
  <main class="agenda-page">
    <NuxtRouteAnnouncer />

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
      最後更新：{{ formatSyncedAt(syncedAt) }}
    </p>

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

  .session-card {
    grid-template-columns: 56px minmax(0, 1fr);
  }
}
</style>

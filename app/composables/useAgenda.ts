import type {
  Session,
  SessionUpdate,
  StreamStatus,
  Venue,
  VenueOccupancyUpdate
} from '~/types/conference'

interface CachedAgenda {
  sessions: Session[]
  venues: Venue[]
  syncedAt: string
}

const CACHE_KEY = 'conference-checkin-agenda-v1'
const UPDATE_CURSOR_KEY = 'conference-checkin-update-cursor-v1'

export function useAgenda() {
  const sessions = ref<Session[]>([])
  const venues = ref<Venue[]>([])
  const loading = ref(true)
  const usingCache = ref(false)
  const syncedAt = ref<string | null>(null)
  const errorMessage = ref('')
  const eventStream = shallowRef<EventSource | null>(null)
  const streamStatus = ref<StreamStatus>('connecting')
  const lastEventId = ref(0)
  const latestUpdate = ref<SessionUpdate | null>(null)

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
      session.status =
        update.updateType === 'cancelled' ? 'cancelled' : 'changed'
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

    function applyVenueUpdate(update: VenueOccupancyUpdate): void {
      const index = venues.value.findIndex(
        (venue) => venue.id === update.venue.id
      )
      if (index >= 0) venues.value.splice(index, 1, update.venue)
      else venues.value.push(update.venue)
      syncedAt.value = update.updatedAt
      persistAgenda()
    }

    lastEventId.value = update.id
    latestUpdate.value = update
    syncedAt.value = new Date().toISOString()
    localStorage.setItem(UPDATE_CURSOR_KEY, String(update.id))
    persistAgenda()
  }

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
      persistAgenda()
    } catch {
      if (cached) {
        usingCache.value = true
      } else {
        errorMessage.value = '目前無法取得議程，請稍後再試。'
      }
    } finally {
      loading.value = false
    }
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
    for (const update of response.data) applySessionUpdate(update)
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
      try {
        applySessionUpdate(
          JSON.parse((event as MessageEvent<string>).data) as SessionUpdate
        )
      } catch {
        streamStatus.value = 'reconnecting'
        source.close()
        window.setTimeout(connectSessionUpdates, 1000)
      }
    })
    source.addEventListener('venue_update', (event) => {
      try {
        applyVenueUpdate(
          JSON.parse(
            (event as MessageEvent<string>).data
          ) as VenueOccupancyUpdate
        )
      } catch {
        streamStatus.value = 'reconnecting'
      }
    })
  }

  async function start(): Promise<void> {
    await loadAgenda()
    try {
      await replayMissedUpdates()
    } catch {
      streamStatus.value = 'reconnecting'
    } finally {
      connectSessionUpdates()
    }
  }

  function stop(): void {
    eventStream.value?.close()
  }

  return {
    sessions,
    venues,
    loading,
    usingCache,
    syncedAt,
    errorMessage,
    streamStatus,
    latestUpdate,
    applySessionUpdate,
    applyVenueUpdate,
    loadAgenda,
    start,
    stop
  }
}

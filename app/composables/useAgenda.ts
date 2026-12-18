import type {
  Session,
  SessionUpdate,
  SyncStatus,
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
const SYNC_INTERVAL_MS = 3000

export function useAgenda() {
  const sessions = ref<Session[]>([])
  const venues = ref<Venue[]>([])
  const loading = ref(true)
  const usingCache = ref(false)
  const syncedAt = ref<string | null>(null)
  const errorMessage = ref('')
  const syncStatus = ref<SyncStatus>('connecting')
  const lastEventId = ref(0)
  const latestUpdate = ref<SessionUpdate | null>(null)
  let syncTimer: number | undefined
  let syncing = false
  let started = false
  let hasLoadedAgenda = false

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
      if (update.updateType !== 'notice') {
        session.status =
          update.updateType === 'cancelled' ? 'cancelled' : 'changed'
      }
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

  function applyVenueUpdate(update: VenueOccupancyUpdate): void {
    const index = venues.value.findIndex(
      (venue) => venue.id === update.venue.id
    )
    if (index >= 0) venues.value.splice(index, 1, update.venue)
    else venues.value.push(update.venue)
    syncedAt.value = update.updatedAt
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
        $fetch<{ data: Session[] }>('/api/sessions', { cache: 'no-store' }),
        $fetch<{ data: Venue[] }>('/api/venues/occupancy', {
          cache: 'no-store'
        })
      ])
      sessions.value = sessionsResponse.data
      venues.value = venuesResponse.data
      usingCache.value = false
      syncedAt.value = new Date().toISOString()
      persistAgenda()
      hasLoadedAgenda = true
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

  async function syncAgenda(): Promise<void> {
    if (syncing) return
    if (!navigator.onLine) {
      syncStatus.value = 'reconnecting'
      return
    }

    syncing = true
    try {
      if (!hasLoadedAgenda) {
        await loadAgenda()
        if (!hasLoadedAgenda) {
          syncStatus.value = 'reconnecting'
          return
        }
      }

      const [updatesResponse, venuesResponse] = await Promise.all([
        $fetch<{ data: SessionUpdate[] }>(
          `/api/session-updates?since=${lastEventId.value}`,
          { cache: 'no-store' }
        ),
        $fetch<{ data: Venue[] }>('/api/venues/occupancy', {
          cache: 'no-store'
        })
      ])

      for (const update of updatesResponse.data) applySessionUpdate(update)

      const updatedAt = new Date().toISOString()
      for (const venue of venuesResponse.data) {
        const current = venues.value.find((item) => item.id === venue.id)
        if (
          !current ||
          current.name !== venue.name ||
          current.capacity !== venue.capacity ||
          current.occupied !== venue.occupied ||
          current.status !== venue.status
        ) {
          applyVenueUpdate({ venue, updatedAt })
        }
      }

      syncedAt.value = updatedAt
      usingCache.value = false
      syncStatus.value = 'connected'
    } catch {
      syncStatus.value = 'reconnecting'
    } finally {
      syncing = false
    }
  }

  function loadUpdateCursor(): void {
    const savedCursor = Number.parseInt(
      localStorage.getItem(UPDATE_CURSOR_KEY) ?? '0',
      10
    )
    lastEventId.value =
      Number.isFinite(savedCursor) && savedCursor >= 0 ? savedCursor : 0
  }

  function handleOnline(): void {
    void syncAgenda()
  }

  function handleOffline(): void {
    syncStatus.value = 'reconnecting'
  }

  function handleVisibilityChange(): void {
    if (document.visibilityState === 'visible') void syncAgenda()
  }

  async function start(): Promise<void> {
    if (started) return
    started = true
    await loadAgenda()
    loadUpdateCursor()
    await syncAgenda()

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    syncTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void syncAgenda()
    }, SYNC_INTERVAL_MS)
  }

  function stop(): void {
    if (!started) return
    started = false
    if (syncTimer !== undefined) window.clearInterval(syncTimer)
    syncTimer = undefined
    window.removeEventListener('online', handleOnline)
    window.removeEventListener('offline', handleOffline)
    document.removeEventListener('visibilitychange', handleVisibilityChange)
  }

  return {
    sessions,
    venues,
    loading,
    usingCache,
    syncedAt,
    errorMessage,
    syncStatus,
    latestUpdate,
    applySessionUpdate,
    applyVenueUpdate,
    loadAgenda,
    start,
    stop
  }
}

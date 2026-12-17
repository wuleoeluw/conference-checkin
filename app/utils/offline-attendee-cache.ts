import type { OfflineAttendee } from '~/types/conference'

const OFFLINE_ATTENDEE_CACHE_KEY = 'conference-checkin-attendee-cache-v1'
const OFFLINE_ATTENDEE_CACHE_TTL = 24 * 60 * 60 * 1000

export interface StoredOfflineAttendeeCache {
  syncedAt: string
  attendees: OfflineAttendee[]
}

function isOfflineAttendee(value: unknown): value is OfflineAttendee {
  if (typeof value !== 'object' || value === null) return false
  const attendee = value as Record<string, unknown>
  return (
    typeof attendee.registrationCode === 'string' &&
    typeof attendee.name === 'string' &&
    typeof attendee.companyName === 'string' &&
    typeof attendee.mobileLast3 === 'string' &&
    /^\d{0,3}$/.test(attendee.mobileLast3)
  )
}

export function readOfflineAttendeeCache(
  now = Date.now()
): StoredOfflineAttendeeCache | null {
  const saved = localStorage.getItem(OFFLINE_ATTENDEE_CACHE_KEY)
  if (!saved) return null

  try {
    const parsed: unknown = JSON.parse(saved)
    if (typeof parsed !== 'object' || parsed === null) {
      throw new Error('Invalid offline attendee cache')
    }
    const cache = parsed as Record<string, unknown>
    const syncedAt =
      typeof cache.syncedAt === 'string' ? Date.parse(cache.syncedAt) : NaN
    if (
      !Number.isFinite(syncedAt) ||
      syncedAt > now ||
      now - syncedAt >= OFFLINE_ATTENDEE_CACHE_TTL ||
      !Array.isArray(cache.attendees) ||
      !cache.attendees.every(isOfflineAttendee)
    ) {
      throw new Error('Expired or invalid offline attendee cache')
    }
    return {
      syncedAt: new Date(syncedAt).toISOString(),
      attendees: cache.attendees.map((attendee) => ({
        registrationCode: attendee.registrationCode,
        name: attendee.name,
        companyName: attendee.companyName,
        mobileLast3: attendee.mobileLast3
      }))
    }
  } catch {
    clearOfflineAttendeeCache()
    return null
  }
}

export function writeOfflineAttendeeCache(
  cache: StoredOfflineAttendeeCache
): void {
  localStorage.setItem(
    OFFLINE_ATTENDEE_CACHE_KEY,
    JSON.stringify({
      syncedAt: cache.syncedAt,
      attendees: cache.attendees.map((attendee) => ({
        registrationCode: attendee.registrationCode,
        name: attendee.name,
        companyName: attendee.companyName,
        mobileLast3: attendee.mobileLast3
      }))
    })
  )
}

export function clearOfflineAttendeeCache(): void {
  localStorage.removeItem(OFFLINE_ATTENDEE_CACHE_KEY)
}

export function searchOfflineAttendees(
  attendees: OfflineAttendee[],
  query: string
): OfflineAttendee[] {
  const normalized = query.trim().toLocaleLowerCase()
  if (!normalized) return []
  if (/^\d{3}$/.test(normalized)) {
    return attendees.filter((attendee) => attendee.mobileLast3 === normalized)
  }
  return attendees.filter((attendee) =>
    attendee.name.toLocaleLowerCase().includes(normalized)
  )
}

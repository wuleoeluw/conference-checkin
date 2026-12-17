import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  readOfflineAttendeeCache,
  writeOfflineAttendeeCache
} from '../app/utils/offline-attendee-cache'

const cacheKey = 'conference-checkin-attendee-cache-v1'
const syncedAt = '2026-12-16T12:00:00.000Z'
const attendee = {
  registrationCode: 'REG-2026-001',
  name: '王小明',
  companyName: '星辰科技',
  mobileLast3: '233'
}

describe('offline attendee cache', () => {
  let storage: Map<string, string>

  beforeEach(() => {
    storage = new Map()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key)
    })
  })

  it('accepts a cache until the 24-hour TTL, then removes it', () => {
    storage.set(cacheKey, JSON.stringify({ syncedAt, attendees: [attendee] }))
    const syncedAtMs = Date.parse(syncedAt)

    expect(
      readOfflineAttendeeCache(syncedAtMs + 24 * 60 * 60 * 1000 - 1)
    ).toEqual({ syncedAt, attendees: [attendee] })
    expect(
      readOfflineAttendeeCache(syncedAtMs + 24 * 60 * 60 * 1000)
    ).toBeNull()
    expect(storage.has(cacheKey)).toBe(false)
  })

  it.each([
    ['malformed JSON', '{'],
    [
      'invalid attendee data',
      JSON.stringify({
        syncedAt,
        attendees: [{ ...attendee, mobileLast3: '1234' }]
      })
    ],
    [
      'future timestamp',
      JSON.stringify({
        syncedAt: '2026-12-18T12:00:00Z',
        attendees: [attendee]
      })
    ]
  ])('clears %s cache data', (_description, saved) => {
    storage.set(cacheKey, saved)

    expect(
      readOfflineAttendeeCache(Date.parse('2026-12-17T12:00:00.000Z'))
    ).toBeNull()
    expect(storage.has(cacheKey)).toBe(false)
  })

  it('persists and returns only the approved attendee fields', () => {
    writeOfflineAttendeeCache({ syncedAt, attendees: [attendee] })

    expect(JSON.parse(storage.get(cacheKey) ?? '{}')).toEqual({
      syncedAt,
      attendees: [attendee]
    })
  })
})

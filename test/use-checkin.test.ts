import { computed, effectScope, reactive, ref, watch } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useCheckin } from '../app/composables/useCheckin'
import type { Attendee } from '../shared/types/conference'

const originalAttendee: Attendee = {
  id: 'attendee-original',
  registrationCode: 'REG-ORIGINAL',
  name: '原參加者',
  companyName: '星辰科技',
  mobile: '0912345678',
  email: null,
  status: 'registered',
  ticketQrCode: 'REG-ORIGINAL',
  checkinAt: null
}

const replacementAttendee: Attendee = {
  ...originalAttendee,
  id: 'attendee-replacement',
  registrationCode: 'REG-REPLACEMENT',
  name: '新參加者',
  ticketQrCode: 'REG-REPLACEMENT'
}

describe('useCheckin replacement flow', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('keeps a successful replacement distinct from an unconfirmed check-in', async () => {
    const storage = new Map<string, string>()
    const fetch = vi
      .fn()
      .mockResolvedValueOnce({
        data: {
          originalAttendee: { ...originalAttendee, status: 'replaced' },
          replacement: replacementAttendee,
          replacementRecord: { id: 'replacement-1' }
        }
      })
      .mockRejectedValueOnce(new Error('Failed to fetch'))

    vi.stubGlobal('ref', ref)
    vi.stubGlobal('reactive', reactive)
    vi.stubGlobal('computed', computed)
    vi.stubGlobal('watch', watch)
    vi.stubGlobal('$fetch', fetch)
    vi.stubGlobal('navigator', { onLine: true })
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value)
    })

    const scope = effectScope()
    const checkin = scope.run(() => useCheckin('counter-1'))
    if (!checkin) throw new Error('Could not initialize check-in composable')
    checkin.beginReplacement(originalAttendee)
    Object.assign(checkin.replacementForm, {
      name: replacementAttendee.name,
      mobile: replacementAttendee.mobile
    })

    await checkin.replaceSelectedAttendee()

    expect(fetch).toHaveBeenNthCalledWith(
      1,
      '/api/attendees/attendee-original/replace',
      expect.objectContaining({ method: 'POST' })
    )
    expect(fetch).toHaveBeenNthCalledWith(
      2,
      '/api/checkins',
      expect.objectContaining({ method: 'POST' })
    )
    expect(checkin.checkinMessageType.value).toBe('pending')
    expect(checkin.checkinMessage.value).toContain('換人已完成')
    expect(checkin.checkinMessage.value).toContain('報到尚未確認')
    expect(checkin.checkinMessage.value).toContain('不得發放識別證')
    expect(checkin.searchResults.value).toEqual([replacementAttendee])
    expect(checkin.searchQuery.value).toBe(replacementAttendee.name)
    expect(checkin.replacingAttendee.value).toBeNull()
    expect(checkin.queuedCheckins.value).toHaveLength(1)
    expect(checkin.queuedCheckins.value[0]).toMatchObject({
      registrationCode: replacementAttendee.registrationCode,
      status: 'pending'
    })
    scope.stop()
  })
})

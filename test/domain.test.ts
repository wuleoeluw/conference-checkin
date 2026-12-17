import { beforeEach, describe, expect, it } from 'vitest'
import {
  __resetInMemoryDataForTests,
  cancelAttendee,
  checkInByRegistrationCode,
  createSessionUpdate,
  listSessions,
  listAttendees,
  listSessionUpdates,
  replaceAttendee,
  updateVenueOccupied,
  listVenueOccupancy,
  previewImportedAttendees,
  syncImportedAttendees
} from '../server/utils/domain'
import { parseAttendeesCsv } from '../server/utils/csv'
import { hashPassword, verifyPassword } from '../server/utils/password'

describe('check-in duplication rules', () => {
  beforeEach(() => {
    __resetInMemoryDataForTests()
  })

  it('accepts first check-in and rejects duplicate check-in', () => {
    const first = checkInByRegistrationCode({
      registrationCode: 'REG-2026-001',
      channel: 'qr',
      counterId: 'counter-1',
      operatorId: 'staff-001'
    })
    expect(first.log.result).toBe('success')
    expect(first.attendee?.checkinAt).not.toBeNull()

    const second = checkInByRegistrationCode({
      registrationCode: 'REG-2026-001',
      channel: 'qr',
      counterId: 'counter-2',
      operatorId: 'staff-002'
    })
    expect(second.log.result).toBe('duplicate')
  })
})

describe('session update replay', () => {
  beforeEach(() => {
    __resetInMemoryDataForTests()
  })

  it('returns only events newer than the since cursor', () => {
    const u1 = createSessionUpdate({
      sessionId: 'sess-001',
      updateType: 'time_change',
      payload: { startAt: '2027-03-21T09:30:00+08:00' },
      staffId: 'staff-001'
    })
    const u2 = createSessionUpdate({
      sessionId: 'sess-002',
      updateType: 'room_change',
      payload: { venueId: 'venue-main' },
      staffId: 'staff-001'
    })

    expect(u2.id).toBeGreaterThan(u1.id)
    const updates = listSessionUpdates(u1.id)
    expect(updates).toHaveLength(1)
    expect(updates[0].id).toBe(u2.id)
    expect(
      listSessions().find((session) => session.id === 'sess-001')
    ).toMatchObject({
      startAt: '2027-03-21T09:30:00+08:00',
      status: 'changed'
    })
    expect(
      listSessions().find((session) => session.id === 'sess-002')
    ).toMatchObject({
      venueId: 'venue-main',
      status: 'changed'
    })
  })
})

describe('attendee replacement', () => {
  beforeEach(() => {
    __resetInMemoryDataForTests()
  })

  it('records the original attendee and prevents replacing it again', () => {
    const result = replaceAttendee({
      originalAttendeeId: 'att-001',
      name: '張大華',
      mobile: '0933111222',
      reason: '公司臨時換人',
      staffId: 'staff-001'
    })

    expect(result.originalAttendee.status).toBe('replaced')
    expect(result.replacement.companyName).toBe(
      result.originalAttendee.companyName
    )
    expect(result.replacementRecord.originalAttendeeId).toBe('att-001')
    expect(result.replacementRecord.newAttendeeId).toBe(result.replacement.id)

    const checkedInReplacement = checkInByRegistrationCode({
      registrationCode: result.replacement.registrationCode,
      channel: 'name',
      counterId: 'counter-1',
      operatorId: 'staff-001'
    })
    expect(checkedInReplacement.log.result).toBe('success')
    expect(() =>
      replaceAttendee({
        originalAttendeeId: result.replacement.id,
        name: '王小美',
        mobile: '0955222333',
        staffId: 'staff-001'
      })
    ).toThrow('ATTENDEE_NOT_REPLACEABLE')

    expect(() =>
      replaceAttendee({
        originalAttendeeId: 'att-001',
        name: '李小美',
        mobile: '0955222333',
        staffId: 'staff-001'
      })
    ).toThrow('ATTENDEE_NOT_REPLACEABLE')
  })
})

describe('attendee cancellation', () => {
  beforeEach(() => {
    __resetInMemoryDataForTests()
  })

  describe('attendee directory filtering', () => {
    beforeEach(() => {
      __resetInMemoryDataForTests()
    })

    it('filters by check-in state and status', () => {
      checkInByRegistrationCode({
        registrationCode: 'REG-2026-001',
        channel: 'qr',
        counterId: 'counter-1',
        operatorId: 'staff-001'
      })
      cancelAttendee('att-002')

      expect(listAttendees({ checkin: 'checked_in' })).toHaveLength(1)
      expect(listAttendees({ status: 'cancelled' })).toHaveLength(1)
      expect(
        listAttendees({ query: '星辰', checkin: 'checked_in' }).map(
          (attendee) => attendee.id
        )
      ).toEqual(['att-001'])
    })
  })

  it('prevents a cancelled attendee from checking in', () => {
    const cancelled = cancelAttendee('att-001')
    expect(cancelled.status).toBe('cancelled')

    const result = checkInByRegistrationCode({
      registrationCode: 'REG-2026-001',
      channel: 'qr',
      counterId: 'counter-1',
      operatorId: 'staff-001'
    })
    expect(result.log.result).toBe('not_found')
    expect(result.attendee?.checkinAt).toBeNull()
  })

  it('does not cancel an attendee who already checked in', () => {
    checkInByRegistrationCode({
      registrationCode: 'REG-2026-001',
      channel: 'qr',
      counterId: 'counter-1',
      operatorId: 'staff-001'
    })
    expect(() => cancelAttendee('att-001')).toThrow(
      'ATTENDEE_ALREADY_CHECKED_IN'
    )
  })
})

describe('attendee CSV parsing', () => {
  it('supports Excel CSV quoting, line endings, and UTF-8 BOM', () => {
    const records = parseAttendeesCsv(
      '\uFEFFname,company_name,mobile,email\r\n"王,小明","星辰,科技",0911222333,ming@example.com\r\n'
    )

    expect(records).toEqual([
      {
        name: '王,小明',
        companyName: '星辰,科技',
        mobile: '0911222333',
        email: 'ming@example.com'
      }
    ])
  })

  it('rejects an invalid row with its CSV row number', () => {
    expect(() =>
      parseAttendeesCsv('name,company_name,mobile\n王小明,,0911222333')
    ).toThrow('CSV_ROW_INVALID_2')
  })

  it('reads an optional registration code for safe re-import', () => {
    const records = parseAttendeesCsv(
      'registration_code,name,company_name,mobile\nREG-2026-001,王小明,星辰科技,0911222333'
    )
    expect(records[0].registrationCode).toBe('REG-2026-001')
  })
})

describe('attendee import synchronization', () => {
  beforeEach(() => {
    __resetInMemoryDataForTests()
  })

  it('updates matching attendees without creating duplicates', () => {
    const record = {
      registrationCode: 'REG-2026-001',
      name: '王小明',
      companyName: '星辰科技股份有限公司',
      mobile: '0911222333',
      email: 'updated@example.com'
    }

    expect(previewImportedAttendees([record])[0].action).toBe('update')
    const imported = syncImportedAttendees([record])
    expect(imported[0].action).toBe('update')
    expect(imported[0].attendee.companyName).toBe('星辰科技股份有限公司')
    expect(previewImportedAttendees([record])[0].action).toBe('unchanged')
  })
})

describe('staff authentication', () => {
  it('creates verifiable password hashes', () => {
    const hash = hashPassword('secret-password', 'fixed-test-salt')
    expect(hash).toMatch(/^scrypt\$fixed-test-salt\$/)
    expect(verifyPassword('secret-password', hash)).toBe(true)
    expect(verifyPassword('wrong-password', hash)).toBe(false)
  })
})

describe('venue occupancy', () => {
  beforeEach(() => {
    __resetInMemoryDataForTests()
  })

  it('updates valid occupancy and rejects values over capacity', () => {
    updateVenueOccupied('venue-b', 130)
    expect(
      listVenueOccupancy().find((venue) => venue.id === 'venue-b')
    ).toMatchObject({ occupied: 130, status: 'near_full' })

    expect(() => updateVenueOccupied('venue-b', 151)).toThrow(
      'VENUE_OCCUPIED_INVALID'
    )
  })
})

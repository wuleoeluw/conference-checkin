import { ref } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useAgenda } from '../app/composables/useAgenda'
import type { Session, SessionUpdate } from '../shared/types/conference'

describe('useAgenda session updates', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('keeps the session status for notices and still publishes the notice', () => {
    vi.stubGlobal('ref', ref)
    vi.stubGlobal('localStorage', { setItem: vi.fn() })

    const agenda = useAgenda()
    const session: Session = {
      id: 'session-1',
      title: 'Keynote',
      speakerName: 'Speaker',
      venueId: 'venue-1',
      startAt: '2027-03-21T09:00:00+08:00',
      endAt: '2027-03-21T10:00:00+08:00',
      status: 'scheduled'
    }
    const notice: SessionUpdate = {
      id: 1,
      sessionId: session.id,
      updateType: 'notice',
      payload: { message: '入口改至東側' },
      createdByStaffId: 'staff-1',
      createdAt: '2027-03-20T12:00:00+08:00'
    }
    agenda.sessions.value = [session]

    agenda.applySessionUpdate(notice)

    expect(session.status).toBe('scheduled')
    expect(agenda.latestUpdate.value).toEqual(notice)
  })
})

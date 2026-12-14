export interface Session {
  id: string
  title: string
  speakerName: string
  venueId: string
  startAt: string
  endAt: string
  status: 'scheduled' | 'changed' | 'cancelled'
}

export interface Venue {
  id: string
  name: string
  capacity: number
  occupied: number
  status: 'available' | 'near_full' | 'full'
}

export interface Attendee {
  id: string
  registrationCode: string
  name: string
  companyName: string
  mobile: string
  email: string | null
  status: 'registered' | 'cancelled' | 'replaced'
  ticketQrCode: string
  checkinAt: string | null
}

export interface SessionUpdate {
  id: number
  sessionId: string
  updateType:
    'room_change' | 'time_change' | 'speaker_change' | 'cancelled' | 'notice'
  payload: Record<string, unknown>
  createdByStaffId: string
  createdAt: string
}

export type StaffRole = 'staff' | 'admin'
export interface AuthStaff {
  id: string
  name: string
  role: StaffRole
}
export type StreamStatus = 'connecting' | 'connected' | 'reconnecting'

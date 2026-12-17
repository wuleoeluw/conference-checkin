export type AttendeeStatus = 'registered' | 'cancelled' | 'replaced'
export type CheckinChannel = 'qr' | 'name' | 'mobile'
export type CheckinResult = 'success' | 'duplicate' | 'not_found'
export type SessionStatus = 'scheduled' | 'changed' | 'cancelled'
export type SessionUpdateType =
  'room_change' | 'time_change' | 'speaker_change' | 'cancelled' | 'notice'
export type StaffRole = 'staff' | 'admin'
export type SyncStatus = 'connecting' | 'connected' | 'reconnecting'

export interface Attendee {
  id: string
  registrationCode: string
  name: string
  companyName: string
  mobile: string
  email: string | null
  status: AttendeeStatus
  ticketQrCode: string
  checkinAt: string | null
}

export interface OfflineAttendee {
  registrationCode: string
  name: string
  companyName: string
  mobileLast3: string
}

export interface AttendeeReplacement {
  id: string
  originalAttendeeId: string
  newAttendeeId: string
  reason: string | null
  replacedByStaffId: string
  replacedAt: string
}

export interface CheckinLog {
  id: string
  attendeeId: string | null
  channel: CheckinChannel
  result: CheckinResult
  counterId: string
  operatorId: string
  createdAt: string
}

export interface Venue {
  id: string
  name: string
  capacity: number
  occupied: number
}

export interface Session {
  id: string
  title: string
  speakerName: string
  venueId: string
  startAt: string
  endAt: string
  status: SessionStatus
}

export interface SessionUpdate {
  id: number
  sessionId: string
  updateType: SessionUpdateType
  payload: Record<string, unknown>
  createdByStaffId: string
  createdAt: string
}

export interface VenueOccupancy extends Venue {
  status: 'available' | 'near_full' | 'full'
}

export interface VenueOccupancyUpdate {
  venue: VenueOccupancy
  updatedAt: string
}

export interface AuthStaff {
  id: string
  name: string
  role: StaffRole
  counterId: string
}

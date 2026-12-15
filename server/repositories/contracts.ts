import type {
  AttendeeStatus,
  CheckinChannel,
  SessionUpdateType
} from '../../shared/types/conference'

export interface CreateAttendeeInput {
  registrationCode?: string
  name: string
  companyName: string
  mobile: string
  email?: string | null
}

export type ImportAction = 'create' | 'update' | 'unchanged' | 'conflict'

export interface ImportPreviewItem {
  record: CreateAttendeeInput
  action: ImportAction
  attendee: import('../../shared/types/conference').Attendee | null
  message?: string
}

export interface ReplaceAttendeeInput {
  originalAttendeeId: string
  name: string
  mobile: string
  email?: string | null
  reason?: string
  staffId: string
}

export interface CheckinInput {
  registrationCode: string
  channel: CheckinChannel
  counterId: string
  operatorId: string
}

export interface ListAttendeeFilters {
  query?: string
  status?: AttendeeStatus
  checkin?: 'checked_in' | 'not_checked_in'
}

export interface CreateSessionUpdateInput {
  sessionId: string
  updateType: SessionUpdateType
  payload: Record<string, unknown>
  staffId: string
}

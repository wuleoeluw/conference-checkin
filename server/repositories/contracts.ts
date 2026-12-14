import type {
  CheckinChannel,
  SessionUpdateType
} from '../../shared/types/conference'

export interface CreateAttendeeInput {
  name: string
  companyName: string
  mobile: string
  email?: string | null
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

export interface CreateSessionUpdateInput {
  sessionId: string
  updateType: SessionUpdateType
  payload: Record<string, unknown>
  staffId: string
}

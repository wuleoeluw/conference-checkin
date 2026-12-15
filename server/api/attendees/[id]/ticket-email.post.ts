import { createError, getRouterParam } from 'h3'
import { requireStaff } from '../../../utils/auth'
import { findAttendee } from '../../../utils/persistence'
import { sendTicketEmail } from '../../../utils/ticket-email'

export default defineEventHandler(async (event) => {
  requireStaff(event)
  const attendeeId = getRouterParam(event, 'id')
  if (!attendeeId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Missing attendee id in route.'
    })
  }

  const attendee = await findAttendee(attendeeId)
  if (!attendee) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Attendee not found.'
    })
  }
  if (!attendee.email) {
    throw createError({
      statusCode: 400,
      statusMessage: '此參加者尚未填寫 Email，無法寄送憑證。'
    })
  }

  try {
    const sent = await sendTicketEmail(attendee)
    return {
      data: {
        attendeeId: attendee.id,
        email: attendee.email,
        messageId: sent.messageId,
        sentAt: new Date().toISOString()
      }
    }
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === 'RESEND_API_KEY_MISSING' ||
        error.message === 'TICKET_EMAIL_FROM_MISSING')
    ) {
      throw createError({
        statusCode: 500,
        statusMessage:
          '尚未設定寄信環境變數，請檢查 RESEND_API_KEY 與 TICKET_EMAIL_FROM。'
      })
    }
    if (
      error instanceof Error &&
      error.message.startsWith('TICKET_EMAIL_SEND_FAILED')
    ) {
      throw createError({
        statusCode: 502,
        statusMessage: '寄送憑證失敗，請稍後重試或檢查寄信服務設定。'
      })
    }
    throw error
  }
})

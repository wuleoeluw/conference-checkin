import QRCode from 'qrcode'
import type { Attendee } from '../../shared/types/conference'

interface TicketEmailResult {
  messageId: string
}

function requireEnv(name: 'RESEND_API_KEY' | 'TICKET_EMAIL_FROM'): string {
  const value = process.env[name]?.trim()
  if (!value) {
    throw new Error(`${name}_MISSING`)
  }
  return value
}

function buildTicketEmailHtml(attendee: Attendee, qrDataUrl: string): string {
  return `
  <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #172033; line-height: 1.6;">
    <h2 style="margin: 0 0 8px;">年度產業研討會報到憑證</h2>
    <p style="margin: 0 0 12px;">您好，${attendee.name}，以下是您的報到 QR code。</p>
    <p style="margin: 0 0 6px;"><strong>公司：</strong>${attendee.companyName || '參加者'}</p>
    <p style="margin: 0 0 14px;"><strong>報名編號：</strong>${attendee.registrationCode}</p>
    <img src="${qrDataUrl}" alt="${attendee.name} 的報到 QR code" width="220" height="220" />
    <p style="margin: 14px 0 0; color: #69738a;">報到時請出示此 QR code；若遺失可於櫃台補發。</p>
  </div>
  `.trim()
}

export async function sendTicketEmail(
  attendee: Attendee
): Promise<TicketEmailResult> {
  if (!attendee.email) {
    throw new Error('ATTENDEE_EMAIL_MISSING')
  }

  const apiKey = requireEnv('RESEND_API_KEY')
  const from = requireEnv('TICKET_EMAIL_FROM')
  const qrDataUrl = await QRCode.toDataURL(attendee.ticketQrCode, {
    width: 320,
    margin: 2,
    color: { dark: '#172033', light: '#ffffff' }
  })

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      from,
      to: [attendee.email],
      subject: `【年度產業研討會】報到憑證 ${attendee.registrationCode}`,
      html: buildTicketEmailHtml(attendee, qrDataUrl)
    })
  })

  const payload = (await response.json().catch(() => null)) as {
    id?: string
    error?: { message?: string }
  } | null

  if (!response.ok || !payload?.id) {
    throw new Error(
      payload?.error?.message
        ? `TICKET_EMAIL_SEND_FAILED:${payload.error.message}`
        : 'TICKET_EMAIL_SEND_FAILED'
    )
  }

  return { messageId: payload.id }
}

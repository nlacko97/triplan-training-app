import { Resend } from 'resend'

/**
 * Mailer. When RESEND_API_KEY is not set (dev / Phase 0), logs the message to
 * console instead of sending. Phase 7 wires the real provider.
 */

type MailMessage = {
  to: string
  subject: string
  text: string
  html?: string
}

let _resend: Resend | undefined

export async function sendMail(message: MailMessage): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY
  const from = process.env.RESEND_FROM_EMAIL ?? 'onboarding@triplan.local'

  if (!apiKey) {
    console.log('[mailer:dev] (no RESEND_API_KEY — logging instead of sending)')
    console.log(`  to:      ${message.to}`)
    console.log(`  from:    ${from}`)
    console.log(`  subject: ${message.subject}`)
    console.log(`  body:\n${message.text}`)
    return
  }

  if (!_resend) _resend = new Resend(apiKey)

  const { error } = await _resend.emails.send({
    from,
    to: message.to,
    subject: message.subject,
    text: message.text,
    html: message.html,
  })

  if (error) {
    throw new Error(`Resend send failed: ${error.message}`)
  }
}

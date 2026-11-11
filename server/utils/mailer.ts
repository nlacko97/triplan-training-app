import { Resend } from 'resend'
import type { Transporter } from 'nodemailer'

/**
 * Mailer with three transports, picked from the environment in this order:
 *
 *   1. SMTP_URL set (e.g. `smtp://localhost:1025`): send over SMTP. In dev this
 *      points at Mailpit (`docker compose up -d mailpit`, inbox at
 *      http://localhost:8025), so every email the app sends lands in a local
 *      inbox you can open, and nothing reaches a real address. It wins over
 *      Resend on purpose: `.env` carries a real RESEND_API_KEY.
 *   2. RESEND_API_KEY set: send through Resend (production).
 *   3. Neither: log the message to the console.
 */

export type MailMessage = {
  to: string
  subject: string
  text: string
  html?: string
}

export type MailTransport = 'smtp' | 'resend' | 'log'

export function mailTransport(env: Record<string, string | undefined> = process.env): MailTransport {
  if (env.SMTP_URL) return 'smtp'
  if (env.RESEND_API_KEY) return 'resend'
  return 'log'
}

let _resend: Resend | undefined
let _smtp: { url: string; transporter: Transporter } | undefined

async function smtpTransporter(url: string): Promise<Transporter> {
  if (_smtp?.url === url) return _smtp.transporter
  const nodemailer = await import('nodemailer')
  const transporter = nodemailer.createTransport(url)
  _smtp = { url, transporter }
  return transporter
}

export async function sendMail(message: MailMessage): Promise<void> {
  const from = process.env.RESEND_FROM_EMAIL ?? 'onboarding@triplan.local'
  const transport = mailTransport()

  if (transport === 'smtp') {
    const t = await smtpTransporter(process.env.SMTP_URL!)
    await t.sendMail({ from, to: message.to, subject: message.subject, text: message.text, html: message.html })
    return
  }

  if (transport === 'log') {
    console.log('[mailer:dev] (no SMTP_URL or RESEND_API_KEY — logging instead of sending)')
    console.log(`  to:      ${message.to}`)
    console.log(`  from:    ${from}`)
    console.log(`  subject: ${message.subject}`)
    console.log(`  body:\n${message.text}`)
    return
  }

  if (!_resend) _resend = new Resend(process.env.RESEND_API_KEY)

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

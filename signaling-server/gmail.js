const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const GMAIL_SEND_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send'

function stripHeaderControls(value) {
  return String(value || '').replace(/[\r\n\u0000-\u001f\u007f]/g, ' ').trim()
}

function encodeMimeWord(text) {
  const clean = stripHeaderControls(text)
  if (/^[\x20-\x7e]*$/.test(clean)) return clean
  return `=?UTF-8?B?${Buffer.from(clean, 'utf8').toString('base64')}?=`
}

function buildRawEmail({ from, to, subject, text, html }) {
  const boundary = `pv-otp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  const headers = [
    ...(from ? [`From: ${stripHeaderControls(from)}`] : []),
    `To: ${stripHeaderControls(to)}`,
    `Subject: ${encodeMimeWord(subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ]
  const body = [
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(text, 'utf8').toString('base64'),
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(html, 'utf8').toString('base64'),
    `--${boundary}--`,
  ]
  return Buffer.from(`${headers.join('\r\n')}\r\n\r\n${body.join('\r\n')}`, 'utf8').toString('base64url')
}

export class GmailSender {
  constructor(config = {}) {
    this.clientId = config.clientId || process.env.GMAIL_CLIENT_ID || process.env.GOOGLE_DRIVE_CLIENT_ID || ''
    this.clientSecret = config.clientSecret || process.env.GMAIL_CLIENT_SECRET || process.env.GOOGLE_DRIVE_CLIENT_SECRET || ''
    this.refreshToken = config.refreshToken || process.env.GMAIL_REFRESH_TOKEN || process.env.GOOGLE_GMAIL_REFRESH_TOKEN || ''
    this.from = config.from || process.env.GMAIL_FROM || ''
    this.tokenUrl = config.tokenUrl || TOKEN_URL
    this.sendUrl = config.sendUrl || GMAIL_SEND_URL

    this.accessToken = ''
    this.accessTokenExpiresAt = 0
  }

  isEnabled() {
    return Boolean(this.clientId && this.clientSecret && this.refreshToken)
  }

  async getAccessToken() {
    if (this.accessToken && Date.now() < this.accessTokenExpiresAt - 60_000) {
      return this.accessToken
    }
    const body = new URLSearchParams({
      client_id: this.clientId,
      client_secret: this.clientSecret,
      refresh_token: this.refreshToken,
      grant_type: 'refresh_token',
    })
    const res = await fetch(this.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    })
    if (!res.ok) {
      const errText = await res.text().catch(() => '')
      throw new Error(`Gmail OAuth token refresh failed (${res.status}): ${errText.slice(0, 200)}`)
    }
    const data = await res.json()
    if (!data.access_token) throw new Error('Gmail OAuth response missing access_token')
    this.accessToken = data.access_token
    this.accessTokenExpiresAt = Date.now() + (Number(data.expires_in) || 3600) * 1000
    return this.accessToken
  }

  async sendEmail({ to, subject, text, html }, retried = false) {
    if (!this.isEnabled()) {
      throw new Error('Gmail OTP is not configured on the server')
    }
    const token = await this.getAccessToken()
    const raw = buildRawEmail({
      from: this.from,
      to,
      subject,
      text,
      html,
    })
    const res = await fetch(this.sendUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw }),
    })
    if (res.status === 401 && !retried) {
      this.accessToken = ''
      this.accessTokenExpiresAt = 0
      return this.sendEmail({ to, subject, text, html }, true)
    }
    if (!res.ok) {
      const errText = await res.text().catch(() => '')
      throw new Error(`Gmail API send failed (${res.status}): ${errText.slice(0, 240)}`)
    }
    return res.json()
  }

  async sendOtpEmail({ to, displayName, code, ttlMinutes = 5 }) {
    const safeName = stripHeaderControls(displayName || 'there')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
    const subject = `${code} is your PengiVerse login code`
    const text = [
      `Hi ${displayName || 'there'},`,
      '',
      `Your PengiVerse one-time login code is: ${code}`,
      '',
      `This code expires in ${ttlMinutes} minutes and can only be used once.`,
      'If you did not request this login, you can safely ignore this email.',
    ].join('\n')
    const html = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 440px; margin: 0 auto; padding: 28px 24px; background: #0f1119; color: #f1f3fa; border-radius: 16px; border: 1px solid rgba(255,255,255,0.1);">
        <p style="margin: 0 0 8px; font-size: 12px; letter-spacing: 0.14em; text-transform: uppercase; color: #9187ff; font-weight: 700;">PengiVerse</p>
        <h2 style="margin: 0 0 12px; font-size: 20px; color: #ffffff;">Your sign-in code</h2>
        <p style="margin: 0 0 20px; font-size: 14px; color: #b5bacd; line-height: 1.5;">Hi ${safeName}, enter this 6-digit code to sign in to your private chat:</p>
        <div style="padding: 16px 20px; border-radius: 12px; background: rgba(124, 114, 242, 0.16); border: 1px solid rgba(124, 114, 242, 0.45); text-align: center; font-size: 32px; font-weight: 700; letter-spacing: 0.28em; color: #ffffff; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;">${code}</div>
        <p style="margin: 20px 0 0; font-size: 12px; color: #8d91a1; line-height: 1.5;">Expires in ${ttlMinutes} minutes · Single use only.<br>If you didn't request this, you can safely ignore this email.</p>
      </div>
    `.trim()
    return this.sendEmail({ to, subject, text, html })
  }
}

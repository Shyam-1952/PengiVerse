const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const DRIVE_API = 'https://www.googleapis.com/drive/v3'
const DRIVE_UPLOAD = 'https://www.googleapis.com/upload/drive/v3'
const APP_FOLDER_NAME = 'PengiVerse'
const MEDIA_FOLDER_NAME = 'media'
const MESSAGES_FILE_NAME = 'messages.json'
const MAX_MESSAGES_STORED = 5000

export class DriveStorage {
  constructor(config = {}) {
    this.clientId = config.clientId || process.env.GOOGLE_DRIVE_CLIENT_ID || ''
    this.clientSecret = config.clientSecret || process.env.GOOGLE_DRIVE_CLIENT_SECRET || ''
    this.refreshToken = config.refreshToken || process.env.GOOGLE_DRIVE_REFRESH_TOKEN || ''
    this.configuredFolderId = config.folderId || process.env.GOOGLE_DRIVE_FOLDER_ID || ''
    this.tokenUrl = config.tokenUrl || process.env.GOOGLE_DRIVE_TOKEN_URL || TOKEN_URL
    this.apiBase = config.apiBase || process.env.GOOGLE_DRIVE_API_BASE || DRIVE_API
    this.uploadBase = config.uploadBase || process.env.GOOGLE_DRIVE_UPLOAD_BASE || DRIVE_UPLOAD

    this.accessToken = ''
    this.accessTokenExpiresAt = 0
    this.appFolderId = this.configuredFolderId || ''
    this.mediaFolderId = ''
    this.messagesFileId = ''
    this.writeQueue = Promise.resolve()
    this.mediaFileIdCache = new Map()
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
      throw new Error(`Google OAuth token refresh failed (${res.status}): ${errText.slice(0, 200)}`)
    }
    const data = await res.json()
    if (!data.access_token) throw new Error('Google OAuth response missing access_token')
    this.accessToken = data.access_token
    this.accessTokenExpiresAt = Date.now() + (Number(data.expires_in) || 3600) * 1000
    return this.accessToken
  }

  async driveFetch(url, options = {}, retried = false) {
    const token = await this.getAccessToken()
    const headers = new Headers(options.headers || {})
    headers.set('Authorization', `Bearer ${token}`)
    const res = await fetch(url, { ...options, headers })
    if (res.status === 401 && !retried) {
      this.accessToken = ''
      this.accessTokenExpiresAt = 0
      return this.driveFetch(url, options, true)
    }
    return res
  }

  async findFile(name, parentId, mimeType) {
    const esc = value => String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'")
    const clauses = [`name = '${esc(name)}'`, 'trashed = false']
    if (parentId) clauses.push(`'${esc(parentId)}' in parents`)
    if (mimeType) clauses.push(`mimeType = '${esc(mimeType)}'`)
    const q = encodeURIComponent(clauses.join(' and '))
    const res = await this.driveFetch(`${this.apiBase}/files?q=${q}&fields=files(id,name,mimeType)&pageSize=5`)
    if (!res.ok) throw new Error(`Drive search failed (${res.status})`)
    const data = await res.json()
    return data.files?.[0]?.id || ''
  }

  async createFolder(name, parentId) {
    const meta = {
      name,
      mimeType: 'application/vnd.google-apps.folder',
      ...(parentId ? { parents: [parentId] } : {}),
    }
    const res = await this.driveFetch(`${this.apiBase}/files?fields=id`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(meta),
    })
    if (!res.ok) throw new Error(`Drive folder create failed (${res.status})`)
    const data = await res.json()
    return data.id
  }

  async ensureAppFolder() {
    if (this.appFolderId) return this.appFolderId
    const existing = await this.findFile(APP_FOLDER_NAME, '', 'application/vnd.google-apps.folder')
    this.appFolderId = existing || await this.createFolder(APP_FOLDER_NAME, '')
    return this.appFolderId
  }

  async ensureMediaFolder() {
    if (this.mediaFolderId) return this.mediaFolderId
    const parent = await this.ensureAppFolder()
    const existing = await this.findFile(MEDIA_FOLDER_NAME, parent, 'application/vnd.google-apps.folder')
    this.mediaFolderId = existing || await this.createFolder(MEDIA_FOLDER_NAME, parent)
    return this.mediaFolderId
  }

  async ensureMessagesFile() {
    if (this.messagesFileId) return this.messagesFileId
    const parent = await this.ensureAppFolder()
    const existing = await this.findFile(MESSAGES_FILE_NAME, parent, '')
    if (existing) {
      this.messagesFileId = existing
      return existing
    }
    const fileId = await this.uploadMultipart({
      name: MESSAGES_FILE_NAME,
      mimeType: 'application/json',
      parentId: parent,
      body: Buffer.from('[]', 'utf8'),
    })
    this.messagesFileId = fileId
    return fileId
  }

  async uploadMultipart({ name, mimeType, parentId, body }) {
    const boundary = `pengiverse-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
    const metadata = JSON.stringify({
      name,
      ...(parentId ? { parents: [parentId] } : {}),
    })
    const prefix = Buffer.from(
      `--${boundary}\r\n` +
      'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
      `${metadata}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: ${mimeType || 'application/octet-stream'}\r\n\r\n`,
      'utf8',
    )
    const suffix = Buffer.from(`\r\n--${boundary}--`, 'utf8')
    const combined = Buffer.concat([prefix, Buffer.from(body), suffix])
    const res = await this.driveFetch(`${this.uploadBase}/files?uploadType=multipart&fields=id`, {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
        'Content-Length': String(combined.length),
      },
      body: combined,
    })
    if (!res.ok) {
      const errText = await res.text().catch(() => '')
      throw new Error(`Drive upload failed (${res.status}): ${errText.slice(0, 200)}`)
    }
    const data = await res.json()
    return data.id
  }

  async updateFileContent(fileId, body, mimeType = 'application/json') {
    const buf = Buffer.isBuffer(body) ? body : Buffer.from(body)
    const res = await this.driveFetch(`${this.uploadBase}/files/${encodeURIComponent(fileId)}?uploadType=media`, {
      method: 'PATCH',
      headers: {
        'Content-Type': mimeType,
        'Content-Length': String(buf.length),
      },
      body: buf,
    })
    if (res.status === 404 && fileId === this.messagesFileId) {
      this.messagesFileId = ''
      const recreated = await this.ensureMessagesFile()
      return this.updateFileContent(recreated, buf, mimeType)
    }
    if (!res.ok) {
      const errText = await res.text().catch(() => '')
      throw new Error(`Drive update failed (${res.status}): ${errText.slice(0, 200)}`)
    }
  }

  async loadMessages() {
    if (!this.isEnabled()) return []
    const fileId = await this.ensureMessagesFile()
    const res = await this.driveFetch(`${this.apiBase}/files/${encodeURIComponent(fileId)}?alt=media`)
    if (res.status === 404) {
      this.messagesFileId = ''
      return []
    }
    if (!res.ok) throw new Error(`Drive messages read failed (${res.status})`)
    const text = await res.text()
    try {
      const parsed = JSON.parse(text)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }

  appendMessage(record) {
    if (!this.isEnabled()) return Promise.resolve(false)
    const job = this.writeQueue.then(async () => {
      const existing = await this.loadMessages()
      if (existing.some(item => item?.id === record.id)) return true
      const next = [...existing, record].slice(-MAX_MESSAGES_STORED)
      const fileId = await this.ensureMessagesFile()
      await this.updateFileContent(fileId, Buffer.from(JSON.stringify(next), 'utf8'), 'application/json')
      return true
    })
    this.writeQueue = job.catch(() => undefined)
    return job
  }

  async uploadMediaStream(id, bodyBuffer) {
    if (!this.isEnabled()) throw new Error('Google Drive storage is not configured')
    const safeId = sanitizeMediaId(id)
    const folderId = await this.ensureMediaFolder()
    const fileName = `${safeId}.enc`
    const existingId = this.mediaFileIdCache.get(safeId) || await this.findFile(fileName, folderId, '')
    if (existingId) {
      await this.updateFileContent(existingId, bodyBuffer, 'application/octet-stream')
      this.mediaFileIdCache.set(safeId, existingId)
      return existingId
    }
    const createdId = await this.uploadMultipart({
      name: fileName,
      mimeType: 'application/octet-stream',
      parentId: folderId,
      body: bodyBuffer,
    })
    this.mediaFileIdCache.set(safeId, createdId)
    return createdId
  }

  async downloadMedia(id) {
    if (!this.isEnabled()) return null
    const safeId = sanitizeMediaId(id)
    let fileId = this.mediaFileIdCache.get(safeId) || ''
    if (!fileId) {
      const folderId = await this.ensureMediaFolder()
      fileId = await this.findFile(`${safeId}.enc`, folderId, '')
      if (fileId) this.mediaFileIdCache.set(safeId, fileId)
    }
    if (!fileId) return null
    const res = await this.driveFetch(`${this.apiBase}/files/${encodeURIComponent(fileId)}?alt=media`)
    if (res.status === 404) {
      this.mediaFileIdCache.delete(safeId)
      return null
    }
    if (!res.ok) throw new Error(`Drive media download failed (${res.status})`)
    return Buffer.from(await res.arrayBuffer())
  }
}

export function sanitizeMediaId(id) {
  const cleaned = String(id || '').replace(/[^a-zA-Z0-9_-]/g, '')
  if (!cleaned) throw new Error('Invalid media id')
  return cleaned
}

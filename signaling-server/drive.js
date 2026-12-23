import fs from 'node:fs'

const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const DRIVE_API = 'https://www.googleapis.com/drive/v3'
const DRIVE_UPLOAD = 'https://www.googleapis.com/upload/drive/v3'
const APP_FOLDER_NAME = 'PengiVerse'
const MEDIA_FOLDER_NAME = 'media'
const WATCH_FOLDER_NAME = 'Watch_Together'
const MESSAGES_FILE_NAME = 'messages.json'
const PROFILES_FILE_NAME = 'profiles.json'
const SCHEDULED_FILE_NAME = 'scheduled.json'
const CALL_LOGS_FILE_NAME = 'call_logs.json'
const MAX_MESSAGES_STORED = 5000
const RESUMABLE_THRESHOLD_BYTES = 5 * 1024 * 1024 // Stream via resumable upload above 5 MB
const RESUMABLE_CHUNK_BYTES = 8 * 1024 * 1024 // Must be multiple of 256 KB per Google Drive spec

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
    this.appFolderPromise = null
    this.mediaFolderId = ''
    this.mediaFolderPromise = null
    this.watchFolderId = ''
    this.watchFolderPromise = null
    this.userFolderCache = new Map()
    this.folderPromises = new Map()
    this.messagesFileId = ''
    this.messagesFilePromise = null
    this.profilesFileId = ''
    this.profilesFilePromise = null
    this.scheduledFileId = ''
    this.scheduledFilePromise = null
    this.callLogsFileId = ''
    this.callLogsFilePromise = null
    this.writeQueue = Promise.resolve()
    this.profilesWriteQueue = Promise.resolve()
    this.scheduledWriteQueue = Promise.resolve()
    this.callLogsWriteQueue = Promise.resolve()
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
    const res = await this.driveFetch(`${this.apiBase}/files?q=${q}&fields=files(id,name,mimeType)&orderBy=createdTime%20asc&pageSize=5`)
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
    if (!this.appFolderPromise) {
      this.appFolderPromise = (async () => {
        const existing = await this.findFile(APP_FOLDER_NAME, '', 'application/vnd.google-apps.folder')
        this.appFolderId = existing || await this.createFolder(APP_FOLDER_NAME, '')
        return this.appFolderId
      })().finally(() => { this.appFolderPromise = null })
    }
    return this.appFolderPromise
  }

  async ensureMediaFolder() {
    if (this.mediaFolderId) return this.mediaFolderId
    if (!this.mediaFolderPromise) {
      this.mediaFolderPromise = (async () => {
        const parent = await this.ensureAppFolder()
        const existing = await this.findFile(MEDIA_FOLDER_NAME, parent, 'application/vnd.google-apps.folder')
        this.mediaFolderId = existing || await this.createFolder(MEDIA_FOLDER_NAME, parent)
        return this.mediaFolderId
      })().finally(() => { this.mediaFolderPromise = null })
    }
    return this.mediaFolderPromise
  }

  async ensureWatchFolder() {
    if (this.watchFolderId) return this.watchFolderId
    if (!this.watchFolderPromise) {
      this.watchFolderPromise = (async () => {
        const parent = await this.ensureAppFolder()
        const existing = await this.findFile(WATCH_FOLDER_NAME, parent, 'application/vnd.google-apps.folder')
        this.watchFolderId = existing || await this.createFolder(WATCH_FOLDER_NAME, parent)
        return this.watchFolderId
      })().finally(() => { this.watchFolderPromise = null })
    }
    return this.watchFolderPromise
  }

  async listWatchVideos() {
    if (!this.isEnabled()) return []
    const folderId = await this.ensureWatchFolder()
    const esc = value => String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'")
    const q = encodeURIComponent(`'${esc(folderId)}' in parents and trashed = false and mimeType != 'application/vnd.google-apps.folder'`)
    const res = await this.driveFetch(
      `${this.apiBase}/files?q=${q}&fields=files(id,name,mimeType,size,modifiedTime)&orderBy=modifiedTime%20desc&pageSize=100`,
    )
    if (res.status === 404) {
      this.watchFolderId = ''
      return []
    }
    if (!res.ok) throw new Error(`Drive Watch_Together list failed (${res.status})`)
    const data = await res.json()
    return (data.files || []).map(f => ({
      id: f.id,
      name: f.name || 'video',
      mimeType: f.mimeType || 'video/mp4',
      size: Number(f.size || 0),
      modifiedTime: f.modifiedTime || '',
    }))
  }

  async uploadWatchVideoFromFile({ fileName, mimeType, filePath, totalSize, uploader }) {
    if (!this.isEnabled()) throw new Error('Google Drive storage is not configured')
    const folderId = await this.ensureWatchFolder()
    const safeName = String(fileName || 'video.mp4').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').trim() || 'video.mp4'
    const resolvedMime = mimeType && mimeType.includes('/') ? mimeType : 'video/mp4'
    const appProperties = { pengiverseWatch: '1', uploadedBy: uploader === 'Shyam' ? 'Shyam' : 'Penguin' }

    let fileId
    if (totalSize > RESUMABLE_THRESHOLD_BYTES) {
      fileId = await this.uploadResumableFromFile({
        name: safeName,
        mimeType: resolvedMime,
        parentId: folderId,
        appProperties,
        filePath,
        totalSize,
      })
    } else {
      const bodyBuffer = fs.readFileSync(filePath)
      fileId = await this.uploadMultipart({
        name: safeName,
        mimeType: resolvedMime,
        parentId: folderId,
        appProperties,
        body: bodyBuffer,
      })
    }
    return {
      id: fileId,
      name: safeName,
      mimeType: resolvedMime,
      size: totalSize,
      modifiedTime: new Date().toISOString(),
      path: `${APP_FOLDER_NAME}/${WATCH_FOLDER_NAME}/${safeName}`,
    }
  }

  async openWatchVideoStream(fileId, rangeHeader) {
    if (!this.isEnabled()) return null
    const safeId = sanitizeMediaId(fileId)
    const folderId = await this.ensureWatchFolder()
    const metaRes = await this.driveFetch(`${this.apiBase}/files/${encodeURIComponent(safeId)}?fields=id,name,mimeType,size,parents,trashed`)
    if (metaRes.status === 404) return null
    if (!metaRes.ok) throw new Error(`Drive video metadata failed (${metaRes.status})`)
    const meta = await metaRes.json()
    if (meta.trashed || !Array.isArray(meta.parents) || !meta.parents.includes(folderId)) {
      return null
    }
    const headers = {}
    if (rangeHeader) headers.Range = rangeHeader
    const res = await this.driveFetch(`${this.apiBase}/files/${encodeURIComponent(safeId)}?alt=media`, { headers })
    if (res.status === 404) return null
    if (!res.ok && res.status !== 206) {
      throw new Error(`Drive video stream failed (${res.status})`)
    }
    return {
      status: res.status,
      contentType: meta.mimeType || res.headers.get('content-type') || 'video/mp4',
      contentLength: res.headers.get('content-length') || (meta.size ? String(meta.size) : ''),
      contentRange: res.headers.get('content-range') || '',
      acceptRanges: 'bytes',
      webStream: res.body,
    }
  }

  async deleteWatchVideo(fileId) {
    if (!this.isEnabled()) return { deleted: false }
    const safeId = sanitizeMediaId(fileId)
    const folderId = await this.ensureWatchFolder()
    const metaRes = await this.driveFetch(`${this.apiBase}/files/${encodeURIComponent(safeId)}?fields=id,parents,trashed`)
    if (metaRes.status === 404) return { deleted: true }
    if (!metaRes.ok) throw new Error(`Drive video lookup failed (${metaRes.status})`)
    const meta = await metaRes.json()
    if (meta.trashed) return { deleted: true }
    if (!Array.isArray(meta.parents) || !meta.parents.includes(folderId)) {
      return { deleted: false, forbidden: true }
    }
    const res = await this.driveFetch(`${this.apiBase}/files/${encodeURIComponent(safeId)}`, { method: 'DELETE' })
    return { deleted: res.ok || res.status === 404 }
  }

  async ensureMessagesFile() {
    if (this.messagesFileId) return this.messagesFileId
    if (!this.messagesFilePromise) {
      this.messagesFilePromise = (async () => {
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
      })().finally(() => { this.messagesFilePromise = null })
    }
    return this.messagesFilePromise
  }

  async ensureProfilesFile() {
    if (this.profilesFileId) return this.profilesFileId
    if (!this.profilesFilePromise) {
      this.profilesFilePromise = (async () => {
        const parent = await this.ensureAppFolder()
        const existing = await this.findFile(PROFILES_FILE_NAME, parent, '')
        if (existing) {
          this.profilesFileId = existing
          return existing
        }
        const fileId = await this.uploadMultipart({
          name: PROFILES_FILE_NAME,
          mimeType: 'application/json',
          parentId: parent,
          body: Buffer.from('{}', 'utf8'),
        })
        this.profilesFileId = fileId
        return fileId
      })().finally(() => { this.profilesFilePromise = null })
    }
    return this.profilesFilePromise
  }

  async loadProfiles() {
    if (!this.isEnabled()) return null
    const fileId = await this.ensureProfilesFile()
    const res = await this.driveFetch(`${this.apiBase}/files/${encodeURIComponent(fileId)}?alt=media`)
    if (res.status === 404) {
      this.profilesFileId = ''
      return {}
    }
    if (!res.ok) throw new Error(`Drive profiles read failed (${res.status})`)
    const text = await res.text()
    try {
      const parsed = JSON.parse(text)
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
    } catch {
      return {}
    }
  }

  saveProfiles(profiles) {
    if (!this.isEnabled()) return Promise.resolve(false)
    const snapshot = JSON.stringify(profiles, null, 2)
    const job = this.profilesWriteQueue.then(async () => {
      const fileId = await this.ensureProfilesFile()
      await this.updateFileContent(fileId, Buffer.from(snapshot, 'utf8'), 'application/json')
      return true
    })
    this.profilesWriteQueue = job.catch(() => undefined)
    return job
  }

  async ensureScheduledFile() {
    if (this.scheduledFileId) return this.scheduledFileId
    if (!this.scheduledFilePromise) {
      this.scheduledFilePromise = (async () => {
        const parent = await this.ensureAppFolder()
        const existing = await this.findFile(SCHEDULED_FILE_NAME, parent, '')
        if (existing) {
          this.scheduledFileId = existing
          return existing
        }
        const fileId = await this.uploadMultipart({
          name: SCHEDULED_FILE_NAME,
          mimeType: 'application/json',
          parentId: parent,
          body: Buffer.from('[]', 'utf8'),
        })
        this.scheduledFileId = fileId
        return fileId
      })().finally(() => { this.scheduledFilePromise = null })
    }
    return this.scheduledFilePromise
  }

  async loadScheduledMessages() {
    if (!this.isEnabled()) return []
    const fileId = await this.ensureScheduledFile()
    const res = await this.driveFetch(`${this.apiBase}/files/${encodeURIComponent(fileId)}?alt=media`)
    if (res.status === 404) {
      this.scheduledFileId = ''
      return []
    }
    if (!res.ok) throw new Error(`Drive scheduled read failed (${res.status})`)
    const text = await res.text()
    try {
      const parsed = JSON.parse(text)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }

  saveScheduledMessages(items) {
    if (!this.isEnabled()) return Promise.resolve(false)
    const snapshot = JSON.stringify(items)
    const job = this.scheduledWriteQueue.then(async () => {
      const fileId = await this.ensureScheduledFile()
      await this.updateFileContent(fileId, Buffer.from(snapshot, 'utf8'), 'application/json')
      return true
    })
    this.scheduledWriteQueue = job.catch(() => undefined)
    return job
  }

  async ensureCallLogsFile() {
    if (this.callLogsFileId) return this.callLogsFileId
    if (!this.callLogsFilePromise) {
      this.callLogsFilePromise = (async () => {
        const parent = await this.ensureAppFolder()
        const existing = await this.findFile(CALL_LOGS_FILE_NAME, parent, '')
        if (existing) {
          this.callLogsFileId = existing
          return existing
        }
        const fileId = await this.uploadMultipart({
          name: CALL_LOGS_FILE_NAME,
          mimeType: 'application/json',
          parentId: parent,
          body: Buffer.from('[]', 'utf8'),
        })
        this.callLogsFileId = fileId
        return fileId
      })().finally(() => { this.callLogsFilePromise = null })
    }
    return this.callLogsFilePromise
  }

  async loadCallLogs() {
    if (!this.isEnabled()) return []
    const fileId = await this.ensureCallLogsFile()
    const res = await this.driveFetch(`${this.apiBase}/files/${encodeURIComponent(fileId)}?alt=media`)
    if (res.status === 404) {
      this.callLogsFileId = ''
      return []
    }
    if (!res.ok) throw new Error(`Drive call logs read failed (${res.status})`)
    const text = await res.text()
    try {
      const parsed = JSON.parse(text)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }

  saveCallLogs(items) {
    if (!this.isEnabled()) return Promise.resolve(false)
    const snapshot = JSON.stringify(items)
    const job = this.callLogsWriteQueue.then(async () => {
      const fileId = await this.ensureCallLogsFile()
      await this.updateFileContent(fileId, Buffer.from(snapshot, 'utf8'), 'application/json')
      return true
    })
    this.callLogsWriteQueue = job.catch(() => undefined)
    return job
  }

  async ensureUserBoxFolder(user, box) {
    const safeUser = user === 'Shyam' ? 'Shyam' : 'Penguin'
    const safeBox = box === 'Sent' ? 'Sent' : 'Received'
    const cacheKey = `${safeUser}/${safeBox}`
    if (this.userFolderCache.has(cacheKey)) return this.userFolderCache.get(cacheKey)
    if (this.folderPromises.has(cacheKey)) return this.folderPromises.get(cacheKey)

    const promise = (async () => {
      const appFolder = await this.ensureAppFolder()
      let userFolderId = this.userFolderCache.get(safeUser)
      if (!userFolderId) {
        if (!this.folderPromises.has(safeUser)) {
          const userPromise = (async () => {
            const existingUser = await this.findFile(safeUser, appFolder, 'application/vnd.google-apps.folder')
            const created = existingUser || await this.createFolder(safeUser, appFolder)
            this.userFolderCache.set(safeUser, created)
            return created
          })().finally(() => { this.folderPromises.delete(safeUser) })
          this.folderPromises.set(safeUser, userPromise)
        }
        userFolderId = await this.folderPromises.get(safeUser)
      }

      const existingBox = await this.findFile(safeBox, userFolderId, 'application/vnd.google-apps.folder')
      const boxFolderId = existingBox || await this.createFolder(safeBox, userFolderId)
      this.userFolderCache.set(cacheKey, boxFolderId)
      return boxFolderId
    })().finally(() => { this.folderPromises.delete(cacheKey) })

    this.folderPromises.set(cacheKey, promise)
    return promise
  }

  async copyFile(fileId, name, parentId, appProperties = {}) {
    const res = await this.driveFetch(`${this.apiBase}/files/${encodeURIComponent(fileId)}/copy?fields=id`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        parents: [parentId],
        appProperties,
      }),
    })
    if (!res.ok) {
      const errText = await res.text().catch(() => '')
      throw new Error(`Drive copy failed (${res.status}): ${errText.slice(0, 200)}`)
    }
    const data = await res.json()
    return data.id
  }

  async findMediaByPengiverseId(safeId, preferredUser) {
    const esc = value => String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'")
    const q = encodeURIComponent(`appProperties has { key='pengiverseId' and value='${esc(safeId)}' } and trashed = false`)
    const res = await this.driveFetch(`${this.apiBase}/files?q=${q}&fields=files(id,name,appProperties)&pageSize=10`)
    if (!res.ok) throw new Error(`Drive media lookup failed (${res.status})`)
    const data = await res.json()
    const files = data.files || []
    if (!files.length) return ''
    if (preferredUser) {
      const owned = files.find(f => f.appProperties?.owner === preferredUser)
      if (owned?.id) return owned.id
    }
    return files[0].id || ''
  }

  async uploadMultipart({ name, mimeType, parentId, appProperties, body }) {
    const boundary = `pengiverse-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
    const metadata = JSON.stringify({
      name,
      ...(parentId ? { parents: [parentId] } : {}),
      ...(appProperties ? { appProperties } : {}),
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
    if (res.status === 404 && fileId === this.profilesFileId) {
      this.profilesFileId = ''
      const recreated = await this.ensureProfilesFile()
      return this.updateFileContent(recreated, buf, mimeType)
    }
    if (res.status === 404 && fileId === this.scheduledFileId) {
      this.scheduledFileId = ''
      const recreated = await this.ensureScheduledFile()
      return this.updateFileContent(recreated, buf, mimeType)
    }
    if (res.status === 404 && fileId === this.callLogsFileId) {
      this.callLogsFileId = ''
      const recreated = await this.ensureCallLogsFile()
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
      if (!Array.isArray(parsed)) return []
      const now = Date.now()
      return parsed.filter(item => item && !(typeof item.expiresAt === 'number' && item.expiresAt > 0 && item.expiresAt <= now))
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

  mutateMessage(id, updater) {
    if (!this.isEnabled() || !id) return Promise.resolve(false)
    const job = this.writeQueue.then(async () => {
      const existing = await this.loadMessages()
      let changed = false
      const next = existing.map(item => {
        if (!item || item.id !== id) return item
        const updated = updater({ ...item })
        if (updated) {
          changed = true
          return updated
        }
        return item
      })
      if (!changed) return false
      const fileId = await this.ensureMessagesFile()
      await this.updateFileContent(fileId, Buffer.from(JSON.stringify(next), 'utf8'), 'application/json')
      return true
    })
    this.writeQueue = job.catch(() => undefined)
    return job
  }

  markMessagesRead(ids, reader, readAt = Date.now()) {
    if (!this.isEnabled() || !Array.isArray(ids) || !ids.length) return Promise.resolve(false)
    const idSet = new Set(ids)
    const job = this.writeQueue.then(async () => {
      const existing = await this.loadMessages()
      let changed = false
      const next = existing.map(item => {
        if (!item || !idSet.has(item.id) || item.to !== reader || item.readAt) return item
        changed = true
        return { ...item, deliveredAt: item.deliveredAt || readAt, readAt }
      })
      if (!changed) return false
      const fileId = await this.ensureMessagesFile()
      await this.updateFileContent(fileId, Buffer.from(JSON.stringify(next), 'utf8'), 'application/json')
      return true
    })
    this.writeQueue = job.catch(() => undefined)
    return job
  }

  markMessagesDeliveredForUser(recipient, deliveredAt = Date.now()) {
    if (!this.isEnabled() || !recipient) return Promise.resolve([])
    let deliveredIds = []
    const job = this.writeQueue.then(async () => {
      const existing = await this.loadMessages()
      deliveredIds = []
      const next = existing.map(item => {
        if (!item || item.to !== recipient || item.deliveredAt || item.readAt || item.deleted) return item
        deliveredIds.push(item.id)
        return { ...item, deliveredAt }
      })
      if (!deliveredIds.length) return []
      const fileId = await this.ensureMessagesFile()
      await this.updateFileContent(fileId, Buffer.from(JSON.stringify(next), 'utf8'), 'application/json')
      return deliveredIds
    })
    this.writeQueue = job.catch(() => undefined)
    return job
  }

  async findAllMediaByPengiverseId(safeId) {
    const esc = value => String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'")
    const q = encodeURIComponent(`appProperties has { key='pengiverseId' and value='${esc(safeId)}' } and trashed = false`)
    const res = await this.driveFetch(`${this.apiBase}/files?q=${q}&fields=files(id,name,appProperties,size)&pageSize=20`)
    if (!res.ok) throw new Error(`Drive media lookup failed (${res.status})`)
    const data = await res.json()
    return data.files || []
  }

  async uploadResumableFromFile({ name, mimeType, parentId, appProperties, filePath, totalSize }) {
    const initRes = await this.driveFetch(`${this.uploadBase}/files?uploadType=resumable&fields=id`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': mimeType || 'application/octet-stream',
        'X-Upload-Content-Length': String(totalSize),
      },
      body: JSON.stringify({
        name,
        ...(parentId ? { parents: [parentId] } : {}),
        ...(appProperties ? { appProperties } : {}),
      }),
    })
    if (!initRes.ok) {
      const errText = await initRes.text().catch(() => '')
      throw new Error(`Drive resumable init failed (${initRes.status}): ${errText.slice(0, 200)}`)
    }
    const uploadUrl = initRes.headers.get('location')
    if (!uploadUrl) throw new Error('Drive resumable init missing Location header')

    const fd = fs.openSync(filePath, 'r')
    try {
      let offset = 0
      while (offset < totalSize) {
        const chunkLen = Math.min(RESUMABLE_CHUNK_BYTES, totalSize - offset)
        const buf = Buffer.allocUnsafe(chunkLen)
        let bytesRead = 0
        while (bytesRead < chunkLen) {
          const n = fs.readSync(fd, buf, bytesRead, chunkLen - bytesRead, offset + bytesRead)
          if (n <= 0) break
          bytesRead += n
        }
        if (bytesRead !== chunkLen) {
          throw new Error(`Unexpected EOF reading temp upload (${bytesRead}/${chunkLen})`)
        }
        const end = offset + chunkLen - 1
        const putRes = await fetch(uploadUrl, {
          method: 'PUT',
          headers: {
            'Content-Type': mimeType || 'application/octet-stream',
            'Content-Length': String(chunkLen),
            'Content-Range': `bytes ${offset}-${end}/${totalSize}`,
          },
          body: buf,
        })
        if (putRes.status === 200 || putRes.status === 201) {
          const data = await putRes.json()
          return data.id
        }
        if (putRes.status !== 308) {
          const errText = await putRes.text().catch(() => '')
          throw new Error(`Drive resumable chunk failed (${putRes.status}): ${errText.slice(0, 200)}`)
        }
        offset += chunkLen
      }
      throw new Error('Drive resumable upload ended without completion response')
    } finally {
      fs.closeSync(fd)
    }
  }

  async uploadMediaToUserFolders({ id, sender, fileName, bodyBuffer }) {
    if (!this.isEnabled()) throw new Error('Google Drive storage is not configured')
    const safeId = sanitizeMediaId(id)
    const safeSender = sender === 'Shyam' ? 'Shyam' : 'Penguin'
    const formattedName = formatDriveFileName(fileName)

    // Single-copy storage (saves 50% Drive quota vs copying to both Sent & Received)
    const sentFolderId = await this.ensureUserBoxFolder(safeSender, 'Sent')
    const storedFileId = await this.uploadMultipart({
      name: formattedName,
      mimeType: 'application/octet-stream',
      parentId: sentFolderId,
      appProperties: { pengiverseId: safeId, owner: safeSender, box: 'Sent' },
      body: bodyBuffer,
    })

    this.mediaFileIdCache.set(safeId, storedFileId)
    return {
      sentFileId: storedFileId,
      fileId: storedFileId,
      storedName: formattedName,
      sentPath: `${APP_FOLDER_NAME}/${safeSender}/Sent/${formattedName}`,
    }
  }

  async uploadMediaFromFile({ id, sender, fileName, filePath, totalSize }) {
    if (!this.isEnabled()) throw new Error('Google Drive storage is not configured')
    const safeId = sanitizeMediaId(id)
    const safeSender = sender === 'Shyam' ? 'Shyam' : 'Penguin'
    const formattedName = formatDriveFileName(fileName)
    const sentFolderId = await this.ensureUserBoxFolder(safeSender, 'Sent')

    let storedFileId
    if (totalSize > RESUMABLE_THRESHOLD_BYTES) {
      storedFileId = await this.uploadResumableFromFile({
        name: formattedName,
        mimeType: 'application/octet-stream',
        parentId: sentFolderId,
        appProperties: { pengiverseId: safeId, owner: safeSender, box: 'Sent' },
        filePath,
        totalSize,
      })
    } else {
      const bodyBuffer = fs.readFileSync(filePath)
      storedFileId = await this.uploadMultipart({
        name: formattedName,
        mimeType: 'application/octet-stream',
        parentId: sentFolderId,
        appProperties: { pengiverseId: safeId, owner: safeSender, box: 'Sent' },
        body: bodyBuffer,
      })
    }

    this.mediaFileIdCache.set(safeId, storedFileId)
    return {
      sentFileId: storedFileId,
      fileId: storedFileId,
      storedName: formattedName,
      sentPath: `${APP_FOLDER_NAME}/${safeSender}/Sent/${formattedName}`,
    }
  }

  async deleteMedia(id) {
    if (!this.isEnabled()) return { deletedCount: 0 }
    const safeId = sanitizeMediaId(id)
    const files = await this.findAllMediaByPengiverseId(safeId)
    let deletedCount = 0
    for (const file of files) {
      if (!file?.id) continue
      const res = await this.driveFetch(`${this.apiBase}/files/${encodeURIComponent(file.id)}`, { method: 'DELETE' })
      if (res.ok || res.status === 404) deletedCount += 1
    }
    this.mediaFileIdCache.delete(safeId)
    return { deletedCount }
  }

  async getStorageQuota() {
    if (!this.isEnabled()) return null
    const res = await this.driveFetch(`${this.apiBase}/about?fields=storageQuota`)
    if (!res.ok) throw new Error(`Drive quota check failed (${res.status})`)
    const data = await res.json()
    const q = data.storageQuota || {}
    return {
      limit: Number(q.limit || 0),
      usage: Number(q.usage || 0),
      usageInDrive: Number(q.usageInDrive || 0),
      usageInDriveTrash: Number(q.usageInDriveTrash || 0),
    }
  }

  async downloadMedia(id, preferredUser) {
    if (!this.isEnabled()) return null
    const safeId = sanitizeMediaId(id)
    let fileId = this.mediaFileIdCache.get(safeId) || ''
    if (!fileId) {
      fileId = await this.findMediaByPengiverseId(safeId, preferredUser)
      if (!fileId) {
        const folderId = await this.ensureMediaFolder()
        fileId = await this.findFile(`${safeId}.enc`, folderId, '')
      }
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

export function formatDriveFileName(originalName, timestamp = Date.now()) {
  const safeRaw = String(originalName || 'file')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-')
    .trim()
  const baseName = safeRaw || 'file'
  const lower = baseName.toLowerCase()
  let stem = baseName
  let ext = ''
  if (lower.endsWith('.tar.gz') || lower.endsWith('.tar.bz2') || lower.endsWith('.tar.xz')) {
    const extLen = lower.endsWith('.tar.bz2') ? 8 : 7
    stem = baseName.slice(0, -extLen)
    ext = baseName.slice(-extLen)
  } else {
    const lastDot = baseName.lastIndexOf('.')
    if (lastDot > 0) {
      stem = baseName.slice(0, lastDot)
      ext = baseName.slice(lastDot)
    }
  }
  const cleanStem = (stem.trim() || 'file').slice(0, 120)
  // If already ends with _dd-mm-yyyy_hh-mm-ss, keep it as-is
  if (/_\d{2}-\d{2}-\d{4}_\d{2}-\d{2}-\d{2}$/.test(cleanStem)) {
    return `${cleanStem}${ext}`
  }
  const d = new Date(timestamp)
  const pad = n => String(n).padStart(2, '0')
  const stamp = `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`
  return `${cleanStem}_${stamp}${ext}`
}

export function sanitizeMediaId(id) {
  const cleaned = String(id || '').replace(/[^a-zA-Z0-9_-]/g, '')
  if (!cleaned) throw new Error('Invalid media id')
  return cleaned
}

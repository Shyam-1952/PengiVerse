import crypto from 'node:crypto'
import http from 'node:http'
import { URL } from 'node:url'
import { WebSocketServer } from 'ws'
import { DriveStorage, sanitizeMediaId } from './drive.js'

const port = Number(process.env.PORT || 8080)
if (!process.env.ADMIN_PASSWORD || !process.env.PENGUIN_PASSWORD) {
  throw new Error('Set ADMIN_PASSWORD and PENGUIN_PASSWORD in the signaling server environment before starting.')
}
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000
const MAX_MEDIA_UPLOAD_BYTES = Number(process.env.MAX_MEDIA_UPLOAD_BYTES || 100 * 1024 * 1024)
const sessionSecret = crypto
  .createHash('sha256')
  .update(process.env.SESSION_SECRET || `${process.env.ADMIN_PASSWORD}\0${process.env.PENGUIN_PASSWORD}`)
  .digest()
const storageKeyBase64 = crypto
  .createHash('sha256')
  .update(process.env.STORAGE_ENCRYPTION_KEY || `pengiverse-storage\0${process.env.ADMIN_PASSWORD}\0${process.env.PENGUIN_PASSWORD}`)
  .digest('base64')
const drive = new DriveStorage()
const accounts = {
  Admin: { password: process.env.ADMIN_PASSWORD, role: 'Administrator' },
  Penguin: { password: process.env.PENGUIN_PASSWORD, role: 'Standard User' },
}
const users = new Map()

const createSessionToken = (username, role) => {
  const payload = Buffer.from(JSON.stringify({ user: username, role, exp: Date.now() + SESSION_TTL_MS })).toString('base64url')
  const signature = crypto.createHmac('sha256', sessionSecret).update(payload).digest('base64url')
  return `${payload}.${signature}`
}

const verifySessionToken = token => {
  if (typeof token !== 'string') return null
  const parts = token.split('.')
  if (parts.length !== 2) return null
  const [payload, signature] = parts
  const expected = crypto.createHmac('sha256', sessionSecret).update(payload).digest('base64url')
  const sigBuf = Buffer.from(signature)
  const expBuf = Buffer.from(expected)
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
    if (!parsed || !accounts[parsed.user] || typeof parsed.exp !== 'number' || parsed.exp <= Date.now()) return null
    return { user: parsed.user, role: accounts[parsed.user].role }
  } catch {
    return null
  }
}

const setCorsHeaders = (req, res) => {
  const origin = req.headers.origin
  res.setHeader('Access-Control-Allow-Origin', origin || '*')
  res.setHeader('Vary', 'Origin')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
  res.setHeader('Access-Control-Max-Age', '86400')
}

const sendJson = (res, status, data) => {
  const body = JSON.stringify(data)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(Buffer.byteLength(body)),
  })
  res.end(body)
}

const authenticateHttp = req => {
  const auth = req.headers.authorization || ''
  if (!auth.startsWith('Bearer ')) return null
  return verifySessionToken(auth.slice(7).trim())
}

const readRequestBody = (req, maxBytes) => new Promise((resolve, reject) => {
  const chunks = []
  let total = 0
  req.on('data', chunk => {
    total += chunk.length
    if (total > maxBytes) {
      reject(Object.assign(new Error('File exceeds maximum upload size'), { statusCode: 413 }))
      req.destroy()
      return
    }
    chunks.push(chunk)
  })
  req.on('end', () => resolve(Buffer.concat(chunks)))
  req.on('error', reject)
})

const server = http.createServer(async (req, res) => {
  setCorsHeaders(req, res)
  if (req.method === 'OPTIONS') {
    res.writeHead(204)
    res.end()
    return
  }

  const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`)
  const pathname = parsedUrl.pathname

  if (req.method === 'GET' && (pathname === '/' || pathname === '/healthz')) {
    sendJson(res, 200, { ok: true, driveEnabled: drive.isEnabled() })
    return
  }

  if (pathname.startsWith('/api/')) {
    const session = authenticateHttp(req)
    if (!session) {
      sendJson(res, 401, { error: 'Unauthorized' })
      return
    }

    if (req.method === 'GET' && pathname === '/api/drive/status') {
      sendJson(res, 200, { enabled: drive.isEnabled() })
      return
    }

    if (req.method === 'GET' && pathname === '/api/messages') {
      if (!drive.isEnabled()) {
        sendJson(res, 200, { enabled: false, messages: [] })
        return
      }
      try {
        const messages = await drive.loadMessages()
        sendJson(res, 200, { enabled: true, messages })
      } catch (err) {
        sendJson(res, 502, { error: err.message || 'Failed to load messages from Drive' })
      }
      return
    }

    if (pathname.startsWith('/api/media/')) {
      if (!drive.isEnabled()) {
        sendJson(res, 503, { error: 'Google Drive storage is not configured' })
        return
      }
      let mediaId
      try {
        mediaId = sanitizeMediaId(decodeURIComponent(pathname.slice('/api/media/'.length)))
      } catch {
        sendJson(res, 400, { error: 'Invalid media id' })
        return
      }

      if (req.method === 'POST') {
        try {
          const body = await readRequestBody(req, MAX_MEDIA_UPLOAD_BYTES)
          const rawName = parsedUrl.searchParams.get('name') || 'file'
          const receiver = partnerOf(session.user)
          const uploaded = await drive.uploadMediaToUserFolders({
            id: mediaId,
            sender: session.user,
            receiver,
            fileName: rawName,
            bodyBuffer: body,
          })
          sendJson(res, 200, { ok: true, id: mediaId, ...uploaded })
        } catch (err) {
          sendJson(res, err.statusCode || 502, { error: err.message || 'Failed to upload media to Drive' })
        }
        return
      }

      if (req.method === 'GET') {
        try {
          const data = await drive.downloadMedia(mediaId, session.user)
          if (!data) {
            sendJson(res, 404, { error: 'Media not found' })
            return
          }
          res.writeHead(200, {
            'Content-Type': 'application/octet-stream',
            'Content-Length': String(data.length),
            'Cache-Control': 'private, max-age=3600',
          })
          res.end(data)
        } catch (err) {
          sendJson(res, 502, { error: err.message || 'Failed to download media from Drive' })
        }
        return
      }
    }

    sendJson(res, 404, { error: 'Not found' })
    return
  }

  sendJson(res, 404, { error: 'Not found' })
})

const wss = new WebSocketServer({ server })

const send = (socket, payload) => {
  if (socket?.readyState === 1) socket.send(JSON.stringify(payload))
}

const partnerOf = username => username === 'Admin' ? 'Penguin' : 'Admin'

wss.on('connection', socket => {
  let user = null

  socket.on('message', raw => {
    let message
    try { message = JSON.parse(raw.toString()) } catch { send(socket, { type: 'error', error: 'Invalid message format' }); return }

    if (message.type === 'register') {
      const account = accounts[message.user]
      const tokenSession = message.token ? verifySessionToken(message.token) : null
      const validPassword = Boolean(account && message.password && message.password === account.password)
      const validToken = Boolean(account && tokenSession && tokenSession.user === message.user)
      if (!validPassword && !validToken) {
        send(socket, {
          type: 'auth_error',
          error: message.token ? 'Session expired. Please sign in again.' : 'Unauthorized user',
        })
        socket.close(4001, 'Unauthorized')
        return
      }
      if (user && users.get(user) === socket) users.delete(user)
      user = message.user
      users.set(user, socket)
      const token = createSessionToken(user, account.role)
      send(socket, {
        type: 'registered',
        user,
        role: account.role,
        token,
        driveEnabled: drive.isEnabled(),
        ...(drive.isEnabled() ? { storageKey: storageKeyBase64 } : {}),
      })
      send(socket, { type: 'presence', user: partnerOf(user), online: users.has(partnerOf(user)) })
      const partnerSocket = users.get(partnerOf(user))
      if (partnerSocket) {
        send(partnerSocket, { type: 'presence', user, online: true })
      }
      return
    }

    if (message.type === 'logout') {
      if (user && users.get(user) === socket) {
        users.delete(user)
        send(users.get(partnerOf(user)), { type: 'presence', user, online: false })
      }
      user = null
      socket.close(1000, 'Logged out')
      return
    }

    if (!user) {
      send(socket, { type: 'error', error: 'Register before sending events' })
      return
    }

    if (message.type === 'message') {
      if (message.to !== partnerOf(user)) {
        send(socket, { type: 'error', error: 'Messages can only be sent to the paired user' })
        return
      }
      if (!message.id || !message.payload?.cipher || !message.payload?.iv) {
        send(socket, { type: 'error', error: 'Encrypted message payload is required' })
        return
      }
      const record = {
        kind: 'text',
        id: message.id,
        from: user,
        to: message.to,
        payload: message.payload,
        encScheme: message.encScheme || 'ecdh',
        time: message.time,
        sentAt: message.sentAt,
      }
      const destination = users.get(partnerOf(user))
      if (drive.isEnabled()) {
        drive.appendMessage(record).catch(err => {
          console.error('Drive message save failed:', err.message)
          if (!destination) send(socket, { type: 'delivery_error', id: message.id, error: 'Recipient is offline and Drive save failed' })
        })
      }
      if (!destination) {
        if (drive.isEnabled()) {
          send(socket, { type: 'delivery', id: message.id, status: 'delivered', stored: true })
        } else {
          send(socket, { type: 'delivery_error', id: message.id, error: 'Recipient is offline' })
        }
        return
      }
      send(destination, { type: 'message', ...record })
      send(socket, { type: 'delivery', id: message.id, status: 'delivered' })
      return
    }

    if (message.type === 'drive_file') {
      if (message.to !== partnerOf(user)) {
        send(socket, { type: 'error', error: 'Media can only be sent to the paired user' })
        return
      }
      if (!message.id || !message.meta?.cipher || !message.meta?.iv) {
        send(socket, { type: 'error', error: 'Encrypted media metadata is required' })
        return
      }
      const record = {
        kind: 'drive_file',
        id: message.id,
        from: user,
        to: message.to,
        meta: message.meta,
        time: message.time,
        sentAt: message.sentAt,
      }
      const destination = users.get(partnerOf(user))
      if (drive.isEnabled()) {
        drive.appendMessage(record).catch(err => console.error('Drive media record save failed:', err.message))
      }
      if (destination) {
        send(destination, { type: 'drive_file', ...record })
      }
      send(socket, { type: 'file_ack', id: message.id, stored: drive.isEnabled() })
      return
    }

    if (['file_start', 'file_chunk', 'file_end', 'file_cancel', 'file_ack'].includes(message.type)) {
      if (message.to !== partnerOf(user)) {
        send(socket, { type: 'error', error: 'Media can only be sent to the paired user' })
        return
      }
      if (!message.id) {
        send(socket, { type: 'error', error: 'Transfer id is required' })
        return
      }
      const destination = users.get(partnerOf(user))
      if (!destination) {
        if (message.type === 'file_start') {
          send(socket, { type: 'delivery_error', id: message.id, error: 'Recipient is offline' })
        }
        return
      }
      send(destination, { ...message, from: user })
      return
    }

    if (['recording_started', 'recording_stopped'].includes(message.type) && user !== 'Admin') {
      send(socket, { type: 'error', error: 'Recording control is restricted to Admin' })
      return
    }

    if (['offer', 'answer', 'ice', 'call_accept', 'call_reject', 'call_end', 'call_busy', 'key_exchange', 'recording_started', 'recording_stopped'].includes(message.type)) {
      if (message.to !== partnerOf(user)) {
        send(socket, { type: 'error', error: 'Signaling can only be sent to the paired user' })
        return
      }
      const destination = users.get(partnerOf(user))
      if (!destination && message.type === 'offer') {
        send(socket, { type: 'call_end', from: partnerOf(user), reason: 'Recipient is offline' })
        return
      }
      send(destination, { ...message, from: user })
    }
  })

  socket.isAlive = true
  socket.on('pong', () => { socket.isAlive = true })

  socket.on('close', () => {
    if (!user) return
    if (users.get(user) === socket) {
      users.delete(user)
      send(users.get(partnerOf(user)), { type: 'presence', user, online: false })
    }
  })

  socket.on('error', () => {
    if (user && users.get(user) === socket) users.delete(user)
  })
})

const heartbeat = setInterval(() => {
  for (const client of wss.clients) {
    if (client.isAlive === false) {
      client.terminate()
      continue
    }
    client.isAlive = false
    client.ping()
  }
}, 30000)

wss.on('close', () => clearInterval(heartbeat))

server.listen(port, '0.0.0.0', () => {
  console.log(`PengiVerse signaling server listening on http/ws://0.0.0.0:${port} (drive=${drive.isEnabled() ? 'enabled' : 'disabled'})`)
})

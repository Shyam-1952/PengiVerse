import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { fileURLToPath, URL } from 'node:url'
import { WebSocketServer } from 'ws'
import { DriveStorage, sanitizeMediaId } from './drive.js'
import { GmailSender } from './gmail.js'

let webPush = null
const vapidPublicKey = process.env.VAPID_PUBLIC_KEY || ''
const vapidPrivateKey = process.env.VAPID_PRIVATE_KEY || ''
const vapidSubject = process.env.VAPID_SUBJECT || 'mailto:pengiverse@example.com'
let pushEnabled = false
if (vapidPublicKey && vapidPrivateKey) {
  import('web-push')
    .then(mod => {
      webPush = mod.default || mod
      webPush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey)
      pushEnabled = true
    })
    .catch(err => console.warn('Web Push disabled:', err.message))
}

const extraOrigins = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map(s => s.trim())
  .filter(Boolean)
const ALLOWED_ORIGIN_EXACT = new Set(['https://shyam-1952.github.io', ...extraOrigins])
const isAllowedOrigin = origin => {
  if (!origin) return true
  if (ALLOWED_ORIGIN_EXACT.has(origin)) return true
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)
}

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const LOCAL_PROFILES_PATH = process.env.LOCAL_PROFILES_PATH || path.join(__dirname, 'data', 'profiles.json')
const LOCAL_SCHEDULED_PATH = process.env.LOCAL_SCHEDULED_PATH || path.join(__dirname, 'data', 'scheduled.json')

const port = Number(process.env.PORT || 8080)
if (!process.env.SHYAM_PASSWORD || !process.env.PENGUIN_PASSWORD) {
  throw new Error('Set SHYAM_PASSWORD and PENGUIN_PASSWORD in the signaling server environment before starting.')
}
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000
const MAX_MEDIA_UPLOAD_BYTES = Number(process.env.MAX_MEDIA_UPLOAD_BYTES || 100 * 1024 * 1024)
const MAX_WATCH_UPLOAD_BYTES = Number(process.env.MAX_WATCH_UPLOAD_BYTES || 2 * 1024 * 1024 * 1024)
const sessionSecret = crypto
  .createHash('sha256')
  .update(process.env.SESSION_SECRET || `${process.env.SHYAM_PASSWORD}\0${process.env.PENGUIN_PASSWORD}`)
  .digest()
const storageKeyBase64 = crypto
  .createHash('sha256')
  .update(process.env.STORAGE_ENCRYPTION_KEY || `pengiverse-storage\0${process.env.SHYAM_PASSWORD}\0${process.env.PENGUIN_PASSWORD}`)
  .digest('base64')
const drive = new DriveStorage()
const gmail = new GmailSender()

const OTP_TTL_MS = 5 * 60 * 1000
const OTP_RESEND_COOLDOWN_MS = 60 * 1000
const OTP_MAX_ATTEMPTS = 5
const OTP_RATE_WINDOW_MS = 60 * 60 * 1000
const OTP_MAX_PER_HOUR_ACCOUNT = 5
const OTP_MAX_PER_HOUR_IP = 10
const OTP_VERIFY_WINDOW_MS = 15 * 60 * 1000
const OTP_VERIFY_MAX_PER_IP = 15
const AUTH_LOCKOUT_WINDOW_MS = 15 * 60 * 1000
const AUTH_MAX_FAILS_IP = 10
const AUTH_MAX_FAILS_ACCOUNT = 8
const WS_MAX_PAYLOAD_BYTES = 2 * 1024 * 1024
const WS_MAX_CONNS_PER_IP = 15
const WS_AUTH_TIMEOUT_MS = 15 * 1000
const otpStore = new Map()
const otpAccountRate = new Map()
const otpIpRate = new Map()
const otpVerifyIpRate = new Map()
const authFailIpMap = new Map()
const authFailAccountMap = new Map()
const wsConnsByIp = new Map()

const isAllowedPushEndpoint = raw => {
  if (typeof raw !== 'string') return false
  try {
    const u = new URL(raw)
    if (u.protocol !== 'https:') return false
    const host = u.hostname.toLowerCase()
    return (
      host === 'fcm.googleapis.com' ||
      host.endsWith('.googleapis.com') ||
      host.endsWith('.push.services.mozilla.com') ||
      host.endsWith('.push.apple.com') ||
      host.endsWith('.notify.windows.com')
    )
  } catch {
    return false
  }
}

const checkWindowLimit = (map, key, maxCount, windowMs, record = false) => {
  const now = Date.now()
  const cutoff = now - windowMs
  const list = (map.get(key) || []).filter(ts => ts > cutoff)
  if (list.length >= maxCount) {
    map.set(key, list)
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((list[0] + windowMs - now) / 1000)) }
  }
  if (record) {
    list.push(now)
    map.set(key, list)
  }
  return { allowed: true, retryAfterSec: 0 }
}

const recordAuthFailure = (ip, accountId) => {
  if (ip) checkWindowLimit(authFailIpMap, ip, 9999, AUTH_LOCKOUT_WINDOW_MS, true)
  if (ip && accountId) checkWindowLimit(authFailAccountMap, `${ip}|${accountId}`, 9999, AUTH_LOCKOUT_WINDOW_MS, true)
}

const isAuthLockedOut = (ip, accountId) => {
  if (ip) {
    const ipCheck = checkWindowLimit(authFailIpMap, ip, AUTH_MAX_FAILS_IP, AUTH_LOCKOUT_WINDOW_MS, false)
    if (!ipCheck.allowed) return ipCheck
  }
  if (ip && accountId) {
    const acctCheck = checkWindowLimit(authFailAccountMap, `${ip}|${accountId}`, AUTH_MAX_FAILS_ACCOUNT, AUTH_LOCKOUT_WINDOW_MS, false)
    if (!acctCheck.allowed) return acctCheck
  }
  return { allowed: true, retryAfterSec: 0 }
}

const sanitizeEmail = raw => {
  if (typeof raw !== 'string') return ''
  const cleaned = raw.trim().toLowerCase()
  if (!cleaned || cleaned.length > 254) return ''
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(cleaned)) return ''
  return cleaned
}

const envDefaultEmail = id => {
  const raw = id === 'Shyam' ? process.env.SHYAM_EMAIL : process.env.PENGUIN_EMAIL
  return sanitizeEmail(raw || '')
}

const isEmailLockedByEnv = id => Boolean(envDefaultEmail(id))

const hashOtpCode = (code, salt) => (
  crypto.createHmac('sha256', sessionSecret).update(`${salt}\0${code}`).digest()
)

const verifyOtpCode = (code, entry) => {
  if (!entry || typeof code !== 'string') return false
  const actual = hashOtpCode(code, entry.salt)
  return actual.length === entry.hash.length && crypto.timingSafeEqual(actual, entry.hash)
}

const getClientIp = req => {
  const fwd = req.headers['x-forwarded-for']
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim()
  return req.socket?.remoteAddress || 'unknown'
}

const checkSlidingRate = (map, key, maxCount, record = false) => {
  const now = Date.now()
  const cutoff = now - OTP_RATE_WINDOW_MS
  const list = (map.get(key) || []).filter(ts => ts > cutoff)
  if (list.length >= maxCount) {
    map.set(key, list)
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((list[0] + OTP_RATE_WINDOW_MS - now) / 1000)) }
  }
  if (record) {
    list.push(now)
    map.set(key, list)
  }
  return { allowed: true, retryAfterSec: 0 }
}

const pruneExpiredOtps = () => {
  const now = Date.now()
  for (const [k, entry] of otpStore.entries()) {
    if (now > entry.expiresAt && now > entry.nextSendAt) otpStore.delete(k)
  }
  const pruneMap = (map, windowMs) => {
    const cutoff = now - windowMs
    for (const [k, list] of map.entries()) {
      const kept = list.filter(ts => ts > cutoff)
      if (kept.length) map.set(k, kept)
      else map.delete(k)
    }
  }
  pruneMap(otpAccountRate, OTP_RATE_WINDOW_MS)
  pruneMap(otpIpRate, OTP_RATE_WINDOW_MS)
  pruneMap(otpVerifyIpRate, OTP_VERIFY_WINDOW_MS)
  pruneMap(authFailIpMap, AUTH_LOCKOUT_WINDOW_MS)
  pruneMap(authFailAccountMap, AUTH_LOCKOUT_WINDOW_MS)
}
const accounts = {
  Shyam: { password: process.env.SHYAM_PASSWORD, role: 'Administrator' },
  Penguin: { password: process.env.PENGUIN_PASSWORD, role: 'Standard User' },
}
const ACCOUNT_IDS = ['Shyam', 'Penguin']
// Multi-device session map: username -> Set<WebSocket>
const users = new Map()
// Active call pairings keyed by callId for "first-answer device wins"
const activeCalls = new Map()

const getSockets = username => users.get(username) || new Set()
const isUserOnline = username => {
  const set = users.get(username)
  if (!set) return false
  for (const s of set) {
    if (s.readyState === 1) return true
  }
  return false
}
const addUserSocket = (username, socket) => {
  if (!users.has(username)) users.set(username, new Set())
  users.get(username).add(socket)
}
const removeUserSocket = (username, socket) => {
  const set = users.get(username)
  if (!set) return false
  const removed = set.delete(socket)
  if (set.size === 0) users.delete(username)
  return removed
}
const sendToUser = (username, payload, excludeSocket = null) => {
  const set = users.get(username)
  if (!set) return 0
  let count = 0
  for (const s of set) {
    if (s !== excludeSocket && s.readyState === 1) {
      send(s, payload)
      count += 1
    }
  }
  return count
}
const broadcastAll = payload => {
  for (const set of users.values()) {
    for (const s of set) send(s, payload)
  }
}
const LOCAL_CALL_LOGS_PATH = path.join(path.dirname(LOCAL_SCHEDULED_PATH), 'call-logs.json')
const MAX_CALL_LOGS = 500
let callLogs = []
const loadLocalCallLogs = () => {
  try {
    if (!fs.existsSync(LOCAL_CALL_LOGS_PATH)) return
    const parsed = JSON.parse(fs.readFileSync(LOCAL_CALL_LOGS_PATH, 'utf8'))
    if (Array.isArray(parsed)) callLogs = parsed.filter(x => x && typeof x.id === 'string').slice(0, MAX_CALL_LOGS)
  } catch (err) {
    console.warn('Could not read local call logs cache:', err.message)
  }
}
const saveLocalCallLogs = () => {
  try {
    fs.mkdirSync(path.dirname(LOCAL_CALL_LOGS_PATH), { recursive: true })
    fs.writeFileSync(LOCAL_CALL_LOGS_PATH, JSON.stringify(callLogs), 'utf8')
  } catch (err) {
    console.warn('Could not write local call logs cache:', err.message)
  }
}
const persistCallLogs = () => {
  saveLocalCallLogs()
  if (drive.isEnabled()) {
    drive.saveCallLogs(callLogs).catch(err => console.error('Drive call logs save failed:', err.message))
  }
}
const recordCallLog = ({ id, caller, callee, mode, status, startedAt, answeredAt, endedAt }) => {
  const entryId = id || crypto.randomUUID()
  const finalEnded = typeof endedAt === 'number' ? endedAt : Date.now()
  const finalStarted = typeof startedAt === 'number' ? startedAt : finalEnded
  const finalAnswered = typeof answeredAt === 'number' && answeredAt > 0 ? answeredAt : undefined
  const durationSec = finalAnswered && status === 'completed'
    ? Math.max(0, Math.round((finalEnded - finalAnswered) / 1000))
    : 0
  const entry = {
    id: entryId,
    caller: caller === 'Shyam' ? 'Shyam' : 'Penguin',
    callee: callee === 'Shyam' ? 'Shyam' : 'Penguin',
    mode: mode === 'audio' ? 'audio' : 'video',
    status,
    startedAt: finalStarted,
    ...(finalAnswered ? { answeredAt: finalAnswered } : {}),
    endedAt: finalEnded,
    durationSec,
  }
  callLogs = [entry, ...callLogs.filter(x => x.id !== entryId)].slice(0, MAX_CALL_LOGS)
  persistCallLogs()
  broadcastAll({ type: 'call_log_updated', entry })
  return entry
}
loadLocalCallLogs()

const pruneDeadCalls = () => {
  const now = Date.now()
  for (const [callId, call] of activeCalls.entries()) {
    if (call.callerSocket?.readyState !== 1) {
      if (call.calleeSocket?.readyState === 1) send(call.calleeSocket, { type: 'call_end', from: call.callerUser, callId, reason: 'Caller disconnected' })
      for (const s of call.ringingSockets) {
        if (s.readyState === 1) send(s, { type: 'call_end', from: call.callerUser, callId, reason: 'Caller disconnected' })
      }
      recordCallLog({
        id: callId,
        caller: call.callerUser,
        callee: call.calleeUser,
        mode: call.mode,
        status: call.state === 'answered' ? 'completed' : 'missed',
        startedAt: call.createdAt,
        answeredAt: call.answeredAt,
        endedAt: now,
      })
      activeCalls.delete(callId)
      continue
    }
    if (call.state === 'answered' && call.calleeSocket?.readyState !== 1) {
      send(call.callerSocket, { type: 'call_end', from: call.calleeUser, callId, reason: 'Partner disconnected' })
      recordCallLog({
        id: callId,
        caller: call.callerUser,
        callee: call.calleeUser,
        mode: call.mode,
        status: 'completed',
        startedAt: call.createdAt,
        answeredAt: call.answeredAt,
        endedAt: now,
      })
      activeCalls.delete(callId)
      continue
    }
    if (call.state === 'ringing') {
      for (const s of [...call.ringingSockets]) {
        if (s.readyState !== 1) call.ringingSockets.delete(s)
      }
      if (now - call.createdAt > 90_000) {
        send(call.callerSocket, { type: 'call_end', from: call.calleeUser, callId, reason: 'No answer' })
        for (const s of call.ringingSockets) {
          send(s, { type: 'call_end', from: call.callerUser, callId, reason: 'Missed call' })
        }
        recordCallLog({
          id: callId,
          caller: call.callerUser,
          callee: call.calleeUser,
          mode: call.mode,
          status: 'missed',
          startedAt: call.createdAt,
          endedAt: now,
        })
        activeCalls.delete(callId)
      } else if (call.ringingSockets.size === 0 && !isUserOnline(call.calleeUser)) {
        send(call.callerSocket, { type: 'call_end', from: call.calleeUser, callId, reason: 'Recipient went offline' })
        recordCallLog({
          id: callId,
          caller: call.callerUser,
          callee: call.calleeUser,
          mode: call.mode,
          status: 'missed',
          startedAt: call.createdAt,
          endedAt: now,
        })
        activeCalls.delete(callId)
      }
    }
  }
}
const findCallForSocket = (callId, socket, user) => {
  if (callId && activeCalls.has(callId)) {
    const c = activeCalls.get(callId)
    if (c.callerUser === user || c.calleeUser === user) return c
  }
  const calls = [...activeCalls.values()].reverse()
  for (const c of calls) {
    if (c.callerSocket === socket || c.calleeSocket === socket || c.ringingSockets.has(socket)) return c
  }
  for (const c of calls) {
    if (c.callerUser === user || c.calleeUser === user) return c
  }
  return null
}
const hasAnsweredCallForUser = username => {
  pruneDeadCalls()
  for (const c of activeCalls.values()) {
    if (c.state === 'answered' && (c.callerUser === username || c.calleeUser === username)) return true
  }
  return false
}
const cleanupSocketFromCalls = (socket, user) => {
  const now = Date.now()
  for (const [callId, call] of [...activeCalls.entries()]) {
    if (call.callerSocket === socket) {
      activeCalls.delete(callId)
      if (call.calleeSocket?.readyState === 1) {
        send(call.calleeSocket, { type: 'call_end', from: call.callerUser, callId, reason: 'Caller disconnected' })
      } else {
        for (const s of call.ringingSockets) {
          if (s.readyState === 1) send(s, { type: 'call_end', from: call.callerUser, callId, reason: 'Caller disconnected' })
        }
      }
      recordCallLog({
        id: callId,
        caller: call.callerUser,
        callee: call.calleeUser,
        mode: call.mode,
        status: call.state === 'answered' ? 'completed' : 'missed',
        startedAt: call.createdAt,
        answeredAt: call.answeredAt,
        endedAt: now,
      })
    } else if (call.calleeSocket === socket) {
      activeCalls.delete(callId)
      if (call.callerSocket?.readyState === 1) {
        send(call.callerSocket, { type: 'call_end', from: call.calleeUser, callId, reason: 'Partner disconnected' })
      }
      recordCallLog({
        id: callId,
        caller: call.callerUser,
        callee: call.calleeUser,
        mode: call.mode,
        status: 'completed',
        startedAt: call.createdAt,
        answeredAt: call.answeredAt,
        endedAt: now,
      })
    } else if (call.ringingSockets.has(socket)) {
      call.ringingSockets.delete(socket)
      if (call.state === 'ringing' && call.ringingSockets.size === 0 && !isUserOnline(call.calleeUser)) {
        activeCalls.delete(callId)
        if (call.callerSocket?.readyState === 1) {
          send(call.callerSocket, { type: 'call_end', from: user, callId, reason: 'Recipient went offline' })
        }
        recordCallLog({
          id: callId,
          caller: call.callerUser,
          callee: call.calleeUser,
          mode: call.mode,
          status: 'missed',
          startedAt: call.createdAt,
          endedAt: now,
        })
      }
    }
  }
}

const hashPassword = plain => {
  const salt = crypto.randomBytes(16)
  const derived = crypto.scryptSync(String(plain), salt, 64)
  return `${salt.toString('hex')}:${derived.toString('hex')}`
}

const verifyPasswordHash = (plain, stored) => {
  if (typeof plain !== 'string' || typeof stored !== 'string') return false
  const parts = stored.split(':')
  if (parts.length !== 2) return false
  const [saltHex, hashHex] = parts
  if (!saltHex || !hashHex) return false
  try {
    const salt = Buffer.from(saltHex, 'hex')
    const expected = Buffer.from(hashHex, 'hex')
    if (salt.length < 8 || expected.length !== 64) return false
    const actual = crypto.scryptSync(plain, salt, expected.length)
    return crypto.timingSafeEqual(actual, expected)
  } catch {
    return false
  }
}

const constantTimeStringEqual = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string') return false
  const hashA = crypto.createHash('sha256').update(a).digest()
  const hashB = crypto.createHash('sha256').update(b).digest()
  return crypto.timingSafeEqual(hashA, hashB)
}

const ALLOWED_ACCENTS = new Set(['indigo', 'rose', 'emerald', 'ocean', 'amber', 'slate'])
const ALLOWED_WALLPAPERS = new Set(['clean', 'aurora', 'dusk', 'grid'])
const ALLOWED_DISAPPEARING_MS = new Set([0, 24 * 60 * 60 * 1000, 7 * 24 * 60 * 60 * 1000])

const defaultProfile = id => ({
  displayName: id,
  email: '',
  passwordHash: null,
  passwordChangedAt: 0,
  updatedAt: 0,
  lastSeenAt: 0,
  timezone: '',
  preferences: { accent: 'indigo', wallpaper: 'aurora' },
  mood: { emoji: '🟢', label: 'Available', updatedAt: 0 },
})

const sanitizeMood = raw => {
  if (!raw || typeof raw !== 'object') return null
  const emoji = typeof raw.emoji === 'string' ? raw.emoji.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 8) : ''
  const label = typeof raw.label === 'string' ? raw.label.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 32) : ''
  if (!emoji && !label) return null
  return { emoji: emoji || '💬', label: label || 'Available', updatedAt: Date.now() }
}

const sanitizePreferences = raw => {
  if (!raw || typeof raw !== 'object') return null
  const out = {}
  if (typeof raw.accent === 'string' && ALLOWED_ACCENTS.has(raw.accent)) out.accent = raw.accent
  if (typeof raw.wallpaper === 'string' && ALLOWED_WALLPAPERS.has(raw.wallpaper)) out.wallpaper = raw.wallpaper
  return Object.keys(out).length ? out : null
}

const sanitizeDisplayName = raw => {
  if (typeof raw !== 'string') return ''
  return raw.replace(/[\u0000-\u001f\u007f]/g, '').trim()
}

const profiles = {
  Shyam: defaultProfile('Shyam'),
  Penguin: defaultProfile('Penguin'),
  _settings: { disappearingMs: 0, pinnedMessage: null },
  _space: { notes: '', dates: [] },
  _push: { Shyam: [], Penguin: [] },
}

const sanitizePinnedMessage = raw => {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) return null
  return {
    id: raw.id.slice(0, 128),
    sender: raw.sender === 'Shyam' ? 'Shyam' : 'Penguin',
    preview: String(raw.preview || '').replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 160),
    isMedia: Boolean(raw.isMedia),
    pinnedAt: typeof raw.pinnedAt === 'number' ? raw.pinnedAt : Date.now(),
  }
}

const defaultScores = () => ({
  ttt: { Shyam: 0, Penguin: 0 },
  c4: { Shyam: 0, Penguin: 0 },
  rps: { Shyam: 0, Penguin: 0 },
  memory: { Shyam: 0, Penguin: 0 },
})

const sanitizeScorePair = raw => ({
  Shyam: Math.max(0, Math.min(99999, Number(raw?.Shyam) || 0)),
  Penguin: Math.max(0, Math.min(99999, Number(raw?.Penguin) || 0)),
})

const sanitizePlaylist = raw => {
  if (!Array.isArray(raw)) return []
  return raw
    .filter(item => item && typeof item.id === 'string' && typeof item.url === 'string' && /^(https?:\/\/|watch_drive:[A-Za-z0-9_-]+)/i.test(item.url.trim()))
    .slice(0, 100)
    .map(item => ({
      id: item.id.slice(0, 64),
      title: String(item.title || 'Track').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 80) || 'Track',
      url: item.url.trim().slice(0, 500),
      addedBy: item.addedBy === 'Shyam' ? 'Shyam' : 'Penguin',
    }))
}

const sanitizeSpace = raw => {
  if (!raw || typeof raw !== 'object') return { notes: '', dates: [], scores: defaultScores(), playlist: [] }
  const notes = typeof raw.notes === 'string' ? raw.notes.slice(0, 10000) : ''
  const dates = Array.isArray(raw.dates)
    ? raw.dates
        .filter(d => d && typeof d.id === 'string' && typeof d.title === 'string' && typeof d.date === 'string')
        .slice(0, 100)
        .map(d => ({
          id: d.id.slice(0, 64),
          title: d.title.trim().slice(0, 80),
          date: d.date.slice(0, 20),
          emoji: typeof d.emoji === 'string' ? d.emoji.slice(0, 8) : '✨',
        }))
    : []
  const rawScores = raw.scores && typeof raw.scores === 'object' ? raw.scores : {}
  const scores = {
    ttt: sanitizeScorePair(rawScores.ttt),
    c4: sanitizeScorePair(rawScores.c4),
    rps: sanitizeScorePair(rawScores.rps),
    memory: sanitizeScorePair(rawScores.memory),
  }
  const playlist = sanitizePlaylist(raw.playlist)
  return { notes, dates, scores, playlist }
}

const applyStoredProfiles = raw => {
  if (!raw || typeof raw !== 'object') return
  for (const id of ACCOUNT_IDS) {
    const entry = raw[id]
    if (!entry || typeof entry !== 'object') continue
    const nextName = sanitizeDisplayName(entry.displayName)
    if (nextName && nextName.length <= 32) profiles[id].displayName = nextName
    if (typeof entry.email === 'string') {
      const cleanedEmail = sanitizeEmail(entry.email)
      profiles[id].email = cleanedEmail || ''
    }
    if (typeof entry.passwordHash === 'string' && entry.passwordHash.includes(':')) {
      profiles[id].passwordHash = entry.passwordHash
    }
    if (typeof entry.passwordChangedAt === 'number' && Number.isFinite(entry.passwordChangedAt)) {
      profiles[id].passwordChangedAt = entry.passwordChangedAt
    }
    if (typeof entry.updatedAt === 'number' && Number.isFinite(entry.updatedAt)) {
      profiles[id].updatedAt = entry.updatedAt
    }
    const prefs = sanitizePreferences(entry.preferences)
    if (prefs) {
      profiles[id].preferences = { ...profiles[id].preferences, ...prefs }
    }
    const mood = sanitizeMood(entry.mood)
    if (mood) {
      profiles[id].mood = mood
    }
    if (typeof entry.lastSeenAt === 'number' && Number.isFinite(entry.lastSeenAt)) {
      profiles[id].lastSeenAt = entry.lastSeenAt
    }
    if (typeof entry.timezone === 'string' && entry.timezone.length <= 64) {
      profiles[id].timezone = entry.timezone
    }
  }
  if (raw._settings && typeof raw._settings === 'object') {
    const ms = Number(raw._settings.disappearingMs)
    if (ALLOWED_DISAPPEARING_MS.has(ms)) profiles._settings.disappearingMs = ms
    if (Object.prototype.hasOwnProperty.call(raw._settings, 'pinnedMessage')) {
      profiles._settings.pinnedMessage = sanitizePinnedMessage(raw._settings.pinnedMessage)
    }
  }
  if (raw._space && typeof raw._space === 'object') {
    profiles._space = sanitizeSpace(raw._space)
  }
  if (raw._push && typeof raw._push === 'object') {
    for (const id of ACCOUNT_IDS) {
      if (Array.isArray(raw._push[id])) {
        profiles._push[id] = raw._push[id].filter(s => s && typeof s.endpoint === 'string').slice(-10)
      }
    }
  }
}

const loadLocalProfiles = () => {
  try {
    if (!fs.existsSync(LOCAL_PROFILES_PATH)) return
    const parsed = JSON.parse(fs.readFileSync(LOCAL_PROFILES_PATH, 'utf8'))
    applyStoredProfiles(parsed)
  } catch (err) {
    console.warn('Could not read local profiles cache:', err.message)
  }
}

const saveLocalProfiles = () => {
  try {
    fs.mkdirSync(path.dirname(LOCAL_PROFILES_PATH), { recursive: true })
    fs.writeFileSync(LOCAL_PROFILES_PATH, JSON.stringify(profiles, null, 2), 'utf8')
  } catch (err) {
    console.warn('Could not write local profiles cache:', err.message)
  }
}

loadLocalProfiles()

let scheduledMessages = []
const loadLocalScheduled = () => {
  try {
    if (!fs.existsSync(LOCAL_SCHEDULED_PATH)) return
    const parsed = JSON.parse(fs.readFileSync(LOCAL_SCHEDULED_PATH, 'utf8'))
    if (Array.isArray(parsed)) scheduledMessages = parsed.filter(item => item && typeof item.id === 'string' && typeof item.sendAt === 'number')
  } catch (err) {
    console.warn('Could not read local scheduled cache:', err.message)
  }
}
const saveLocalScheduled = () => {
  try {
    fs.mkdirSync(path.dirname(LOCAL_SCHEDULED_PATH), { recursive: true })
    fs.writeFileSync(LOCAL_SCHEDULED_PATH, JSON.stringify(scheduledMessages), 'utf8')
  } catch (err) {
    console.warn('Could not write local scheduled cache:', err.message)
  }
}
const persistScheduled = () => {
  saveLocalScheduled()
  if (drive.isEnabled()) {
    drive.saveScheduledMessages(scheduledMessages).catch(err => console.error('Drive scheduled save failed:', err.message))
  }
}
loadLocalScheduled()

const profilesReady = (async () => {
  if (!drive.isEnabled()) return
  try {
    const remote = await Promise.race([
      drive.loadProfiles(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Drive profile load timed out')), 8000)),
    ])
    if (remote && typeof remote === 'object') {
      applyStoredProfiles(remote)
      saveLocalProfiles()
    }
  } catch (err) {
    console.warn('Could not load profiles from Google Drive:', err.message)
  }
  try {
    const remoteScheduled = await Promise.race([
      drive.loadScheduledMessages(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Drive scheduled load timed out')), 8000)),
    ])
    if (Array.isArray(remoteScheduled)) {
      const merged = new Map()
      for (const item of scheduledMessages) if (item?.id) merged.set(item.id, item)
      for (const item of remoteScheduled) if (item?.id && typeof item.sendAt === 'number') merged.set(item.id, item)
      scheduledMessages = Array.from(merged.values()).sort((a, b) => a.sendAt - b.sendAt)
      saveLocalScheduled()
    }
  } catch (err) {
    console.warn('Could not load scheduled messages from Google Drive:', err.message)
  }
  try {
    const remoteLogs = await Promise.race([
      drive.loadCallLogs(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Drive call logs load timed out')), 8000)),
    ])
    if (Array.isArray(remoteLogs)) {
      const merged = new Map()
      for (const item of callLogs) if (item?.id) merged.set(item.id, item)
      for (const item of remoteLogs) if (item?.id) merged.set(item.id, item)
      callLogs = Array.from(merged.values())
        .sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0))
        .slice(0, MAX_CALL_LOGS)
      saveLocalCallLogs()
    }
  } catch (err) {
    console.warn('Could not load call logs from Google Drive:', err.message)
  }
})()

const publicProfiles = () => ({
  Shyam: {
    id: 'Shyam',
    displayName: profiles.Shyam.displayName || 'Shyam',
    role: accounts.Shyam.role,
    preferences: profiles.Shyam.preferences,
    mood: profiles.Shyam.mood || { emoji: '🟢', label: 'Available', updatedAt: 0 },
    lastSeenAt: profiles.Shyam.lastSeenAt || 0,
    timezone: profiles.Shyam.timezone || '',
  },
  Penguin: {
    id: 'Penguin',
    displayName: profiles.Penguin.displayName || 'Penguin',
    role: accounts.Penguin.role,
    preferences: profiles.Penguin.preferences,
    mood: profiles.Penguin.mood || { emoji: '🟢', label: 'Available', updatedAt: 0 },
    lastSeenAt: profiles.Penguin.lastSeenAt || 0,
    timezone: profiles.Penguin.timezone || '',
  },
})

const publicSettings = () => ({
  disappearingMs: profiles._settings?.disappearingMs || 0,
  pinnedMessage: profiles._settings?.pinnedMessage || null,
})

const broadcastSettings = () => {
  broadcastAll({ type: 'settings_updated', settings: publicSettings() })
}

const broadcastSpace = () => {
  broadcastAll({ type: 'space_updated', space: profiles._space })
}

const sendPushToUser = async (targetUser, payload) => {
  if (!pushEnabled || !webPush) return
  const subs = profiles._push?.[targetUser] || []
  if (!subs.length) return
  const body = JSON.stringify(payload)
  const kept = []
  for (const sub of subs) {
    try {
      await webPush.sendNotification(sub, body)
      kept.push(sub)
    } catch (err) {
      if (err?.statusCode !== 404 && err?.statusCode !== 410) kept.push(sub)
    }
  }
  if (kept.length !== subs.length) {
    profiles._push[targetUser] = kept
    saveLocalProfiles()
    if (drive.isEnabled()) drive.saveProfiles(profiles).catch(() => undefined)
  }
}

const effectiveEmailOf = id => {
  const envEmail = envDefaultEmail(id)
  if (envEmail) return envEmail
  return sanitizeEmail(profiles[id]?.email || '')
}

const resolveAccountByEmail = raw => {
  const needle = sanitizeEmail(raw)
  if (!needle) return null
  for (const id of ACCOUNT_IDS) {
    const accountEmail = effectiveEmailOf(id)
    if (accountEmail && constantTimeStringEqual(accountEmail, needle)) return id
  }
  return null
}

const resolveAccountId = raw => {
  if (typeof raw !== 'string') return null
  const needle = raw.trim().toLowerCase()
  if (!needle) return null
  for (const id of ACCOUNT_IDS) {
    if (id.toLowerCase() === needle) return id
  }
  for (const id of ACCOUNT_IDS) {
    if ((profiles[id].displayName || id).trim().toLowerCase() === needle) return id
  }
  return resolveAccountByEmail(needle)
}

const verifyAccountPassword = (accountId, plain) => {
  const account = accounts[accountId]
  if (!account || typeof plain !== 'string' || !plain) return false
  const storedHash = profiles[accountId]?.passwordHash
  if (storedHash) return verifyPasswordHash(plain, storedHash)
  return constantTimeStringEqual(plain, account.password)
}

const broadcastProfiles = () => {
  broadcastAll({ type: 'profile_updated', profiles: publicProfiles() })
}

const createSessionToken = (username, role) => {
  const pv = profiles[username]?.passwordChangedAt || 0
  const payload = Buffer.from(JSON.stringify({ user: username, role, pv, exp: Date.now() + SESSION_TTL_MS })).toString('base64url')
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
    const minPv = profiles[parsed.user]?.passwordChangedAt || 0
    const tokenPv = typeof parsed.pv === 'number' ? parsed.pv : 0
    if (tokenPv < minPv) return null
    return { user: parsed.user, role: accounts[parsed.user].role }
  } catch {
    return null
  }
}

const STREAM_TOKEN_TTL_MS = 2 * 60 * 60 * 1000

const createStreamToken = (username, fileId) => {
  const pv = profiles[username]?.passwordChangedAt || 0
  const payload = Buffer.from(JSON.stringify({
    purpose: 'watch_stream',
    user: username,
    fileId,
    pv,
    exp: Date.now() + STREAM_TOKEN_TTL_MS,
  })).toString('base64url')
  const signature = crypto.createHmac('sha256', sessionSecret).update(payload).digest('base64url')
  return `${payload}.${signature}`
}

const verifyStreamToken = (token, expectedFileId) => {
  if (typeof token !== 'string' || !expectedFileId) return null
  const parts = token.split('.')
  if (parts.length !== 2) return null
  const [payload, signature] = parts
  const expected = crypto.createHmac('sha256', sessionSecret).update(payload).digest('base64url')
  const sigBuf = Buffer.from(signature)
  const expBuf = Buffer.from(expected)
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
    if (
      !parsed ||
      parsed.purpose !== 'watch_stream' ||
      !accounts[parsed.user] ||
      parsed.fileId !== expectedFileId ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Date.now()
    ) return null
    const minPv = profiles[parsed.user]?.passwordChangedAt || 0
    if ((parsed.pv || 0) < minPv) return null
    return { user: parsed.user, role: accounts[parsed.user].role }
  } catch {
    return null
  }
}

const normalizeTurnUrls = raw => {
  const parts = String(raw || '').split(/[\s,;]+/).map(s => s.trim()).filter(Boolean)
  const out = []
  const seen = new Set()
  const add = u => {
    if (!seen.has(u)) { seen.add(u); out.push(u) }
  }
  for (const part of parts) {
    if (/^(stuns?|turns?):/i.test(part)) {
      add(part)
      if (/^turn:/i.test(part) && !/[?&]transport=/i.test(part)) {
        add(`${part}?transport=tcp`)
      }
      continue
    }
    // Strip accidental http:// or https:// prefix if user pasted it
    const bare = part.replace(/^https?:\/\//i, '').replace(/\/+$/, '')
    if (/^[a-z0-9.-]+(?::\d+)?$/i.test(bare)) {
      const withPort = bare.includes(':') ? bare : `${bare}:3478`
      add(`turn:${withPort}`)
      add(`turn:${withPort}?transport=tcp`)
    }
  }
  return out
}

const publicTurnServers = () => {
  const urls = normalizeTurnUrls(process.env.TURN_URL || '')
  if (!urls.length) return []
  const username = (process.env.TURN_USERNAME || '').trim()
  const credential = (process.env.TURN_CREDENTIAL || '').trim()
  return urls.map(url => ({
    urls: url,
    ...(username ? { username } : {}),
    ...(credential ? { credential } : {}),
  }))
}

let cachedDynamicTurn = { servers: [], expiresAt: 0 }
const isDynamicTurnConfigured = () => Boolean(
  (process.env.METERED_TURN_DOMAIN && process.env.METERED_TURN_API_KEY) ||
  (process.env.CLOUDFLARE_TURN_KEY_ID && process.env.CLOUDFLARE_TURN_API_TOKEN),
)

const resolveTurnServers = async () => {
  const staticServers = publicTurnServers()
  if (staticServers.length > 0) return staticServers
  if (cachedDynamicTurn.servers.length > 0 && Date.now() < cachedDynamicTurn.expiresAt) {
    return cachedDynamicTurn.servers
  }
  const cfKeyId = (process.env.CLOUDFLARE_TURN_KEY_ID || '').trim()
  const cfToken = (process.env.CLOUDFLARE_TURN_API_TOKEN || '').trim()
  if (cfKeyId && cfToken) {
    try {
      const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(cfKeyId)}/credentials/generate-ice-servers`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${cfToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ttl: 86400 }),
      })
      if (r.ok) {
        const data = await r.json()
        const list = Array.isArray(data?.iceServers) ? data.iceServers : data?.iceServers ? [data.iceServers] : []
        if (list.length > 0) {
          cachedDynamicTurn = { servers: list, expiresAt: Date.now() + 60 * 60 * 1000 }
          return list
        }
      }
    } catch (err) {
      console.warn('Cloudflare TURN fetch failed:', err.message)
    }
  }
  const meteredDomain = (process.env.METERED_TURN_DOMAIN || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '')
  const meteredKey = (process.env.METERED_TURN_API_KEY || '').trim()
  if (meteredDomain && meteredKey) {
    try {
      const host = meteredDomain.includes('.') ? meteredDomain : `${meteredDomain}.metered.live`
      const r = await fetch(`https://${host}/api/v1/turn/credentials?apiKey=${encodeURIComponent(meteredKey)}`)
      if (r.ok) {
        const list = await r.json()
        if (Array.isArray(list) && list.length > 0) {
          cachedDynamicTurn = { servers: list, expiresAt: Date.now() + 60 * 60 * 1000 }
          return list
        }
      }
    } catch (err) {
      console.warn('Metered TURN fetch failed:', err.message)
    }
  }
  return []
}

const isTurnConfigured = () => publicTurnServers().length > 0 || isDynamicTurnConfigured()

const sanitizeDeviceLabel = raw => {
  if (typeof raw !== 'string') return 'Unknown device'
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 48)
  return cleaned || 'Browser device'
}

const publicSessionsForUser = username => {
  const set = users.get(username)
  if (!set) return []
  const out = []
  for (const s of set) {
    if (s.readyState !== 1) continue
    out.push({
      id: s.socketId,
      deviceLabel: s.deviceLabel || 'Browser device',
      connectedAt: s.connectedAt || Date.now(),
    })
  }
  return out.sort((a, b) => b.connectedAt - a.connectedAt)
}

const broadcastSessions = username => {
  sendToUser(username, { type: 'sessions_updated', sessions: publicSessionsForUser(username) })
}

const setSecurityHeaders = res => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site')
  res.setHeader('Permissions-Policy', 'geolocation=(), payment=(), usb=()')
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'")
}

const setCorsHeaders = (req, res) => {
  setSecurityHeaders(res)
  const origin = req.headers.origin
  if (origin && isAllowedOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin)
  }
  res.setHeader('Vary', 'Origin')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
  res.setHeader('Access-Control-Max-Age', '86400')
}

const sendJson = (res, status, data) => {
  const body = JSON.stringify(data)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(Buffer.byteLength(body)),
    'Cache-Control': 'no-store',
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

const streamRequestToTempFile = (req, maxBytes) => new Promise((resolve, reject) => {
  const tempPath = path.join(os.tmpdir(), `pengiverse-upload-${crypto.randomUUID()}.bin`)
  const out = fs.createWriteStream(tempPath)
  let total = 0
  let failed = false
  const fail = err => {
    if (failed) return
    failed = true
    out.destroy()
    fs.unlink(tempPath, () => undefined)
    reject(err)
  }
  req.on('data', chunk => {
    total += chunk.length
    if (total > maxBytes) {
      req.destroy()
      fail(Object.assign(new Error('File exceeds maximum upload size'), { statusCode: 413 }))
      return
    }
    if (!out.write(chunk)) {
      req.pause()
      out.once('drain', () => { if (!failed) req.resume() })
    }
  })
  req.on('end', () => {
    if (failed) return
    out.end(() => resolve({ filePath: tempPath, totalSize: total }))
  })
  req.on('error', fail)
  out.on('error', fail)
})

const server = http.createServer(async (req, res) => {
  setCorsHeaders(req, res)
  if (req.method === 'OPTIONS') {
    if (req.headers.origin && !isAllowedOrigin(req.headers.origin)) {
      sendJson(res, 403, { error: 'Origin not allowed' })
      return
    }
    res.writeHead(204)
    res.end()
    return
  }

  let parsedUrl
  try {
    parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`)
  } catch {
    sendJson(res, 400, { error: 'Invalid request URL' })
    return
  }
  const pathname = parsedUrl.pathname

  // Block cross-origin state-changing browser requests from unauthorized origins
  if (pathname.startsWith('/api/') && req.headers.origin && !isAllowedOrigin(req.headers.origin)) {
    console.warn(`Blocked cross-origin request: origin=${String(req.headers.origin).slice(0, 80)} path=${pathname}`)
    sendJson(res, 403, { error: 'Origin not allowed' })
    return
  }

  if (req.method === 'GET' && (pathname === '/' || pathname === '/healthz')) {
    sendJson(res, 200, {
      ok: true,
      driveEnabled: drive.isEnabled(),
      pushEnabled,
      emailOtpEnabled: gmail.isEnabled(),
      turnEnabled: isTurnConfigured(),
    })
    return
  }

  if (pathname.startsWith('/api/')) {
    await profilesReady

    // Public Email OTP login endpoints (no existing session token required)
    if (req.method === 'GET' && pathname === '/api/auth/otp/status') {
      sendJson(res, 200, { emailOtpEnabled: gmail.isEnabled() })
      return
    }

    if (req.method === 'POST' && pathname === '/api/auth/otp/request') {
      if (!gmail.isEnabled()) {
        sendJson(res, 503, { error: 'Email OTP is not configured on the server yet. Set GMAIL_REFRESH_TOKEN on Render.' })
        return
      }
      let body
      try {
        body = JSON.parse((await readRequestBody(req, 8 * 1024)).toString('utf8') || '{}')
      } catch {
        sendJson(res, 400, { error: 'Invalid JSON request body.' })
        return
      }
      const email = sanitizeEmail(body.email)
      if (!email) {
        sendJson(res, 400, { error: 'Enter a valid email address.' })
        return
      }
      const ip = getClientIp(req)
      const ipLimit = checkSlidingRate(otpIpRate, ip, OTP_MAX_PER_HOUR_IP, true)
      if (!ipLimit.allowed) {
        sendJson(res, 429, { error: 'Too many code requests. Please try again later.', retryAfterSec: ipLimit.retryAfterSec })
        return
      }
      const accountId = resolveAccountByEmail(email)
      if (!accountId) {
        console.warn(`OTP request rejected: reason=unauthorized_email ip=${ip}`)
        sendJson(res, 403, {
          error: 'This email is not authorized to sign in to PengiVerse.',
        })
        return
      }
      const now = Date.now()
      const existing = otpStore.get(accountId)
      if (existing && now < existing.nextSendAt) {
        const waitSec = Math.max(1, Math.ceil((existing.nextSendAt - now) / 1000))
        sendJson(res, 429, { error: `Please wait ${waitSec}s before requesting another code.`, retryAfterSec: waitSec })
        return
      }
      const acctLimit = checkSlidingRate(otpAccountRate, accountId, OTP_MAX_PER_HOUR_ACCOUNT, true)
      if (!acctLimit.allowed) {
        sendJson(res, 429, { error: 'Hourly OTP limit reached for this account. Try again later or use your password.', retryAfterSec: acctLimit.retryAfterSec })
        return
      }
      const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, '0')
      const salt = crypto.randomBytes(16).toString('hex')
      otpStore.set(accountId, {
        salt,
        hash: hashOtpCode(code, salt),
        expiresAt: now + OTP_TTL_MS,
        attempts: 0,
        nextSendAt: now + OTP_RESEND_COOLDOWN_MS,
      })
      try {
        await gmail.sendOtpEmail({
          to: email,
          displayName: profiles[accountId].displayName || accountId,
          code,
          ttlMinutes: Math.round(OTP_TTL_MS / 60_000),
        })
        sendJson(res, 200, {
          ok: true,
          message: 'A 6-digit login code has been sent to your email.',
          cooldownSec: Math.round(OTP_RESEND_COOLDOWN_MS / 1000),
          expiresInSec: Math.round(OTP_TTL_MS / 1000),
        })
      } catch (err) {
        otpStore.delete(accountId)
        console.error('Gmail OTP send failed:', err.message)
        sendJson(res, 502, { error: 'Could not send OTP email right now. Please try again or use your password.' })
      }
      return
    }

    if (req.method === 'POST' && pathname === '/api/auth/otp/verify') {
      const ip = getClientIp(req)
      const verifyLimit = checkWindowLimit(otpVerifyIpRate, ip, OTP_VERIFY_MAX_PER_IP, OTP_VERIFY_WINDOW_MS, true)
      if (!verifyLimit.allowed) {
        sendJson(res, 429, { error: 'Too many verification attempts. Please try again later.', retryAfterSec: verifyLimit.retryAfterSec })
        return
      }
      let body
      try {
        body = JSON.parse((await readRequestBody(req, 8 * 1024)).toString('utf8') || '{}')
      } catch {
        sendJson(res, 400, { error: 'Invalid JSON request body.' })
        return
      }
      const email = sanitizeEmail(body.email)
      const code = String(body.code || '').replace(/\s+/g, '')
      if (!email || !/^\d{6}$/.test(code)) {
        sendJson(res, 400, { error: 'Enter a valid email and 6-digit code.' })
        return
      }
      const accountId = resolveAccountByEmail(email)
      const entry = accountId ? otpStore.get(accountId) : null
      if (!accountId || !entry) {
        sendJson(res, 401, { error: 'Invalid or expired code. Please request a new one.' })
        return
      }
      if (Date.now() > entry.expiresAt) {
        otpStore.delete(accountId)
        sendJson(res, 401, { error: 'This code has expired. Please request a new one.' })
        return
      }
      if (entry.attempts >= OTP_MAX_ATTEMPTS) {
        otpStore.delete(accountId)
        sendJson(res, 429, { error: 'Too many wrong attempts. Please request a new code.' })
        return
      }
      if (!verifyOtpCode(code, entry)) {
        entry.attempts += 1
        if (entry.attempts >= OTP_MAX_ATTEMPTS) {
          otpStore.delete(accountId)
          sendJson(res, 429, { error: 'Too many wrong attempts. Please request a new code.' })
          return
        }
        const left = OTP_MAX_ATTEMPTS - entry.attempts
        sendJson(res, 401, { error: `Incorrect code. ${left} attempt${left === 1 ? '' : 's'} left.` })
        return
      }
      // Single-use: invalidate immediately on success
      otpStore.delete(accountId)
      const role = accounts[accountId].role
      const token = createSessionToken(accountId, role)
      profiles[accountId].lastSeenAt = Date.now()
      saveLocalProfiles()
      sendJson(res, 200, {
        ok: true,
        user: accountId,
        role,
        displayName: profiles[accountId].displayName || accountId,
        token,
      })
      return
    }

    const isWatchStream = req.method === 'GET' && pathname.startsWith('/api/watch/stream/')
    const watchStreamFileId = isWatchStream
      ? (() => { try { return sanitizeMediaId(decodeURIComponent(pathname.slice('/api/watch/stream/'.length))) } catch { return '' } })()
      : ''
    const queryToken = isWatchStream ? parsedUrl.searchParams.get('token') : ''
    const session = authenticateHttp(req) || (queryToken && watchStreamFileId ? verifyStreamToken(queryToken, watchStreamFileId) : null)
    if (!session) {
      sendJson(res, 401, { error: 'Unauthorized' })
      return
    }

    if (req.method === 'GET' && pathname === '/api/sessions') {
      sendJson(res, 200, { sessions: publicSessionsForUser(session.user) })
      return
    }

    if (req.method === 'GET' && pathname === '/api/ice-servers') {
      const turnServers = await resolveTurnServers()
      sendJson(res, 200, {
        turnEnabled: turnServers.length > 0,
        iceServers: turnServers,
      })
      return
    }

    if (req.method === 'GET' && pathname === '/api/drive/status') {
      sendJson(res, 200, { enabled: drive.isEnabled() })
      return
    }

    if (req.method === 'GET' && pathname === '/api/watch/videos') {
      if (!drive.isEnabled()) {
        sendJson(res, 200, { enabled: false, videos: [] })
        return
      }
      try {
        const rawVideos = await drive.listWatchVideos()
        const videos = rawVideos.map(v => ({
          ...v,
          streamToken: createStreamToken(session.user, v.id),
        }))
        sendJson(res, 200, { enabled: true, folder: 'PengiVerse/Watch_Together', videos })
      } catch (err) {
        sendJson(res, 502, { error: err.message || 'Failed to list Watch_Together videos' })
      }
      return
    }

    if (req.method === 'GET' && pathname.startsWith('/api/watch/stream-token/')) {
      let fileId
      try {
        fileId = sanitizeMediaId(decodeURIComponent(pathname.slice('/api/watch/stream-token/'.length)))
      } catch {
        sendJson(res, 400, { error: 'Invalid video id' })
        return
      }
      sendJson(res, 200, { id: fileId, streamToken: createStreamToken(session.user, fileId), expiresInSec: Math.round(STREAM_TOKEN_TTL_MS / 1000) })
      return
    }

    if (req.method === 'POST' && pathname === '/api/watch/upload') {
      if (!drive.isEnabled()) {
        sendJson(res, 503, { error: 'Google Drive storage is not configured' })
        return
      }
      let tempFile = null
      try {
        tempFile = await streamRequestToTempFile(req, MAX_WATCH_UPLOAD_BYTES)
        const rawName = parsedUrl.searchParams.get('name') || 'video.mp4'
        const rawMime = parsedUrl.searchParams.get('mimeType') || req.headers['content-type'] || 'video/mp4'
        const uploaded = await drive.uploadWatchVideoFromFile({
          fileName: rawName,
          mimeType: rawMime,
          filePath: tempFile.filePath,
          totalSize: tempFile.totalSize,
          uploader: session.user,
        })
        const video = { ...uploaded, streamToken: createStreamToken(session.user, uploaded.id) }
        broadcastAll({ type: 'watch_library_updated' })
        sendJson(res, 200, { ok: true, video })
      } catch (err) {
        sendJson(res, err.statusCode || 502, { error: err.message || 'Failed to upload video to Watch_Together' })
      } finally {
        if (tempFile?.filePath) fs.unlink(tempFile.filePath, () => undefined)
      }
      return
    }

    if (isWatchStream) {
      if (!drive.isEnabled()) {
        sendJson(res, 503, { error: 'Google Drive storage is not configured' })
        return
      }
      let fileId
      try {
        fileId = sanitizeMediaId(decodeURIComponent(pathname.slice('/api/watch/stream/'.length)))
      } catch {
        sendJson(res, 400, { error: 'Invalid video id' })
        return
      }
      try {
        const streamInfo = await drive.openWatchVideoStream(fileId, req.headers.range)
        if (!streamInfo || !streamInfo.webStream) {
          sendJson(res, 404, { error: 'Video not found in Watch_Together' })
          return
        }
        const respHeaders = {
          'Content-Type': streamInfo.contentType,
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'private, max-age=3600',
        }
        if (streamInfo.contentLength) respHeaders['Content-Length'] = streamInfo.contentLength
        if (streamInfo.contentRange) respHeaders['Content-Range'] = streamInfo.contentRange
        res.writeHead(streamInfo.status, respHeaders)
        const nodeStream = Readable.fromWeb(streamInfo.webStream)
        res.on('close', () => {
          if (!res.writableEnded) nodeStream.destroy()
        })
        nodeStream.on('error', () => {
          if (!res.headersSent) res.writeHead(502)
          res.end()
        })
        nodeStream.pipe(res)
      } catch (err) {
        if (!res.headersSent) {
          sendJson(res, 502, { error: err.message || 'Failed to stream video from Drive' })
        } else {
          res.end()
        }
      }
      return
    }

    if (req.method === 'DELETE' && pathname.startsWith('/api/watch/videos/')) {
      if (!drive.isEnabled()) {
        sendJson(res, 503, { error: 'Google Drive storage is not configured' })
        return
      }
      let fileId
      try {
        fileId = sanitizeMediaId(decodeURIComponent(pathname.slice('/api/watch/videos/'.length)))
      } catch {
        sendJson(res, 400, { error: 'Invalid video id' })
        return
      }
      try {
        const result = await drive.deleteWatchVideo(fileId)
        if (result.forbidden) {
          sendJson(res, 403, { error: 'File is not in Watch_Together folder' })
          return
        }
        broadcastAll({ type: 'watch_library_updated' })
        sendJson(res, 200, { ok: true, id: fileId, ...result })
      } catch (err) {
        sendJson(res, 502, { error: err.message || 'Failed to delete Watch_Together video' })
      }
      return
    }

    if (req.method === 'GET' && pathname === '/api/call-logs') {
      sendJson(res, 200, { logs: callLogs })
      return
    }

    if (req.method === 'DELETE' && pathname === '/api/call-logs') {
      callLogs = []
      persistCallLogs()
      broadcastAll({ type: 'call_logs_cleared' })
      sendJson(res, 200, { ok: true })
      return
    }

    if (req.method === 'DELETE' && pathname.startsWith('/api/call-logs/')) {
      const id = decodeURIComponent(pathname.slice('/api/call-logs/'.length))
      const before = callLogs.length
      callLogs = callLogs.filter(x => x.id !== id)
      if (callLogs.length !== before) {
        persistCallLogs()
        broadcastAll({ type: 'call_log_deleted', id })
      }
      sendJson(res, 200, { ok: true, id, deleted: callLogs.length !== before })
      return
    }

    if (req.method === 'GET' && pathname === '/api/scheduled') {
      const items = scheduledMessages
        .filter(item => item.from === session.user)
        .sort((a, b) => a.sendAt - b.sendAt)
      sendJson(res, 200, { ok: true, items })
      return
    }

    if (req.method === 'POST' && pathname === '/api/scheduled') {
      let body
      try {
        body = JSON.parse((await readRequestBody(req, 64 * 1024)).toString('utf8') || '{}')
      } catch {
        sendJson(res, 400, { error: 'Invalid JSON request body' })
        return
      }
      const sendAt = Number(body.sendAt)
      if (!body.id || typeof body.id !== 'string' || !body.payload?.cipher || !body.payload?.iv) {
        sendJson(res, 400, { error: 'Encrypted message payload and id are required' })
        return
      }
      if (!Number.isFinite(sendAt) || sendAt < Date.now() - 5000) {
        sendJson(res, 400, { error: 'Schedule time must be in the future' })
        return
      }
      const item = {
        id: String(body.id).slice(0, 128),
        from: session.user,
        to: partnerOf(session.user),
        payload: body.payload,
        encScheme: body.encScheme || 'ecdh',
        sendAt,
        createdAt: Date.now(),
        ...(typeof body.displayTime === 'string' ? { displayTime: body.displayTime.slice(0, 32) } : {}),
        ...(body.replyTo && typeof body.replyTo === 'object' ? { replyTo: body.replyTo } : {}),
        ...(typeof body.expiresAt === 'number' && body.expiresAt > 0 ? { expiresAt: body.expiresAt } : {}),
      }
      scheduledMessages = [...scheduledMessages.filter(x => x.id !== item.id), item].sort((a, b) => a.sendAt - b.sendAt)
      persistScheduled()
      sendToUser(session.user, { type: 'scheduled_updated' })
      sendJson(res, 200, { ok: true, item })
      return
    }

    if (req.method === 'POST' && pathname.startsWith('/api/scheduled/') && pathname.endsWith('/send-now')) {
      const id = decodeURIComponent(pathname.slice('/api/scheduled/'.length, -'/send-now'.length))
      const target = scheduledMessages.find(x => x.id === id && x.from === session.user)
      if (!target) {
        sendJson(res, 404, { error: 'Scheduled message not found' })
        return
      }
      scheduledMessages = scheduledMessages.filter(x => x.id !== id)
      persistScheduled()
      dispatchScheduledItem(target)
      sendJson(res, 200, { ok: true, id })
      return
    }

    if (req.method === 'PATCH' && pathname.startsWith('/api/scheduled/')) {
      const id = decodeURIComponent(pathname.slice('/api/scheduled/'.length))
      const idx = scheduledMessages.findIndex(x => x.id === id && x.from === session.user)
      if (idx === -1) {
        sendJson(res, 404, { error: 'Scheduled message not found' })
        return
      }
      let body
      try {
        body = JSON.parse((await readRequestBody(req, 64 * 1024)).toString('utf8') || '{}')
      } catch {
        sendJson(res, 400, { error: 'Invalid JSON request body' })
        return
      }
      const existing = scheduledMessages[idx]
      const nextSendAt = body.sendAt !== undefined ? Number(body.sendAt) : existing.sendAt
      if (!Number.isFinite(nextSendAt) || nextSendAt < Date.now() - 5000) {
        sendJson(res, 400, { error: 'Schedule time must be in the future' })
        return
      }
      if (body.payload && (!body.payload.cipher || !body.payload.iv)) {
        sendJson(res, 400, { error: 'Invalid encrypted payload' })
        return
      }
      const updated = {
        ...existing,
        payload: body.payload || existing.payload,
        encScheme: body.encScheme || existing.encScheme,
        sendAt: nextSendAt,
        updatedAt: Date.now(),
        ...(typeof body.displayTime === 'string' ? { displayTime: body.displayTime.slice(0, 32) } : {}),
        ...(typeof body.expiresAt === 'number' && body.expiresAt > 0 ? { expiresAt: body.expiresAt } : {}),
      }
      scheduledMessages = scheduledMessages.map((x, i) => i === idx ? updated : x).sort((a, b) => a.sendAt - b.sendAt)
      persistScheduled()
      sendToUser(session.user, { type: 'scheduled_updated' })
      sendJson(res, 200, { ok: true, item: updated })
      return
    }

    if (req.method === 'DELETE' && pathname.startsWith('/api/scheduled/')) {
      const id = decodeURIComponent(pathname.slice('/api/scheduled/'.length))
      const before = scheduledMessages.length
      scheduledMessages = scheduledMessages.filter(x => !(x.id === id && x.from === session.user))
      if (scheduledMessages.length !== before) {
        persistScheduled()
        sendToUser(session.user, { type: 'scheduled_updated' })
      }
      sendJson(res, 200, { ok: true, id, deleted: scheduledMessages.length !== before })
      return
    }

    if (req.method === 'POST' && pathname === '/api/sessions/revoke-others') {
      const accountId = session.user
      const prevChangedAt = profiles[accountId].passwordChangedAt || 0
      profiles[accountId] = {
        ...profiles[accountId],
        passwordChangedAt: Math.max(Date.now(), prevChangedAt + 1),
        updatedAt: Date.now(),
      }
      saveLocalProfiles()
      if (drive.isEnabled()) {
        drive.saveProfiles(profiles).catch(err => console.error('Drive revoke save failed:', err.message))
      }
      const token = createSessionToken(accountId, session.role)
      sendJson(res, 200, { ok: true, token })
      return
    }

    if (req.method === 'POST' && pathname === '/api/sessions/logout-all') {
      const accountId = session.user
      const prevChangedAt = profiles[accountId].passwordChangedAt || 0
      profiles[accountId] = {
        ...profiles[accountId],
        passwordChangedAt: Math.max(Date.now(), prevChangedAt + 1),
        lastSeenAt: Date.now(),
        updatedAt: Date.now(),
      }
      saveLocalProfiles()
      if (drive.isEnabled()) {
        drive.saveProfiles(profiles).catch(err => console.error('Drive logout-all save failed:', err.message))
      }
      const activeSockets = [...getSockets(accountId)]
      for (const s of activeSockets) {
        send(s, { type: 'force_logout', reason: 'Logged out from all devices' })
        removeUserSocket(accountId, s)
        cleanupSocketFromCalls(s, accountId)
        try { s.close(4002, 'Logged out from all devices') } catch { /* ignore */ }
      }
      sendToUser(partnerOf(accountId), { type: 'presence', user: accountId, online: false, profiles: publicProfiles() })
      sendJson(res, 200, { ok: true, disconnected: activeSockets.length })
      return
    }

    if (req.method === 'GET' && pathname === '/api/backup') {
      try {
        const messages = drive.isEnabled() ? await drive.loadMessages() : []
        const backup = {
          version: 1,
          app: 'PengiVerse',
          exportedAt: new Date().toISOString(),
          profiles: publicProfiles(),
          settings: publicSettings(),
          space: profiles._space,
          messages,
        }
        const body = JSON.stringify(backup, null, 2)
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Disposition': `attachment; filename="PengiVerse_backup_${new Date().toISOString().slice(0, 10)}.json"`,
          'Content-Length': String(Buffer.byteLength(body)),
        })
        res.end(body)
      } catch (err) {
        sendJson(res, 502, { error: err.message || 'Failed to build backup' })
      }
      return
    }

    if (req.method === 'GET' && pathname === '/api/drive/quota') {
      if (!drive.isEnabled()) {
        sendJson(res, 200, { enabled: false, quota: null })
        return
      }
      try {
        const quota = await drive.getStorageQuota()
        sendJson(res, 200, { enabled: true, quota })
      } catch (err) {
        sendJson(res, 502, { error: err.message || 'Failed to read Drive quota' })
      }
      return
    }

    if (req.method === 'GET' && pathname === '/api/space') {
      sendJson(res, 200, { space: profiles._space, persisted: drive.isEnabled() ? 'drive' : 'session' })
      return
    }

    if (req.method === 'POST' && pathname === '/api/space') {
      let body
      try {
        const rawBody = await readRequestBody(req, 64 * 1024)
        body = JSON.parse(rawBody.toString('utf8') || '{}')
      } catch {
        sendJson(res, 400, { error: 'Invalid JSON request body' })
        return
      }
      const prevSpace = { ...profiles._space, dates: [...(profiles._space.dates || [])] }
      profiles._space = sanitizeSpace({
        notes: Object.prototype.hasOwnProperty.call(body, 'notes') ? body.notes : profiles._space.notes,
        dates: Object.prototype.hasOwnProperty.call(body, 'dates') ? body.dates : profiles._space.dates,
        scores: Object.prototype.hasOwnProperty.call(body, 'scores') ? body.scores : profiles._space.scores,
        playlist: Object.prototype.hasOwnProperty.call(body, 'playlist') ? body.playlist : profiles._space.playlist,
      })
      try {
        if (drive.isEnabled()) await drive.saveProfiles(profiles)
        saveLocalProfiles()
      } catch (err) {
        profiles._space = prevSpace
        sendJson(res, 502, { error: err.message || 'Failed to save shared space to Drive' })
        return
      }
      broadcastSpace()
      sendJson(res, 200, { ok: true, space: profiles._space, persisted: drive.isEnabled() ? 'drive' : 'session' })
      return
    }

    if (req.method === 'GET' && pathname === '/api/push/public-key') {
      sendJson(res, 200, { enabled: pushEnabled, publicKey: pushEnabled ? vapidPublicKey : '' })
      return
    }

    if (req.method === 'POST' && pathname === '/api/push/subscribe') {
      let sub
      try {
        sub = JSON.parse((await readRequestBody(req, 16 * 1024)).toString('utf8') || '{}')
      } catch {
        sendJson(res, 400, { error: 'Invalid subscription payload' })
        return
      }
      if (!sub?.endpoint || typeof sub.endpoint !== 'string' || !isAllowedPushEndpoint(sub.endpoint)) {
        sendJson(res, 400, { error: 'A valid HTTPS browser push subscription endpoint is required.' })
        return
      }
      const list = (profiles._push[session.user] || []).filter(s => s.endpoint !== sub.endpoint)
      list.push(sub)
      profiles._push[session.user] = list.slice(-10)
      saveLocalProfiles()
      if (drive.isEnabled()) drive.saveProfiles(profiles).catch(() => undefined)
      sendJson(res, 200, { ok: true, enabled: pushEnabled })
      return
    }

    if (req.method === 'DELETE' && pathname === '/api/push/subscribe') {
      let body = {}
      try {
        body = JSON.parse((await readRequestBody(req, 8 * 1024)).toString('utf8') || '{}')
      } catch { /* ignore */ }
      if (body.endpoint) {
        profiles._push[session.user] = (profiles._push[session.user] || []).filter(s => s.endpoint !== body.endpoint)
      } else {
        profiles._push[session.user] = []
      }
      saveLocalProfiles()
      if (drive.isEnabled()) drive.saveProfiles(profiles).catch(() => undefined)
      sendJson(res, 200, { ok: true })
      return
    }

    if (req.method === 'GET' && pathname === '/api/profile') {
      const envEmail = envDefaultEmail(session.user)
      const storedEmail = sanitizeEmail(profiles[session.user].email || '')
      sendJson(res, 200, {
        user: session.user,
        role: session.role,
        displayName: profiles[session.user].displayName,
        email: envEmail || storedEmail,
        emailSource: envEmail ? 'env' : storedEmail ? 'profile' : 'none',
        emailLocked: Boolean(envEmail),
        emailOtpEnabled: gmail.isEnabled(),
        preferences: profiles[session.user].preferences,
        settings: publicSettings(),
        profiles: publicProfiles(),
        persisted: drive.isEnabled() ? 'drive' : 'session',
      })
      return
    }

    if (req.method === 'POST' && pathname === '/api/profile') {
      let body
      try {
        const rawBody = await readRequestBody(req, 16 * 1024)
        body = JSON.parse(rawBody.toString('utf8') || '{}')
      } catch {
        sendJson(res, 400, { error: 'Invalid JSON request body' })
        return
      }

      const accountId = session.user
      const partnerId = partnerOf(accountId)
      const hasName = Object.prototype.hasOwnProperty.call(body, 'displayName')
      const hasEmail = Object.prototype.hasOwnProperty.call(body, 'email')
      const hasPassword = Object.prototype.hasOwnProperty.call(body, 'newPassword') && body.newPassword !== ''
      const hasPreferences = Object.prototype.hasOwnProperty.call(body, 'preferences')
      const hasDisappearing = Object.prototype.hasOwnProperty.call(body, 'disappearingMs')
      if (!hasName && !hasEmail && !hasPassword && !hasPreferences && !hasDisappearing) {
        sendJson(res, 400, { error: 'Provide a profile, email, password, or preference update.' })
        return
      }

      const prevProfile = { ...profiles[accountId], preferences: { ...profiles[accountId].preferences } }
      const prevSettings = { ...profiles._settings }
      let nextName = prevProfile.displayName
      let passwordChanged = false
      let settingsChanged = false

      if (hasName) {
        nextName = sanitizeDisplayName(body.displayName)
        if (!nextName) {
          sendJson(res, 400, { error: 'Display name cannot be empty.' })
          return
        }
        if (nextName.length > 32) {
          sendJson(res, 400, { error: 'Display name must be 32 characters or fewer.' })
          return
        }
        const lower = nextName.toLowerCase()
        if (lower === partnerId.toLowerCase() || lower === (profiles[partnerId].displayName || partnerId).toLowerCase()) {
          sendJson(res, 409, { error: 'That name is already used by your partner.' })
          return
        }
      }

      if (hasDisappearing) {
        const ms = Number(body.disappearingMs)
        if (!ALLOWED_DISAPPEARING_MS.has(ms)) {
          sendJson(res, 400, { error: 'Unsupported disappearing messages duration.' })
          return
        }
        profiles._settings = { ...profiles._settings, disappearingMs: ms }
        settingsChanged = true
      }

      if (hasPreferences) {
        const nextPrefs = sanitizePreferences(body.preferences)
        if (!nextPrefs) {
          profiles._settings = prevSettings
          sendJson(res, 400, { error: 'Unsupported preference values.' })
          return
        }
        profiles[accountId] = {
          ...profiles[accountId],
          preferences: { ...profiles[accountId].preferences, ...nextPrefs },
          updatedAt: Date.now(),
        }
      }

      if (hasPassword) {
        const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : ''
        const newPassword = typeof body.newPassword === 'string' ? body.newPassword : ''
        if (!currentPassword) {
          profiles[accountId] = prevProfile
          profiles._settings = prevSettings
          sendJson(res, 400, { error: 'Enter your current password to set a new one.' })
          return
        }
        const clientIp = getClientIp(req)
        const lockState = isAuthLockedOut(clientIp, accountId)
        if (!lockState.allowed) {
          sendJson(res, 429, { error: `Too many failed attempts. Try again in ${Math.ceil(lockState.retryAfterSec / 60)} min.` })
          return
        }
        if (!verifyAccountPassword(accountId, currentPassword)) {
          recordAuthFailure(clientIp, accountId)
          profiles[accountId] = prevProfile
          profiles._settings = prevSettings
          console.warn(`Profile password change rejected: reason=invalid_current_password user=${accountId}`)
          sendJson(res, 403, { error: 'Current password is incorrect.' })
          return
        }
        if (newPassword.length < 6) {
          profiles[accountId] = prevProfile
          profiles._settings = prevSettings
          sendJson(res, 400, { error: 'New password must be at least 6 characters.' })
          return
        }
        if (newPassword.length > 128) {
          profiles[accountId] = prevProfile
          profiles._settings = prevSettings
          sendJson(res, 400, { error: 'New password must be 128 characters or fewer.' })
          return
        }
        profiles[accountId] = {
          ...profiles[accountId],
          passwordHash: hashPassword(newPassword),
          passwordChangedAt: Math.max(Date.now(), (prevProfile.passwordChangedAt || 0) + 1),
          updatedAt: Date.now(),
        }
        passwordChanged = true
      }

      if (hasEmail) {
        if (isEmailLockedByEnv(accountId)) {
          profiles[accountId] = prevProfile
          profiles._settings = prevSettings
          sendJson(res, 403, { error: 'Login email is locked to the authorized address by server policy.' })
          return
        }
        const rawEmail = typeof body.email === 'string' ? body.email.trim() : ''
        const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : ''
        if (!currentPassword) {
          profiles[accountId] = prevProfile
          profiles._settings = prevSettings
          sendJson(res, 400, { error: 'Enter your current password to update your login email.' })
          return
        }
        const clientIp = getClientIp(req)
        const lockState = isAuthLockedOut(clientIp, accountId)
        if (!lockState.allowed) {
          sendJson(res, 429, { error: `Too many failed attempts. Try again in ${Math.ceil(lockState.retryAfterSec / 60)} min.` })
          return
        }
        if (!verifyAccountPassword(accountId, currentPassword)) {
          recordAuthFailure(clientIp, accountId)
          profiles[accountId] = prevProfile
          profiles._settings = prevSettings
          console.warn(`Profile email change rejected: reason=invalid_current_password user=${accountId}`)
          sendJson(res, 403, { error: 'Current password is incorrect.' })
          return
        }
        if (!rawEmail) {
          profiles[accountId] = {
            ...profiles[accountId],
            email: '',
            updatedAt: Date.now(),
          }
          otpStore.delete(accountId)
        } else {
          const nextEmail = sanitizeEmail(rawEmail)
          if (!nextEmail) {
            profiles[accountId] = prevProfile
            profiles._settings = prevSettings
            sendJson(res, 400, { error: 'Enter a valid email address.' })
            return
          }
          const partnerEmail = effectiveEmailOf(partnerId)
          if (partnerEmail && constantTimeStringEqual(partnerEmail, nextEmail)) {
            profiles[accountId] = prevProfile
            profiles._settings = prevSettings
            sendJson(res, 409, { error: 'That email is already linked to your partner.' })
            return
          }
          profiles[accountId] = {
            ...profiles[accountId],
            email: nextEmail,
            updatedAt: Date.now(),
          }
          otpStore.delete(accountId)
        }
      }

      if (hasName) {
        profiles[accountId] = {
          ...profiles[accountId],
          displayName: nextName,
          updatedAt: Date.now(),
        }
      }

      try {
        if (drive.isEnabled()) {
          await drive.saveProfiles(profiles)
        }
        saveLocalProfiles()
      } catch (err) {
        profiles[accountId] = prevProfile
        profiles._settings = prevSettings
        sendJson(res, 502, { error: err.message || 'Failed to save profile changes to Google Drive.' })
        return
      }

      const newToken = passwordChanged ? createSessionToken(accountId, session.role) : undefined
      broadcastProfiles()
      if (settingsChanged) broadcastSettings()
      const envEmail = envDefaultEmail(accountId)
      const storedEmail = sanitizeEmail(profiles[accountId].email || '')
      sendJson(res, 200, {
        ok: true,
        user: accountId,
        displayName: profiles[accountId].displayName,
        email: envEmail || storedEmail,
        emailSource: envEmail ? 'env' : storedEmail ? 'profile' : 'none',
        emailLocked: Boolean(envEmail),
        emailOtpEnabled: gmail.isEnabled(),
        preferences: profiles[accountId].preferences,
        settings: publicSettings(),
        profiles: publicProfiles(),
        persisted: drive.isEnabled() ? 'drive' : 'session',
        passwordChanged,
        ...(newToken ? { token: newToken } : {}),
      })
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
        let tempFile = null
        try {
          tempFile = await streamRequestToTempFile(req, MAX_MEDIA_UPLOAD_BYTES)
          const rawName = parsedUrl.searchParams.get('name') || 'file'
          const uploaded = await drive.uploadMediaFromFile({
            id: mediaId,
            sender: session.user,
            fileName: rawName,
            filePath: tempFile.filePath,
            totalSize: tempFile.totalSize,
          })
          sendJson(res, 200, { ok: true, id: mediaId, ...uploaded })
        } catch (err) {
          sendJson(res, err.statusCode || 502, { error: err.message || 'Failed to upload media to Drive' })
        } finally {
          if (tempFile?.filePath) fs.unlink(tempFile.filePath, () => undefined)
        }
        return
      }

      if (req.method === 'DELETE') {
        try {
          if (drive.isEnabled()) {
            const matches = await drive.findAllMediaByPengiverseId(mediaId)
            const foreign = matches.some(f => f?.appProperties?.owner && f.appProperties.owner !== session.user)
            if (foreign) {
              sendJson(res, 403, { error: 'You can only delete media you sent.' })
              return
            }
          }
          const result = await drive.deleteMedia(mediaId)
          drive.mutateMessage(mediaId, item => {
            if (item.from !== session.user) return null
            return { ...item, deleted: true, payload: null, meta: null, editedAt: Date.now() }
          }).catch(() => undefined)
          sendToUser(partnerOf(session.user), { type: 'message_delete', from: session.user, id: mediaId })
          sendToUser(session.user, { type: 'message_delete', from: session.user, id: mediaId })
          sendJson(res, 200, { ok: true, id: mediaId, ...result })
        } catch (err) {
          sendJson(res, 502, { error: err.message || 'Failed to delete media from Drive' })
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
            'Content-Disposition': 'attachment',
            'X-Content-Type-Options': 'nosniff',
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

const wss = new WebSocketServer({
  server,
  maxPayload: WS_MAX_PAYLOAD_BYTES,
  verifyClient: (info, cb) => {
    const origin = info.origin
    if (origin && !isAllowedOrigin(origin)) {
      console.warn(`Blocked cross-origin WebSocket: origin=${String(origin).slice(0, 80)}`)
      cb(false, 403, 'Origin not allowed')
      return
    }
    const ip = getClientIp(info.req)
    const count = wsConnsByIp.get(ip) || 0
    if (count >= WS_MAX_CONNS_PER_IP) {
      cb(false, 429, 'Too many connections')
      return
    }
    cb(true)
  },
})

const send = (socket, payload) => {
  if (socket?.readyState === 1) socket.send(JSON.stringify(payload))
}

const partnerOf = username => username === 'Shyam' ? 'Penguin' : 'Shyam'

wss.on('connection', (socket, req) => {
  let user = null
  const clientIp = getClientIp(req)
  wsConnsByIp.set(clientIp, (wsConnsByIp.get(clientIp) || 0) + 1)
  socket.socketId = crypto.randomUUID()
  const authTimer = setTimeout(() => {
    if (!user && socket.readyState === 1) {
      send(socket, { type: 'auth_error', error: 'Authentication timeout' })
      socket.close(4001, 'Auth timeout')
    }
  }, WS_AUTH_TIMEOUT_MS)
  const releaseIpSlot = () => {
    clearTimeout(authTimer)
    const cur = (wsConnsByIp.get(clientIp) || 1) - 1
    if (cur <= 0) wsConnsByIp.delete(clientIp)
    else wsConnsByIp.set(clientIp, cur)
  }
  socket.once('close', releaseIpSlot)

  socket.on('message', async raw => {
    let message
    try { message = JSON.parse(raw.toString()) } catch { send(socket, { type: 'error', error: 'Invalid message format' }); return }
    if (!message || typeof message !== 'object' || Array.isArray(message)) return

    if (message.type === 'ping') {
      send(socket, { type: 'pong', ts: Date.now() })
      return
    }

    if (message.type === 'register') {
      await profilesReady
      if (socket.readyState !== 1) return
      const accountId = resolveAccountId(message.user)
      const lockState = isAuthLockedOut(clientIp, accountId)
      if (!lockState.allowed) {
        send(socket, {
          type: 'auth_error',
          error: `Too many failed login attempts. Try again in ${Math.ceil(lockState.retryAfterSec / 60)} min.`,
        })
        socket.close(4029, 'Too many attempts')
        return
      }
      const account = accountId ? accounts[accountId] : null
      const tokenSession = message.token ? verifySessionToken(message.token) : null
      const validPassword = Boolean(accountId && message.password && verifyAccountPassword(accountId, message.password))
      const validToken = Boolean(accountId && tokenSession && tokenSession.user === accountId)
      if (!validPassword && !validToken) {
        if (!message.token) recordAuthFailure(clientIp, accountId)
        const reason = !accountId ? 'unknown_user' : message.token ? 'invalid_token' : 'invalid_password'
        console.warn(`Auth rejected: reason=${reason}${accountId ? ` user=${accountId}` : ''} ip=${clientIp}`)
        send(socket, {
          type: 'auth_error',
          error: message.token ? 'Session expired. Please sign in again.' : 'Invalid username or password',
        })
        socket.close(4001, 'Unauthorized')
        return
      }
      clearTimeout(authTimer)
      if (validPassword) authFailAccountMap.delete(`${clientIp}|${accountId}`)
      if (user && user !== accountId) {
        removeUserSocket(user, socket)
        cleanupSocketFromCalls(socket, user)
      }
      user = accountId
      socket.deviceLabel = sanitizeDeviceLabel(message.deviceLabel)
      socket.connectedAt = Date.now()
      const wasOnline = isUserOnline(user)
      addUserSocket(user, socket)
      profiles[user].lastSeenAt = Date.now()
      if (typeof message.timezone === 'string' && message.timezone.length <= 64) {
        profiles[user].timezone = message.timezone
      }
      saveLocalProfiles()
      const token = createSessionToken(user, account.role)
      const turnServers = await resolveTurnServers()
      send(socket, {
        type: 'registered',
        user,
        socketId: socket.socketId,
        sessions: publicSessionsForUser(user),
        displayName: profiles[user].displayName,
        preferences: profiles[user].preferences,
        settings: publicSettings(),
        space: profiles._space,
        profiles: publicProfiles(),
        role: account.role,
        token,
        driveEnabled: drive.isEnabled(),
        pushEnabled,
        ...(turnServers.length ? { iceServers: turnServers } : {}),
        profilePersistence: drive.isEnabled() ? 'drive' : 'session',
        ...(drive.isEnabled() ? { storageKey: storageKeyBase64 } : {}),
      })
      broadcastSessions(user)
      const partner = partnerOf(user)
      send(socket, {
        type: 'presence',
        user: partner,
        displayName: profiles[partner].displayName,
        profiles: publicProfiles(),
        online: isUserOnline(partner),
      })
      sendToUser(partner, {
        type: 'presence',
        user,
        displayName: profiles[user].displayName,
        profiles: publicProfiles(),
        online: true,
      })
      // If a call for this user is already ringing on another device, ring this newly connected device too!
      pruneDeadCalls()
      for (const call of activeCalls.values()) {
        if (call.state === 'ringing' && call.calleeUser === user && call.offerPayload) {
          call.ringingSockets.add(socket)
          send(socket, call.offerPayload)
          for (const iceMsg of call.earlyIce) {
            send(socket, iceMsg)
          }
        }
      }
      if (!wasOnline && drive.isEnabled()) {
        const deliveredAt = Date.now()
        drive.markMessagesDeliveredForUser(user, deliveredAt)
          .then(deliveredIds => {
            if (deliveredIds.length > 0) {
              sendToUser(partner, { type: 'delivered_receipt', from: user, messageIds: deliveredIds, deliveredAt })
            }
          })
          .catch(() => undefined)
      }
      return
    }

    if (message.type === 'logout') {
      if (user) {
        if (message.allDevices === true) {
          const prevChangedAt = profiles[user].passwordChangedAt || 0
          profiles[user] = {
            ...profiles[user],
            passwordChangedAt: Math.max(Date.now(), prevChangedAt + 1),
            lastSeenAt: Date.now(),
            updatedAt: Date.now(),
          }
          saveLocalProfiles()
          if (drive.isEnabled()) {
            drive.saveProfiles(profiles).catch(err => console.error('Drive logout-all save failed:', err.message))
          }
          const activeSockets = [...getSockets(user)]
          for (const s of activeSockets) {
            if (s !== socket) send(s, { type: 'force_logout', reason: 'Logged out from all devices' })
            removeUserSocket(user, s)
            cleanupSocketFromCalls(s, user)
            if (s !== socket) {
              try { s.close(4002, 'Logged out from all devices') } catch { /* ignore */ }
            }
          }
          sendToUser(partnerOf(user), { type: 'presence', user, online: false, profiles: publicProfiles() })
        } else {
          removeUserSocket(user, socket)
          cleanupSocketFromCalls(socket, user)
          profiles[user].lastSeenAt = Date.now()
          saveLocalProfiles()
          if (!isUserOnline(user)) {
            sendToUser(partnerOf(user), { type: 'presence', user, online: false, profiles: publicProfiles() })
          }
        }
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
      const ttlMs = profiles._settings?.disappearingMs || 0
      const expiresAt = message.expiresAt || (ttlMs > 0 ? (message.sentAt || Date.now()) + ttlMs : undefined)
      const record = {
        kind: 'text',
        id: message.id,
        from: user,
        to: message.to,
        payload: message.payload,
        encScheme: message.encScheme || 'ecdh',
        time: message.time,
        sentAt: message.sentAt,
        ...(message.replyTo && typeof message.replyTo === 'object' ? { replyTo: message.replyTo } : {}),
        ...(expiresAt ? { expiresAt } : {}),
      }
      const partnerOnline = isUserOnline(partnerOf(user))
      const deliveredAt = partnerOnline ? Date.now() : undefined
      if (deliveredAt) record.deliveredAt = deliveredAt
      if (drive.isEnabled()) {
        drive.appendMessage(record).catch(err => {
          console.error('Drive message save failed:', err.message)
          if (!partnerOnline) send(socket, { type: 'delivery_error', id: message.id, error: 'Recipient is offline and Drive save failed' })
        })
      }
      if (!partnerOnline) {
        sendPushToUser(partnerOf(user), {
          title: profiles[user].displayName || user,
          body: 'New encrypted message',
          tag: 'pengiverse-msg',
        }).catch(() => undefined)
        if (drive.isEnabled()) {
          send(socket, { type: 'delivery', id: message.id, status: 'sent', stored: true })
        } else {
          send(socket, { type: 'delivery_error', id: message.id, error: 'Recipient is offline' })
        }
        return
      }
      sendToUser(partnerOf(user), { type: 'message', ...record })
      send(socket, { type: 'delivery', id: message.id, status: 'delivered', deliveredAt })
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
      const ttlMs = profiles._settings?.disappearingMs || 0
      const expiresAt = message.expiresAt || (ttlMs > 0 ? (message.sentAt || Date.now()) + ttlMs : undefined)
      const record = {
        kind: 'drive_file',
        id: message.id,
        from: user,
        to: message.to,
        meta: message.meta,
        time: message.time,
        sentAt: message.sentAt,
        ...(message.replyTo && typeof message.replyTo === 'object' ? { replyTo: message.replyTo } : {}),
        ...(expiresAt ? { expiresAt } : {}),
      }
      const partnerOnline = isUserOnline(partnerOf(user))
      const deliveredAt = partnerOnline ? Date.now() : undefined
      if (deliveredAt) record.deliveredAt = deliveredAt
      if (drive.isEnabled()) {
        drive.appendMessage(record).catch(err => console.error('Drive media record save failed:', err.message))
      }
      if (partnerOnline) {
        sendToUser(partnerOf(user), { type: 'drive_file', ...record })
      }
      send(socket, {
        type: 'file_ack',
        id: message.id,
        status: partnerOnline ? 'delivered' : 'sent',
        ...(deliveredAt ? { deliveredAt } : {}),
        stored: drive.isEnabled(),
      })
      return
    }

    if (message.type === 'typing') {
      sendToUser(partnerOf(user), { type: 'typing', from: user, active: Boolean(message.active) })
      return
    }

    if (message.type === 'watch_sync') {
      const action = ['load', 'play', 'pause', 'seek'].includes(message.action) ? message.action : null
      if (!action) return
      const payload = { type: 'watch_sync', from: user, to: partnerOf(user), action }
      if (typeof message.time === 'number' && Number.isFinite(message.time) && message.time >= 0) payload.time = message.time
      if (typeof message.url === 'string') {
        const cleanUrl = message.url.trim()
        if (cleanUrl === '' || /^(https?:\/\/|watch_drive:[A-Za-z0-9_-]+$)/i.test(cleanUrl)) {
          if (cleanUrl.length <= 2000) payload.url = cleanUrl
        }
      }
      sendToUser(partnerOf(user), payload)
      return
    }

    if (message.type === 'watch_react') {
      if (typeof message.emoji !== 'string' || !message.emoji || message.emoji.length > 16) return
      sendToUser(partnerOf(user), { type: 'watch_react', from: user, to: partnerOf(user), emoji: message.emoji })
      return
    }

    if (message.type === 'game_event' || message.type === 'doodle_stroke') {
      sendToUser(partnerOf(user), { ...message, from: user, to: partnerOf(user) })
      return
    }

    if (message.type === 'poll_vote') {
      if (typeof message.id !== 'string' || !message.id || typeof message.optionIndex !== 'number') return
      const optionIndex = Math.max(0, Math.min(9, Math.floor(message.optionIndex)))
      sendToUser(partnerOf(user), { type: 'poll_vote', from: user, id: message.id, optionIndex })
      return
    }

    if (message.type === 'mood_update') {
      const mood = sanitizeMood(message.mood)
      if (!mood) return
      profiles[user].mood = mood
      saveLocalProfiles()
      if (drive.isEnabled()) drive.saveProfiles(profiles).catch(() => undefined)
      broadcastProfiles()
      return
    }

    if (message.type === 'message_star') {
      if (typeof message.id !== 'string' || !message.id) return
      const starred = Boolean(message.starred)
      if (drive.isEnabled()) {
        drive.mutateMessage(message.id, item => ({ ...item, starred })).catch(err => console.error('Drive star save failed:', err.message))
      }
      sendToUser(partnerOf(user), { type: 'message_star', from: user, id: message.id, starred })
      return
    }

    if (message.type === 'read_receipt') {
      if (!Array.isArray(message.messageIds) || !message.messageIds.length) return
      const safeIds = message.messageIds.filter(id => typeof id === 'string' && id.length <= 128).slice(0, 200)
      if (!safeIds.length) return
      const readAt = typeof message.readAt === 'number' ? message.readAt : Date.now()
      if (drive.isEnabled()) {
        drive.markMessagesRead(safeIds, user, readAt).catch(err => console.error('Drive read receipt save failed:', err.message))
      }
      sendToUser(partnerOf(user), { type: 'read_receipt', from: user, messageIds: safeIds, readAt })
      return
    }

    if (message.type === 'message_reaction') {
      if (typeof message.id !== 'string' || !message.id || typeof message.emoji !== 'string' || message.emoji.length > 16) return
      const action = message.action === 'remove' ? 'remove' : 'add'
      if (drive.isEnabled()) {
        drive.mutateMessage(message.id, item => {
          const reactions = item.reactions && typeof item.reactions === 'object' ? { ...item.reactions } : {}
          const list = new Set(Array.isArray(reactions[message.emoji]) ? reactions[message.emoji] : [])
          if (action === 'remove') list.delete(user)
          else list.add(user)
          if (list.size === 0) delete reactions[message.emoji]
          else reactions[message.emoji] = Array.from(list)
          return { ...item, reactions }
        }).catch(err => console.error('Drive reaction save failed:', err.message))
      }
      sendToUser(partnerOf(user), { type: 'message_reaction', from: user, id: message.id, emoji: message.emoji, action })
      return
    }

    if (message.type === 'message_edit') {
      if (typeof message.id !== 'string' || !message.id || !message.payload?.cipher || !message.payload?.iv) return
      const editedAt = typeof message.editedAt === 'number' ? message.editedAt : Date.now()
      if (drive.isEnabled()) {
        drive.mutateMessage(message.id, item => {
          if (item.from !== user || item.deleted) return null
          return { ...item, payload: message.payload, encScheme: message.encScheme || item.encScheme || 'ecdh', editedAt }
        }).catch(err => console.error('Drive edit save failed:', err.message))
      }
      sendToUser(partnerOf(user), {
        type: 'message_edit',
        from: user,
        id: message.id,
        payload: message.payload,
        encScheme: message.encScheme || 'ecdh',
        editedAt,
      })
      return
    }

    if (message.type === 'message_pin') {
      const nextPinned = message.pinnedMessage ? sanitizePinnedMessage(message.pinnedMessage) : null
      profiles._settings = { ...profiles._settings, pinnedMessage: nextPinned }
      saveLocalProfiles()
      if (drive.isEnabled()) drive.saveProfiles(profiles).catch(err => console.error('Drive pin save failed:', err.message))
      broadcastSettings()
      return
    }

    if (message.type === 'message_delete') {
      if (typeof message.id !== 'string' || !message.id) return
      if (drive.isEnabled()) {
        let shouldDeleteMedia = false
        drive.mutateMessage(message.id, item => {
          if (item.from !== user) return null
          if (item.kind === 'drive_file') shouldDeleteMedia = true
          return { ...item, deleted: true, payload: null, meta: null, editedAt: Date.now() }
        })
          .then(() => {
            if (shouldDeleteMedia) {
              return drive.deleteMedia(message.id).catch(err => console.error('Drive media blob cleanup failed:', err.message))
            }
          })
          .catch(err => console.error('Drive delete save failed:', err.message))
      }
      sendToUser(partnerOf(user), { type: 'message_delete', from: user, id: message.id })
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
      const sentCount = sendToUser(partnerOf(user), { ...message, from: user })
      if (!sentCount && message.type === 'file_start') {
        send(socket, { type: 'delivery_error', id: message.id, error: 'Recipient is offline' })
      }
      return
    }

    if (['recording_started', 'recording_stopped'].includes(message.type) && user !== 'Shyam') {
      send(socket, { type: 'error', error: 'Recording control is restricted to Shyam' })
      return
    }

    if (message.type === 'key_exchange') {
      if (message.to !== partnerOf(user)) {
        send(socket, { type: 'error', error: 'Signaling can only be sent to the paired user' })
        return
      }
      sendToUser(partnerOf(user), { ...message, from: user })
      return
    }

    if (['recording_started', 'recording_stopped', 'call_media_state'].includes(message.type)) {
      if (message.type !== 'call_media_state' && user !== 'Shyam') {
        send(socket, { type: 'error', error: 'Recording control is restricted to Shyam' })
        return
      }
      if (message.to !== partnerOf(user)) return
      const call = findCallForSocket(message.callId, socket, user)
      const outbound = message.type === 'call_media_state'
        ? { type: 'call_media_state', from: user, callId: call?.callId, micMuted: Boolean(message.micMuted) }
        : {
            type: message.type,
            from: user,
            callId: call?.callId,
            ...(message.type === 'recording_started' && ['remote', 'local', 'both'].includes(message.mode) ? { mode: message.mode } : {}),
          }
      if (call && call.state === 'answered') {
        const peerSock = socket === call.callerSocket ? call.calleeSocket : call.callerSocket
        if (peerSock?.readyState === 1) send(peerSock, outbound)
      } else {
        sendToUser(partnerOf(user), outbound)
      }
      return
    }

    if (['offer', 'answer', 'ice', 'call_accept', 'call_reject', 'call_end', 'call_busy', 'call_upgrade'].includes(message.type)) {
      if (message.to !== partnerOf(user)) {
        send(socket, { type: 'error', error: 'Signaling can only be sent to the paired user' })
        return
      }
      const callee = partnerOf(user)
      pruneDeadCalls()

      if (message.type === 'offer') {
        const callId = typeof message.callId === 'string' && message.callId ? message.callId.slice(0, 64) : crypto.randomUUID()
        const callMode = message.mode === 'audio' ? 'audio' : 'video'
        const now = Date.now()
        if (!isUserOnline(callee)) {
          sendPushToUser(callee, {
            title: profiles[user].displayName || user,
            body: `Incoming ${callMode} call`,
            tag: 'pengiverse-call',
          }).catch(() => undefined)
          recordCallLog({ id: callId, caller: user, callee, mode: callMode, status: 'missed', startedAt: now, endedAt: now })
          send(socket, { type: 'call_end', from: callee, callId, reason: 'Recipient is offline' })
          return
        }
        if (hasAnsweredCallForUser(callee)) {
          recordCallLog({ id: callId, caller: user, callee, mode: callMode, status: 'busy', startedAt: now, endedAt: now })
          send(socket, { type: 'call_busy', from: callee, callId })
          return
        }
        const ringingSockets = new Set([...getSockets(callee)].filter(s => s.readyState === 1))
        const offerPayload = { ...message, from: user, callId }
        activeCalls.set(callId, {
          callId,
          callerUser: user,
          callerSocket: socket,
          calleeUser: callee,
          calleeSocket: null,
          mode: callMode,
          state: 'ringing',
          ringingSockets,
          offerPayload,
          earlyIce: [],
          createdAt: now,
          answeredAt: 0,
        })
        for (const s of ringingSockets) send(s, offerPayload)
        send(socket, { type: 'call_ringing', from: callee, callId, devices: ringingSockets.size })
        return
      }

      const call = findCallForSocket(message.callId, socket, user)

      if (message.type === 'call_accept') {
        if (!call) {
          send(socket, { type: 'call_answered_elsewhere', callId: message.callId || '', reason: 'Call no longer active' })
          return
        }
        if (call.calleeUser !== user) return
        if (call.state === 'answered' && call.calleeSocket !== socket) {
          send(socket, { type: 'call_answered_elsewhere', callId: call.callId, reason: 'Answered on another device' })
          return
        }
        call.state = 'answered'
        call.calleeSocket = socket
        if (!call.answeredAt) call.answeredAt = Date.now()
        call.earlyIce = []
        call.offerPayload = null
        // Dismiss ringing on ALL other devices of this callee account
        sendToUser(user, { type: 'call_answered_elsewhere', callId: call.callId, reason: 'Answered on another device' }, socket)
        send(call.callerSocket, { ...message, from: user, callId: call.callId })
        return
      }

      if (message.type === 'answer') {
        if (!call) return
        if (call.calleeUser === user) {
          if (call.state === 'ringing') {
            call.state = 'answered'
            call.calleeSocket = socket
            if (!call.answeredAt) call.answeredAt = Date.now()
            call.earlyIce = []
            call.offerPayload = null
            sendToUser(user, { type: 'call_answered_elsewhere', callId: call.callId, reason: 'Answered on another device' }, socket)
          } else if (call.calleeSocket !== socket) {
            send(socket, { type: 'call_answered_elsewhere', callId: call.callId, reason: 'Answered on another device' })
            return
          }
          send(call.callerSocket, { ...message, from: user, callId: call.callId })
        } else if (socket === call.callerSocket && call.calleeSocket) {
          // Answer to a mid-call upgrade offer initiated by callee
          send(call.calleeSocket, { ...message, from: user, callId: call.callId })
        }
        return
      }

      if (message.type === 'ice') {
        if (!call) {
          sendToUser(callee, { ...message, from: user })
          return
        }
        const icePayload = { ...message, from: user, callId: call.callId }
        if (socket === call.callerSocket) {
          if (call.state === 'answered' && call.calleeSocket) {
            send(call.calleeSocket, icePayload)
          } else {
            if (call.earlyIce.length < 60) call.earlyIce.push(icePayload)
            for (const s of call.ringingSockets) send(s, icePayload)
          }
        } else if (socket === call.calleeSocket) {
          send(call.callerSocket, icePayload)
        }
        return
      }

      if (message.type === 'call_upgrade') {
        if (!call || call.state !== 'answered') return
        if (message.mode === 'video') call.mode = 'video'
        const peerSock = socket === call.callerSocket ? call.calleeSocket : call.callerSocket
        if (peerSock?.readyState === 1) send(peerSock, { ...message, from: user, callId: call.callId })
        return
      }

      if (message.type === 'call_reject') {
        if (!call) return
        if (call.state === 'ringing' && call.calleeUser === user) {
          call.ringingSockets.delete(socket)
          if (call.ringingSockets.size === 0) {
            activeCalls.delete(call.callId)
            recordCallLog({
              id: call.callId,
              caller: call.callerUser,
              callee: call.calleeUser,
              mode: call.mode,
              status: 'declined',
              startedAt: call.createdAt,
              endedAt: Date.now(),
            })
            send(call.callerSocket, { type: 'call_reject', from: user, callId: call.callId })
          }
        }
        return
      }

      if (message.type === 'call_busy') {
        if (!call) return
        if (call.state === 'ringing' && call.calleeUser === user) {
          call.ringingSockets.delete(socket)
          if (call.ringingSockets.size === 0) {
            activeCalls.delete(call.callId)
            recordCallLog({
              id: call.callId,
              caller: call.callerUser,
              callee: call.calleeUser,
              mode: call.mode,
              status: 'busy',
              startedAt: call.createdAt,
              endedAt: Date.now(),
            })
            send(call.callerSocket, { type: 'call_busy', from: user, callId: call.callId })
          }
        }
        return
      }

      if (message.type === 'call_end') {
        if (!call) return
        if (call.state === 'ringing' && socket !== call.callerSocket) {
          // Dismissing a ringing call on one device shouldn't hang up other ringing devices
          call.ringingSockets.delete(socket)
          if (call.ringingSockets.size === 0) {
            activeCalls.delete(call.callId)
            recordCallLog({
              id: call.callId,
              caller: call.callerUser,
              callee: call.calleeUser,
              mode: call.mode,
              status: 'declined',
              startedAt: call.createdAt,
              endedAt: Date.now(),
            })
            send(call.callerSocket, { type: 'call_end', from: user, callId: call.callId, reason: message.reason || 'Call declined' })
          }
          return
        }
        activeCalls.delete(call.callId)
        const endTs = Date.now()
        if (call.state === 'answered') {
          recordCallLog({
            id: call.callId,
            caller: call.callerUser,
            callee: call.calleeUser,
            mode: call.mode,
            status: 'completed',
            startedAt: call.createdAt,
            answeredAt: call.answeredAt,
            endedAt: endTs,
          })
        } else {
          recordCallLog({
            id: call.callId,
            caller: call.callerUser,
            callee: call.calleeUser,
            mode: call.mode,
            status: 'cancelled',
            startedAt: call.createdAt,
            endedAt: endTs,
          })
        }
        if (socket === call.callerSocket) {
          if (call.calleeSocket?.readyState === 1) {
            send(call.calleeSocket, { type: 'call_end', from: user, callId: call.callId, reason: message.reason })
          } else {
            for (const s of call.ringingSockets) {
              send(s, { type: 'call_end', from: user, callId: call.callId, reason: message.reason })
            }
          }
        } else if (socket === call.calleeSocket) {
          send(call.callerSocket, { type: 'call_end', from: user, callId: call.callId, reason: message.reason })
        }
        return
      }
    }
  })

  socket.isAlive = true
  socket.on('pong', () => { socket.isAlive = true })

  socket.on('close', () => {
    if (!user) return
    removeUserSocket(user, socket)
    cleanupSocketFromCalls(socket, user)
    broadcastSessions(user)
    if (!isUserOnline(user)) {
      profiles[user].lastSeenAt = Date.now()
      saveLocalProfiles()
      sendToUser(partnerOf(user), { type: 'presence', user, online: false, profiles: publicProfiles() })
    }
  })

  socket.on('error', () => {
    if (!user) return
    removeUserSocket(user, socket)
    cleanupSocketFromCalls(socket, user)
    broadcastSessions(user)
    if (!isUserOnline(user)) {
      profiles[user].lastSeenAt = Date.now()
      saveLocalProfiles()
      sendToUser(partnerOf(user), { type: 'presence', user, online: false, profiles: publicProfiles() })
    }
  })
})

const formatScheduledTime = (ts, timezone) => {
  try {
    return new Date(ts).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      ...(timezone ? { timeZone: timezone } : {}),
    })
  } catch {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  }
}

const dispatchScheduledItem = item => {
  const sentAt = Date.now()
  const ttlMs = profiles._settings?.disappearingMs || 0
  const expiresAt = item.expiresAt || (ttlMs > 0 ? sentAt + ttlMs : undefined)
  const record = {
    kind: 'text',
    id: item.id,
    from: item.from,
    to: item.to,
    payload: item.payload,
    encScheme: item.encScheme || 'ecdh',
    time: item.displayTime || formatScheduledTime(item.sendAt || sentAt, profiles[item.from]?.timezone),
    sentAt,
    scheduledAt: item.sendAt,
    ...(item.replyTo ? { replyTo: item.replyTo } : {}),
    ...(expiresAt ? { expiresAt } : {}),
  }
  const destOnline = isUserOnline(item.to)
  const deliveredAt = destOnline ? sentAt : undefined
  if (deliveredAt) record.deliveredAt = deliveredAt
  if (drive.isEnabled()) {
    drive.appendMessage(record).catch(err => console.error('Drive scheduled dispatch save failed:', err.message))
  }
  if (destOnline) {
    sendToUser(item.to, { type: 'message', ...record })
  } else {
    sendPushToUser(item.to, {
      title: profiles[item.from]?.displayName || item.from,
      body: 'New scheduled encrypted message',
      tag: 'pengiverse-msg',
    }).catch(() => undefined)
  }
  sendToUser(item.from, {
    type: 'scheduled_sent',
    ...record,
    deliveryStatus: destOnline ? 'delivered' : 'sent',
  })
}

const schedulerTimer = setInterval(() => {
  if (!scheduledMessages.length) return
  const now = Date.now()
  const due = scheduledMessages.filter(item => item.sendAt <= now)
  if (!due.length) return
  const dueIds = new Set(due.map(item => item.id))
  scheduledMessages = scheduledMessages.filter(item => !dueIds.has(item.id))
  persistScheduled()
  for (const item of due) dispatchScheduledItem(item)
}, 1000)

const heartbeat = setInterval(() => {
  pruneDeadCalls()
  pruneExpiredOtps()
  for (const client of wss.clients) {
    if (client.isAlive === false) {
      client.terminate()
      continue
    }
    client.isAlive = false
    client.ping()
  }
}, 30000)

wss.on('close', () => {
  clearInterval(heartbeat)
  clearInterval(schedulerTimer)
})

server.headersTimeout = 15_000
server.requestTimeout = 300_000
server.keepAliveTimeout = 65_000

server.listen(port, '0.0.0.0', () => {
  console.log(`PengiVerse signaling server listening on http/ws://0.0.0.0:${port} (drive=${drive.isEnabled() ? 'enabled' : 'disabled'}, emailLock=Shyam:${isEmailLockedByEnv('Shyam') ? 'on' : 'off'},Penguin:${isEmailLockedByEnv('Penguin') ? 'on' : 'off'})`)
})

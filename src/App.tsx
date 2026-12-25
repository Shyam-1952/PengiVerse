import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, BarChart3, Bell, BellOff, Brush, CalendarHeart, Camera, Check, CheckCheck, Clock, Copy, CornerUpLeft, Download, FileIcon, FileUp, FlipHorizontal2, FolderArchive, FolderUp, Gamepad2, History, Images, Lock, LockKeyhole, LogOut, Maximize2, MessageSquare, Mic, MicOff, Moon, MoreVertical, Paperclip, Pencil, Phone, PhoneCall, PhoneOff, PictureInPicture2, Pin, Plus, Scan, ScreenShare, Search, Settings2, SmilePlus, Sparkles, Star, Sun, SwitchCamera, Trash2, Tv, Upload, UserCog, Video, VideoOff, Volume2, VolumeX, Wifi, X } from 'lucide-react'
import { CallLogModal, type CallLogEntry } from './CallLogModal'
import { CameraCaptureModal } from './CameraCaptureModal'
import {
  adaptVideoSender,
  captureBestAudioStream,
  captureBestVideoStream,
  createVoiceEnhancer,
  enhanceSdpQuality,
  loadCallQualityPrefs,
  optimizeAudioSender,
  optimizeVideoSender,
  saveCallQualityPrefs,
  VIDEO_PROFILES,
  type AudioModePreset,
  type CallQualityPrefs,
  type VideoQualityPreset,
  type VoiceEnhancerHandle,
} from './callMedia'
import {
  ACCENT_PRESETS,
  CURATED_STICKERS,
  DISAPPEARING_OPTIONS,
  QUICK_REACTIONS,
  RINGTONE_OPTIONS,
  WALLPAPER_PRESETS,
  applyDisplayPrefs,
  applyThemePreferences,
  blobToDataUrl,
  compressImageToBlob,
  dataUrlToBlob,
  deriveVaultPassphraseKey,
  detectDeviceLabel,
  formatDisappearingLabel,
  formatLastSeen,
  hasSeenChangelog,
  hashPin,
  isExpiredMessage,
  loadAudioPrefs,
  loadCustomWallpaper,
  loadDisplayPrefs,
  loadFavorites,
  loadLocalPreferences,
  loadLockSettings,
  loadMessageChimeEnabled,
  loadRingtoneStyle,
  loadStickers,
  loadVaultPassphrase,
  markChangelogSeen,
  notifyUser,
  playMessageChime,
  requestNotificationPermission,
  resolveEffectiveTheme,
  saveAudioPrefs,
  saveCustomWallpaper,
  saveDisplayPrefs,
  saveFavorites,
  saveLocalPreferences,
  saveLockSettings,
  saveMessageChimeEnabled,
  saveRingtoneStyle,
  saveStickers,
  saveVaultPassphrase,
  startRingtone,
  subscribeWebPush,
  type AccentId,
  type AudioPrefs,
  type DisplayPrefs,
  type LockSettings,
  type PinnedMessageRef,
  type ReactionMap,
  type ReplyRef,
  type RingtoneStyle,
  type StickerItem,
  type UserMood,
  type UserPreferences,
  type WallpaperId,
} from './enhancements'
import { CallStatsOverlay, ChangelogModal, PollBubbleCard, PollCreateModal, encodePollMessage, parsePollMessage, type CallLiveStats } from './ExtrasModals'
import { ScheduledMessagesModal, type ScheduledItemView } from './ScheduledMessagesModal'
import { CallChatDrawer, LockOverlay, MediaGalleryDrawer, type DriveQuota } from './Overlays'
import { DEFAULT_GAME_SCORES, SpaceDrawer, type AllGameScores, type MemorySummary, type PlaylistItem, type SharedSpace, type StarredSummary } from './SpaceDrawer'
import {
  DoodlePadModal,
  LinkPreviewCard,
  MiniGamesModal,
  WOULD_YOU_RATHER_PROMPTS,
  WatchTogetherModal,
  createShuffledMemoryDeck,
  dateLabelFor,
  extractFirstUrl,
  getConnect4Winner,
  getRpsWinner,
  getWinner,
  type Connect4State,
  type GameState,
  type LiveStrokeEvent,
  type MemoryGameState,
  type RpsChoice,
  type RpsState,
  type WatchDriveVideo,
  type WatchReaction,
  type WatchSyncState,
} from './FunSuite'
import { FormattedText, LightboxModal, MoodPickerModal, MultiSendModal, type LightboxItem } from './RichFeatures'
import {
  FILE_CHUNK_SIZE,
  MEDIA_DB_MAX_BYTES,
  buildZipFromFiles,
  collectDroppedEntries,
  decryptBlobEnvelope,
  decryptBytes,
  encryptBlobEnvelope,
  encryptBytes,
  formatBytes,
  formatDriveFileName,
  importVaultKey,
  inferPreviewKind,
  signalingHttpBase,
  uploadEncryptedMediaWithProgress,
  type FileMeta,
} from './media'

const DRIVE_AUTO_PREVIEW_MAX_BYTES = 10 * 1024 * 1024

type Role = 'Administrator' | 'Standard User'
type AccountId = 'Shyam' | 'Penguin'
type User = { username: AccountId; role: Role }
type ProfileMap = Record<AccountId, string>

const DEFAULT_PROFILES: ProfileMap = {
  Shyam: 'Shyam',
  Penguin: 'Penguin',
}

function extractProfileNames(raw: unknown): ProfileMap | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, { displayName?: unknown }>
  const shyamName = typeof record.Shyam?.displayName === 'string' && record.Shyam.displayName.trim()
    ? record.Shyam.displayName.trim()
    : 'Shyam'
  const penguinName = typeof record.Penguin?.displayName === 'string' && record.Penguin.displayName.trim()
    ? record.Penguin.displayName.trim()
    : 'Penguin'
  return { Shyam: shyamName, Penguin: penguinName }
}
type Message = {
  id: string
  sender: 'Shyam' | 'Penguin'
  senderId?: 'Shyam' | 'Penguin'
  text: string
  time: string
  sentAt?: number
  encrypted: boolean
  cipher?: string
  iv?: string
  localCipher?: string
  localIv?: string
  status?: 'pending' | 'sending' | 'sent' | 'delivered' | 'read' | 'failed'
  deliveredAt?: number
  readAt?: number
  fileMeta?: FileMeta
  transferProgress?: number
  transferDirection?: 'sending' | 'receiving'
  driveStored?: boolean
  replyTo?: ReplyRef
  reactions?: ReactionMap
  editedAt?: number
  deleted?: boolean
  starred?: boolean
  expiresAt?: number
}

const ACCOUNTS: Record<'Shyam' | 'Penguin', { role: Role }> = {
  Shyam: { role: 'Administrator' },
  Penguin: { role: 'Standard User' },
}

const DB_NAME = 'liquidcomm-local'
const SESSION_STORAGE_KEY = 'pengiverse-session'

type SavedSession = { username: 'Shyam' | 'Penguin'; role: Role; token: string }

function loadSavedSession(): SavedSession | null {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<SavedSession>
    if ((parsed.username === 'Shyam' || parsed.username === 'Penguin') && typeof parsed.token === 'string' && parsed.token) {
      return { username: parsed.username, role: ACCOUNTS[parsed.username].role, token: parsed.token }
    }
    return null
  } catch {
    return null
  }
}

function saveSession(session: SavedSession) {
  try {
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session))
  } catch { /* storage unavailable */ }
}

function clearSession() {
  try {
    localStorage.removeItem(SESSION_STORAGE_KEY)
  } catch { /* storage unavailable */ }
}

function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 2)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains('messages')) {
        request.result.createObjectStore('messages', { keyPath: 'id' })
      }
      if (!request.result.objectStoreNames.contains('media')) {
        request.result.createObjectStore('media', { keyPath: 'id' })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function saveMediaBlob(id: string, blob: Blob) {
  if (blob.size > MEDIA_DB_MAX_BYTES) return
  try {
    const db = await openDatabase()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('media', 'readwrite')
      tx.objectStore('media').put({ id, blob })
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  } catch { /* quota or storage unavailable */ }
}

async function loadAllMediaBlobs(): Promise<Record<string, Blob>> {
  try {
    const db = await openDatabase()
    return await new Promise<Record<string, Blob>>((resolve, reject) => {
      const tx = db.transaction('media', 'readonly')
      const req = tx.objectStore('media').getAll()
      req.onsuccess = () => {
        const out: Record<string, Blob> = {}
        for (const item of req.result as { id: string; blob: Blob }[]) {
          if (item?.id && item?.blob) out[item.id] = item.blob
        }
        resolve(out)
      }
      req.onerror = () => reject(req.error)
    })
  } catch {
    return {}
  }
}

async function saveMessage(message: Message) {
  const db = await openDatabase()
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('messages', 'readwrite')
    tx.objectStore('messages').put(message)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

async function loadMessages() {
  const db = await openDatabase()
  return new Promise<Message[]>((resolve, reject) => {
    const tx = db.transaction('messages', 'readonly')
    const request = tx.objectStore('messages').getAll()
    request.onsuccess = () => {
      const now = Date.now()
      const list = (request.result as Message[])
        .filter(item => !isExpiredMessage(item.expiresAt, now))
        .map((item, index) => ({ ...item, sentAt: item.sentAt ?? index }))
      list.sort((a, b) => (a.sentAt ?? 0) - (b.sentAt ?? 0))
      resolve(list)
    }
    request.onerror = () => reject(request.error)
  })
}

async function deriveKey(passphrase: string) {
  if (!isSecureCommunicationContext()) throw new Error(secureContextError())
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: new TextEncoder().encode('liquidcomm-local-v1'), iterations: 150000, hash: 'SHA-256' }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

const KEYSTORE_DB_NAME = 'pengiverse-keystore-v1'
const KEYSTORE_STORE_NAME = 'keys'

function openKeystoreDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(KEYSTORE_DB_NAME, 1)
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(KEYSTORE_STORE_NAME)) {
        req.result.createObjectStore(KEYSTORE_STORE_NAME)
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function getOrCreateLocalDeviceKey(username: string): Promise<CryptoKey | null> {
  if (!isSecureCommunicationContext() || typeof indexedDB === 'undefined') return null
  const keyId = `local-device-v1:${username}`
  const db = await openKeystoreDb()
  try {
    const existing = await new Promise<CryptoKey | undefined>((resolve, reject) => {
      const tx = db.transaction(KEYSTORE_STORE_NAME, 'readonly')
      const req = tx.objectStore(KEYSTORE_STORE_NAME).get(keyId)
      req.onsuccess = () => resolve(req.result as CryptoKey | undefined)
      req.onerror = () => reject(req.error)
    })
    if (existing instanceof CryptoKey) return existing
    const generated = await crypto.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      false, // non-extractable: raw key bytes cannot be exported by JS
      ['encrypt', 'decrypt'],
    )
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(KEYSTORE_STORE_NAME, 'readwrite')
      const req = tx.objectStore(KEYSTORE_STORE_NAME).put(generated, keyId)
      req.onsuccess = () => resolve()
      req.onerror = () => reject(req.error)
    })
    return generated
  } finally {
    db.close()
  }
}

async function computeSafetyCode(myJwk: JsonWebKey, partnerJwk: JsonWebKey): Promise<string> {
  const pair = [keyFingerprint(myJwk), keyFingerprint(partnerJwk)].sort().join('|')
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pair))
  const hex = Array.from(new Uint8Array(digest)).slice(0, 6).map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase()
  return `${hex.slice(0, 4)} · ${hex.slice(4, 8)} · ${hex.slice(8, 12)}`
}

async function encryptText(text: string, key: CryptoKey) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text))
  return { cipher: Array.from(new Uint8Array(encrypted)).map(v => v.toString(16).padStart(2, '0')).join(''), iv: Array.from(iv).map(v => v.toString(16).padStart(2, '0')).join('') }
}

async function decryptText(cipher: string, iv: string, key: CryptoKey) {
  const bytes = (hex: string) => new Uint8Array(hex.match(/.{1,2}/g)?.map(v => parseInt(v, 16)) ?? [])
  const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(iv) }, key, bytes(cipher))
  return new TextDecoder().decode(decrypted)
}

async function createSessionKeyPair() {
  if (!isSecureCommunicationContext()) throw new Error(secureContextError())
  return crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveKey'])
}

async function exportPublicKey(keyPair: CryptoKeyPair) {
  return crypto.subtle.exportKey('jwk', keyPair.publicKey)
}

async function deriveSessionKey(privateKey: CryptoKey, publicJwk: JsonWebKey) {
  const publicKey = await crypto.subtle.importKey('jwk', publicJwk, { name: 'ECDH', namedCurve: 'P-256' }, true, [])
  return crypto.subtle.deriveKey({ name: 'ECDH', public: publicKey }, privateKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

function isSecureCommunicationContext() {
  return window.isSecureContext
}

function secureContextError() {
  return 'Secure context required. Open the app over HTTPS or from localhost.'
}

type ActiveSessionInfo = { id: string; deviceLabel: string; connectedAt: number }

function normalizeIceUrl(raw: string): string | null {
  const trimmed = String(raw || '').trim()
  if (!trimmed) return null
  if (/^(stuns?|turns?):/i.test(trimmed)) return trimmed
  const bare = trimmed.replace(/^https?:\/\//i, '').replace(/\/+$/, '')
  if (/^[a-z0-9.-]+(?::\d+)?$/i.test(bare)) {
    return `turn:${bare.includes(':') ? bare : `${bare}:3478`}`
  }
  return null
}

function getIceServers(extraServers?: RTCIceServer[]): RTCIceServer[] {
  const servers: RTCIceServer[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun3.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ]
  const pushSafe = (entry: RTCIceServer) => {
    const rawList = Array.isArray(entry.urls) ? entry.urls : [entry.urls]
    const cleanList: string[] = []
    for (const u of rawList) {
      const norm = normalizeIceUrl(u)
      if (!norm) continue
      cleanList.push(norm)
      if (/^turn:/i.test(norm) && !/[?&]transport=/i.test(norm)) {
        cleanList.push(`${norm}?transport=tcp`)
      }
    }
    const unique = Array.from(new Set(cleanList))
    if (!unique.length) return
    servers.push({
      urls: unique.length === 1 ? unique[0] : unique,
      ...(entry.username ? { username: entry.username } : {}),
      ...(entry.credential ? { credential: entry.credential } : {}),
    })
  }
  const turnUrl = (import.meta as any).env?.VITE_TURN_URL
  const turnUsername = (import.meta as any).env?.VITE_TURN_USERNAME
  const turnCredential = (import.meta as any).env?.VITE_TURN_CREDENTIAL
  if (turnUrl) {
    pushSafe({
      urls: turnUrl,
      ...(turnUsername ? { username: turnUsername } : {}),
      ...(turnCredential ? { credential: turnCredential } : {}),
    })
  }
  if (Array.isArray(extraServers) && extraServers.length > 0) {
    for (const entry of extraServers) pushSafe(entry)
  }
  return servers
}

async function applySafeLocalDescription(
  peer: RTCPeerConnection,
  desc: RTCSessionDescriptionInit,
  tunedSdp: string,
): Promise<string> {
  if (tunedSdp && tunedSdp !== desc.sdp) {
    try {
      await peer.setLocalDescription({ type: desc.type, sdp: tunedSdp })
      return peer.localDescription?.sdp || tunedSdp
    } catch (err) {
      console.warn('Tuned SDP rejected, falling back to native SDP:', err)
    }
  }
  await peer.setLocalDescription(desc)
  return peer.localDescription?.sdp || desc.sdp || ''
}

function formatConsistentTime(sentAt?: number, fallback?: string): string {
  if (typeof sentAt === 'number' && Number.isFinite(sentAt) && sentAt > 0) {
    try {
      return new Date(sentAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true })
    } catch { /* fall through */ }
  }
  return fallback || ''
}

function normalizeDisplaySender(raw: string): string {
  return raw === 'Admin' ? 'Shyam' : raw
}

function partnerOfUser(username: 'Shyam' | 'Penguin'): 'Shyam' | 'Penguin' {
  return username === 'Shyam' ? 'Penguin' : 'Shyam'
}

function keyFingerprint(jwk: JsonWebKey | undefined): string {
  if (!jwk?.x || !jwk?.y) return ''
  return `${jwk.x}.${jwk.y}`
}

function normalizeUsername(raw: string): 'Shyam' | 'Penguin' | null {
  const lower = raw.trim().toLowerCase()
  if (lower === 'shyam') return 'Shyam'
  if (lower === 'penguin') return 'Penguin'
  return null
}

function App() {
  const initialSession = useRef<SavedSession | null>(loadSavedSession())
  const [user, setUser] = useState<User | null>(
    initialSession.current ? { username: initialSession.current.username, role: initialSession.current.role } : null,
  )
  const [pendingLogin, setPendingLogin] = useState<{ username: string } | null>(null)
  const [profiles, setProfiles] = useState<ProfileMap>(DEFAULT_PROFILES)
  const [profilePersistence, setProfilePersistence] = useState<'drive' | 'session'>('session')
  const [showProfileSettings, setShowProfileSettings] = useState(false)
  const [profileDisplayName, setProfileDisplayName] = useState('')
  const [currentPasswordInput, setCurrentPasswordInput] = useState('')
  const [newPasswordInput, setNewPasswordInput] = useState('')
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('')
  const [profileBusy, setProfileBusy] = useState(false)
  const [profileError, setProfileError] = useState('')
  const [profileSuccess, setProfileSuccess] = useState('')
  const [signingIn, setSigningIn] = useState(false)
  const [loginMode, setLoginMode] = useState<'password' | 'otp'>('password')
  const [emailOtpEnabled, setEmailOtpEnabled] = useState<boolean | null>(null)
  const [otpEmail, setOtpEmail] = useState('')
  const [otpCode, setOtpCode] = useState('')
  const [otpStep, setOtpStep] = useState<'email' | 'code'>('email')
  const [otpNotice, setOtpNotice] = useState('')
  const [otpBusy, setOtpBusy] = useState(false)
  const [otpCooldown, setOtpCooldown] = useState(0)
  const [profileEmail, setProfileEmail] = useState('')
  const [profileEmailSource, setProfileEmailSource] = useState<'profile' | 'env' | 'none'>('none')
  const [profileEmailLocked, setProfileEmailLocked] = useState(false)
  const [profileEmailPassword, setProfileEmailPassword] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [authError, setAuthError] = useState('')
  const [theme, setTheme] = useState<'dark' | 'light'>('dark')
  const [messages, setMessages] = useState<Message[]>([])
  const [draft, setDraft] = useState('')
  const [showEmoji, setShowEmoji] = useState(false)
  const [tabVisible, setTabVisible] = useState(() => document.visibilityState === 'visible')
  const [showScheduled, setShowScheduled] = useState(false)
  const [scheduledItems, setScheduledItems] = useState<ScheduledItemView[]>([])
  const [scheduledBusy, setScheduledBusy] = useState(false)
  const [scheduledError, setScheduledError] = useState('')
  const scheduledTextCacheRef = useRef<Map<string, string>>(new Map())
  const [showMediaMenu, setShowMediaMenu] = useState(false)
  const [showMobileMenu, setShowMobileMenu] = useState(false)
  const [isDraggingFiles, setIsDraggingFiles] = useState(false)
  const [driveEnabled, setDriveEnabled] = useState(false)
  const [partnerTyping, setPartnerTyping] = useState(false)
  const typingTimeoutRef = useRef<number | null>(null)
  const lastTypingSentRef = useRef(0)
  const [replyTarget, setReplyTarget] = useState<ReplyRef | null>(null)
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null)
  const [reactionPickerId, setReactionPickerId] = useState<string | null>(null)
  const [activeMessageId, setActiveMessageId] = useState<string | null>(null)
  const [safetyCode, setSafetyCode] = useState('')
  const [showSafetyCode, setShowSafetyCode] = useState(false)
  const [hideUnreadable, setHideUnreadable] = useState(false)
  const [showSearch, setShowSearch] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [showGallery, setShowGallery] = useState(false)
  const [driveQuota, setDriveQuota] = useState<DriveQuota | null>(null)
  const [showSpace, setShowSpace] = useState(false)
  const [space, setSpace] = useState<SharedSpace>({ notes: '', dates: [], scores: DEFAULT_GAME_SCORES })
  const [spaceSaving, setSpaceSaving] = useState(false)
  const [moods, setMoods] = useState<Record<AccountId, UserMood>>({
    Shyam: { emoji: '🟢', label: 'Available' },
    Penguin: { emoji: '🟢', label: 'Available' },
  })
  const [showMoodPicker, setShowMoodPicker] = useState(false)
  const [partnerMeta, setPartnerMeta] = useState<{ online: boolean; lastSeenAt: number; timezone: string }>({ online: false, lastSeenAt: 0, timezone: '' })
  const [displayPrefs, setDisplayPrefs] = useState<DisplayPrefs>(loadDisplayPrefs)
  const [showPollModal, setShowPollModal] = useState(false)
  const [showChangelog, setShowChangelog] = useState(false)
  const [unseenChangelog, setUnseenChangelog] = useState(() => !hasSeenChangelog())
  const [watchReactions, setWatchReactions] = useState<WatchReaction[]>([])
  const [incomingStroke, setIncomingStroke] = useState<LiveStrokeEvent | null>(null)
  const [stickerPack, setStickerPack] = useState<'mine' | 'penguins' | 'hearts' | 'cozy'>('penguins')
  const [stickerSearch, setStickerSearch] = useState('')
  const [showCallStats, setShowCallStats] = useState(false)
  const [callStats, setCallStats] = useState<CallLiveStats>({ rttMs: null, bitrateKbps: null, audioBitrateKbps: null, packetLossPct: null, resolution: '', recvResolution: '', fps: null, codec: '', route: '' })
  const [poorNetworkVideoPrompt, setPoorNetworkVideoPrompt] = useState(false)
  const iceRestartTimerRef = useRef<number | null>(null)
  const iceRestartAttemptsRef = useRef(0)
  const lastIceRestartAtRef = useRef(0)
  const turnEnabledRef = useRef(false)
  const lastBytesRef = useRef<{ bytes: number; ts: number }>({ bytes: 0, ts: 0 })
  const lastAudioBytesRef = useRef<{ bytes: number; ts: number }>({ bytes: 0, ts: 0 })
  const [callQualityPrefs, setCallQualityPrefs] = useState<CallQualityPrefs>(loadCallQualityPrefs)
  const callQualityPrefsRef = useRef<CallQualityPrefs>(callQualityPrefs)
  callQualityPrefsRef.current = callQualityPrefs
  const rawAudioStreamRef = useRef<MediaStream | null>(null)
  const voiceEnhancerRef = useRef<VoiceEnhancerHandle | null>(null)
  const [liveMicLevel, setLiveMicLevel] = useState(0)
  const [remoteMuted, setRemoteMuted] = useState(false)
  const remoteMutedRef = useRef(false)
  remoteMutedRef.current = remoteMuted
  const [partnerMicMuted, setPartnerMicMuted] = useState(false)
  const composerRef = useRef<HTMLTextAreaElement>(null)
  const swipeStartRef = useRef<{ id: string; x: number; y: number } | null>(null)
  const [firstUnreadId, setFirstUnreadId] = useState<string | null>(null)
  const [stickers, setStickers] = useState<StickerItem[]>(loadStickers)
  const [customWallpaper, setCustomWallpaper] = useState<string>(loadCustomWallpaper)
  const [audioPrefs, setAudioPrefs] = useState<AudioPrefs>(loadAudioPrefs)
  const [pendingFiles, setPendingFiles] = useState<File[]>([])
  const [compressImages, setCompressImages] = useState(true)
  const [multiCaption, setMultiCaption] = useState('')
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)
  const [wsReconnecting, setWsReconnecting] = useState(false)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [c4State, setC4State] = useState<Connect4State>({ board: Array(42).fill(''), turn: 'Shyam' })
  const [rpsState, setRpsState] = useState<RpsState>({ choices: { Shyam: '', Penguin: '' }, roundWinner: null })
  const [memoryState, setMemoryState] = useState<MemoryGameState>(() => ({ deck: createShuffledMemoryDeck(), flipped: [], matched: [], turn: 'Shyam', pairs: { Shyam: 0, Penguin: 0 } }))
  const pendingOutboxRef = useRef<{ id: string; text: string; sentAt: number; replyTo?: ReplyRef; expiresAt?: number; time: string }[]>([])
  const [pinnedMessage, setPinnedMessage] = useState<PinnedMessageRef | null>(null)
  const [renderWakeState, setRenderWakeState] = useState<'idle' | 'waking' | 'ready'>('idle')
  const [visibleLimit, setVisibleLimit] = useState(50)
  const [remoteSpeaking, setRemoteSpeaking] = useState(false)
  const [localSpeaking, setLocalSpeaking] = useState(false)
  const [networkNotice, setNetworkNotice] = useState('')
  const [pushStatus, setPushStatus] = useState<'idle' | 'subscribed' | 'unavailable' | 'denied'>('idle')
  const [vaultPassphraseDraft, setVaultPassphraseDraft] = useState('')
  const [vaultPassphraseActive, setVaultPassphraseActive] = useState(() => Boolean(loadVaultPassphrase()))
  const vaultPassphraseKeyRef = useRef<CryptoKey | null>(null)
  const [ringtoneStyle, setRingtoneStyle] = useState<RingtoneStyle>(loadRingtoneStyle)
  const [favorites, setFavorites] = useState<string[]>(loadFavorites)
  const [favInput, setFavInput] = useState('')
  const [emojiTab, setEmojiTab] = useState<'emoji' | 'fav' | 'sticker'>('emoji')
  const [showWatch, setShowWatch] = useState(false)
  const [showCameraModal, setShowCameraModal] = useState(false)
  const [showCallLogs, setShowCallLogs] = useState(false)
  const [callLogs, setCallLogs] = useState<CallLogEntry[]>([])
  const [callLogsLoading, setCallLogsLoading] = useState(false)
  const [callLogsError, setCallLogsError] = useState('')
  const [lastSeenCallLogTs, setLastSeenCallLogTs] = useState<number>(() => {
    try { return Number(localStorage.getItem('pengiverse-calllog-seen-ts') || 0) } catch { return 0 }
  })
  const [showLogoutModal, setShowLogoutModal] = useState(false)
  const [watchState, setWatchState] = useState<WatchSyncState>({ url: '', playing: false, time: 0, seq: 0 })
  const [watchDriveVideos, setWatchDriveVideos] = useState<WatchDriveVideo[]>([])
  const [watchDriveLoading, setWatchDriveLoading] = useState(false)
  const [watchDriveUploadPct, setWatchDriveUploadPct] = useState<number | null>(null)
  const [watchDriveError, setWatchDriveError] = useState('')
  const [activeSessions, setActiveSessions] = useState<ActiveSessionInfo[]>([])
  const [currentSocketId, setCurrentSocketId] = useState('')
  const [msgChimeEnabled, setMsgChimeEnabled] = useState<boolean>(loadMessageChimeEnabled)
  const msgChimeEnabledRef = useRef(msgChimeEnabled)
  msgChimeEnabledRef.current = msgChimeEnabled
  const [tabUnreadCount, setTabUnreadCount] = useState(0)
  const tabVisibleRef = useRef(tabVisible)
  tabVisibleRef.current = tabVisible
  const serverIceServersRef = useRef<RTCIceServer[]>([])
  const streamTokenCacheRef = useRef<Map<string, { token: string; fetchedAt: number }>>(new Map())
  const fetchingStreamTokenRef = useRef<Set<string>>(new Set())
  const [streamTokenVersion, setStreamTokenVersion] = useState(0)
  const [showDoodle, setShowDoodle] = useState(false)
  const [showGames, setShowGames] = useState(false)
  const [gameState, setGameState] = useState<GameState>({ board: Array(9).fill(''), turn: 'Shyam', scores: { Shyam: 0, Penguin: 0 } })
  const [promptIdx, setPromptIdx] = useState(0)
  const [scrollUnread, setScrollUnread] = useState(0)
  const shouldFollowRef = useRef(true)
  const [ringtoneMuted, setRingtoneMuted] = useState(false)
  const ringtoneStopRef = useRef<(() => void) | null>(null)
  const [callChatOpen, setCallChatOpen] = useState(false)
  const [showCallMore, setShowCallMore] = useState(false)
  const [showRecordMenu, setShowRecordMenu] = useState(false)
  const [recordingMode, setRecordingMode] = useState<'remote' | 'local' | 'both'>('both')
  const [partnerRecording, setPartnerRecording] = useState(false)
  const [callUnreadCount, setCallUnreadCount] = useState(0)
  const callChatOpenRef = useRef(false)
  const callActiveRef = useRef(false)
  const [pipPos, setPipPos] = useState<{ x: number; y: number } | null>(null)
  const pipDragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null)
  const callStageRef = useRef<HTMLElement>(null)
  const localPreviewRef = useRef<HTMLDivElement>(null)
  const [preferences, setPreferences] = useState<UserPreferences>(loadLocalPreferences)
  const [disappearingMs, setDisappearingMs] = useState(0)
  const disappearingMsRef = useRef(0)
  const [lockSettings, setLockSettings] = useState<LockSettings>(loadLockSettings)
  const [isLocked, setIsLocked] = useState(false)
  const [lockError, setLockError] = useState('')
  const [pinDraft, setPinDraft] = useState('')
  const [notifState, setNotifState] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission,
  )
  const [mediaUrls, setMediaUrls] = useState<Record<string, string>>({})
  const mediaUrlsRef = useRef<Record<string, string>>({})
  const fileInputRef = useRef<HTMLInputElement>(null)
  const folderInputRef = useRef<HTMLInputElement>(null)
  const cancelledTransfersRef = useRef<Set<string>>(new Set())
  const uploadAbortsRef = useRef<Map<string, () => void>>(new Map())
  const storageKeyRef = useRef<CryptoKey | null>(null)
  const driveEnabledRef = useRef(false)
  const apiBaseRef = useRef('')
  const downloadingMediaRef = useRef<Set<string>>(new Set())
  const incomingFilesRef = useRef<Map<string, {
    meta: FileMeta
    sender: 'Shyam' | 'Penguin'
    time: string
    sentAt: number
    chunks: (Uint8Array | null)[]
    receivedCount: number
  }>>(new Map())
  const dragDepthRef = useRef(0)
  const [callActive, setCallActive] = useState(false)
  const [incomingCall, setIncomingCall] = useState(false)
  const [callMode, setCallMode] = useState<'video' | 'audio'>('video')
  const [micEnabled, setMicEnabled] = useState(true)
  const micEnabledRef = useRef(micEnabled)
  micEnabledRef.current = micEnabled
  const [cameraEnabled, setCameraEnabled] = useState(true)
  const [recording, setRecording] = useState(false)
  const [recordings, setRecordings] = useState<{ name: string; url: string }[]>([])
  const [connectionStatus, setConnectionStatus] = useState('Local session')
  const [deliveryError, setDeliveryError] = useState('')
  const [recordingDuration, setRecordingDuration] = useState(0)
  const [callStatus, setCallStatus] = useState('Call ended')
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null)
  const [localStream, setLocalStream] = useState<MediaStream | null>(null)
  const [remoteVideoReady, setRemoteVideoReady] = useState(false)
  const [screenSharing, setScreenSharing] = useState(false)
  const [callSeconds, setCallSeconds] = useState(0)
  const [connectionQuality, setConnectionQuality] = useState<'Good' | 'Fair' | 'Poor' | 'Waiting'>('Waiting')
  const [showDeviceSettings, setShowDeviceSettings] = useState(false)
  const [cameraDevices, setCameraDevices] = useState<MediaDeviceInfo[]>([])
  const [microphoneDevices, setMicrophoneDevices] = useState<MediaDeviceInfo[]>([])
  const [speakerDevices, setSpeakerDevices] = useState<MediaDeviceInfo[]>([])
  const [selectedCamera, setSelectedCamera] = useState('')
  const [selectedMicrophone, setSelectedMicrophone] = useState('')
  const [selectedSpeaker, setSelectedSpeaker] = useState('')
  const localVideo = useRef<HTMLVideoElement>(null)
  const remoteVideo = useRef<HTMLVideoElement>(null)
  const peerRef = useRef<RTCPeerConnection | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const remoteStreamRef = useRef<MediaStream | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const recordingCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const recordingAnimationRef = useRef<number | null>(null)
  const recordingAudioContextRef = useRef<AudioContext | null>(null)
  const recordingSourcesRef = useRef<AudioNode[]>([])
  const keyRef = useRef<CryptoKey | null>(null)
  const localKeyRef = useRef<CryptoKey | null>(null)
  const partnerKeyFingerprintRef = useRef('')
  const partnerOnlineRef = useRef(false)
  const pendingMessagesRef = useRef<any[]>([])
  const retriedDecryptIdsRef = useRef<Set<string>>(new Set())
  const pendingOfferRef = useRef<{ callId?: string; offer: RTCSessionDescriptionInit; mode: 'video' | 'audio' } | null>(null)
  const activeCallIdRef = useRef<string | null>(null)
  const endCallRef = useRef<(notifyPeer?: boolean, nextStatus?: string) => void>(() => undefined)
  const encryptedStore = useRef<Map<string, { cipher: string; iv: string }>>(new Map())
  const endRef = useRef<HTMLDivElement>(null)
  const signalingRef = useRef<WebSocket | null>(null)
  const sessionKeyPairRef = useRef<CryptoKeyPair | null>(null)
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([])
  const messagesRef = useRef<HTMLDivElement>(null)
  const [shouldFollowMessages, setShouldFollowMessages] = useState(true)
  const passwordRef = useRef('')
  const sessionTokenRef = useRef(initialSession.current?.token ?? '')
  const userRef = useRef<User | null>(null)

  useEffect(() => {
    userRef.current = user
  }, [user])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  useEffect(() => {
    applyDisplayPrefs(displayPrefs)
    if (displayPrefs.themeMode !== 'system' || !window.matchMedia) return
    const mq = window.matchMedia('(prefers-color-scheme: light)')
    const onChange = () => setTheme(mq.matches ? 'light' : 'dark')
    mq.addEventListener?.('change', onChange)
    return () => mq.removeEventListener?.('change', onChange)
  }, [displayPrefs])

  // Track first unread divider once when opening chat with unread incoming messages
  useEffect(() => {
    if (!user || firstUnreadId) return
    const first = messages.find(m => m.sender !== user.username && !m.readAt && !m.deleted)
    if (first) setFirstUnreadId(first.id)
  }, [messages, user, firstUnreadId])

  useEffect(() => {
    const saved = loadVaultPassphrase()
    if (!saved) {
      vaultPassphraseKeyRef.current = null
      return
    }
    deriveVaultPassphraseKey(saved)
      .then(key => { vaultPassphraseKeyRef.current = key })
      .catch(() => { vaultPassphraseKeyRef.current = null })
  }, [])

  // Pre-warm Render free tier on page load so login feels instant
  useEffect(() => {
    const wsUrl = (import.meta as any).env?.VITE_SIGNALING_URL || `ws://${window.location.hostname}:8080`
    const healthUrl = `${signalingHttpBase(wsUrl)}/healthz`
    let done = false
    const wakeTimer = window.setTimeout(() => { if (!done) setRenderWakeState('waking') }, 1200)
    fetch(healthUrl, { method: 'GET' })
      .then(async res => {
        if (!res.ok) return
        setRenderWakeState('ready')
        const data = await res.json().catch(() => null)
        if (data && typeof data.emailOtpEnabled === 'boolean') {
          setEmailOtpEnabled(data.emailOtpEnabled)
        }
        if (data && typeof data.turnEnabled === 'boolean') {
          turnEnabledRef.current = data.turnEnabled
        }
      })
      .catch(() => undefined)
      .finally(() => { done = true; window.clearTimeout(wakeTimer) })
    return () => { done = true; window.clearTimeout(wakeTimer) }
  }, [])

  useEffect(() => {
    if (otpCooldown <= 0) return
    const timer = window.setInterval(() => {
      setOtpCooldown(prev => (prev > 1 ? prev - 1 : 0))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [otpCooldown])

  // Auto-fetch Drive quota whenever Media Gallery opens
  useEffect(() => {
    if (!showGallery || !driveEnabled || !sessionTokenRef.current || !apiBaseRef.current) return
    fetch(`${apiBaseRef.current}/api/drive/quota`, { headers: { Authorization: `Bearer ${sessionTokenRef.current}` } })
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (d?.quota) setDriveQuota(d.quota) })
      .catch(() => undefined)
  }, [showGallery, driveEnabled])

  // Auto-fetch Watch_Together videos whenever Watch Together opens
  useEffect(() => {
    document.title = tabUnreadCount > 0 ? `(${tabUnreadCount}) PengiVerse` : 'PengiVerse'
  }, [tabUnreadCount])

  useEffect(() => {
    if (tabVisible) setTabUnreadCount(0)
  }, [tabVisible])

  useEffect(() => {
    if (!showWatch || !driveEnabled || !sessionTokenRef.current || !apiBaseRef.current) return
    setWatchDriveLoading(true)
    setWatchDriveError('')
    fetch(`${apiBaseRef.current}/api/watch/videos`, { headers: { Authorization: `Bearer ${sessionTokenRef.current}` } })
      .then(async r => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d?.error || 'Could not load Watch_Together videos')
        if (Array.isArray(d?.videos)) {
          for (const v of d.videos) {
            if (v?.id && v?.streamToken) streamTokenCacheRef.current.set(v.id, { token: v.streamToken, fetchedAt: Date.now() })
          }
          setWatchDriveVideos(d.videos)
        }
      })
      .catch(err => setWatchDriveError(err instanceof Error ? err.message : 'Could not load Watch_Together videos'))
      .finally(() => setWatchDriveLoading(false))
  }, [showWatch, driveEnabled])

  // Speaking glow ring on audio/video calls via Web Audio AnalyserNode
  useEffect(() => {
    if (!callActive) { setRemoteSpeaking(false); setLocalSpeaking(false); return }
    let raf: number | null = null
    let ctx: AudioContext | null = null
    const analysers: { analyser: AnalyserNode; data: Uint8Array<ArrayBuffer>; setter: (v: boolean) => void }[] = []
    try {
      ctx = new (window.AudioContext || (window as any).webkitAudioContext)()
      const attach = (stream: MediaStream | null, setter: (v: boolean) => void) => {
        if (!stream || !ctx) return
        const audioTracks = stream.getAudioTracks().filter(t => t.readyState === 'live')
        if (!audioTracks.length) return
        const src = ctx.createMediaStreamSource(new MediaStream(audioTracks))
        const analyser = ctx.createAnalyser()
        analyser.fftSize = 256
        src.connect(analyser)
        analysers.push({ analyser, data: new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount)), setter })
      }
      attach(remoteStream, setRemoteSpeaking)
      attach(localStream, setLocalSpeaking)
      if (!analysers.length) return
      const tick = () => {
        for (const item of analysers) {
          item.analyser.getByteFrequencyData(item.data)
          let sum = 0
          for (let i = 0; i < item.data.length; i += 1) sum += item.data[i]
          item.setter(sum / item.data.length > 18)
        }
        raf = requestAnimationFrame(tick)
      }
      raf = requestAnimationFrame(tick)
    } catch { /* audio analysis unavailable */ }
    return () => {
      if (raf !== null) cancelAnimationFrame(raf)
      if (ctx) ctx.close().catch(() => undefined)
      setRemoteSpeaking(false)
      setLocalSpeaking(false)
    }
  }, [callActive, remoteStream, localStream])

  // Auto Picture-in-Picture when switching tabs during video call
  useEffect(() => {
    if (!callActive || callMode !== 'video') return
    const onVis = () => {
      const videoEl = remoteVideo.current as (HTMLVideoElement & { requestPictureInPicture?: () => Promise<unknown> }) | null
      if (!videoEl || !videoEl.requestPictureInPicture || !('pictureInPictureEnabled' in document)) return
      if (document.visibilityState === 'hidden' && !document.pictureInPictureElement && videoEl.readyState >= 2) {
        videoEl.requestPictureInPicture().catch(() => undefined)
      } else if (document.visibilityState === 'visible' && document.pictureInPictureElement) {
        document.exitPictureInPicture().catch(() => undefined)
      }
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [callActive, callMode])

  // Network switch banner during active calls
  useEffect(() => {
    if (!callActive) { setNetworkNotice(''); return }
    const showTemp = (msg: string) => {
      setNetworkNotice(msg)
      window.setTimeout(() => setNetworkNotice(curr => curr === msg ? '' : curr), 3800)
    }
    const onOffline = () => setNetworkNotice('Network offline — waiting to reconnect…')
    const onOnline = () => {
      showTemp('Network restored — stabilizing call…')
      if (peerRef.current && typeof peerRef.current.restartIce === 'function') peerRef.current.restartIce()
    }
    const conn = (navigator as any).connection
    const onConnChange = () => {
      showTemp(`Network switched (${conn?.effectiveType || 'updated'}) — stabilizing call…`)
      if (peerRef.current && typeof peerRef.current.restartIce === 'function') peerRef.current.restartIce()
    }
    window.addEventListener('offline', onOffline)
    window.addEventListener('online', onOnline)
    conn?.addEventListener?.('change', onConnChange)
    return () => {
      window.removeEventListener('offline', onOffline)
      window.removeEventListener('online', onOnline)
      conn?.removeEventListener?.('change', onConnChange)
    }
  }, [callActive])

  useEffect(() => {
    applyThemePreferences(preferences)
    saveLocalPreferences(preferences)
  }, [preferences])

  useEffect(() => {
    disappearingMsRef.current = disappearingMs
  }, [disappearingMs])

  useEffect(() => {
    callChatOpenRef.current = callChatOpen
    if (callChatOpen) setCallUnreadCount(0)
  }, [callChatOpen])

  useEffect(() => {
    callActiveRef.current = callActive
    if (!callActive) {
      setCallChatOpen(false)
      setCallUnreadCount(0)
      setPipPos(null)
    }
  }, [callActive])

  useEffect(() => {
    if (incomingCall && !ringtoneMuted) {
      ringtoneStopRef.current?.()
      ringtoneStopRef.current = startRingtone(ringtoneStyle, true)
      notifyUser('PengiVerse', `Incoming ${callMode} call`, 'pengiverse-call')
    } else {
      ringtoneStopRef.current?.()
      ringtoneStopRef.current = null
    }
    return () => {
      ringtoneStopRef.current?.()
      ringtoneStopRef.current = null
    }
  }, [incomingCall, ringtoneMuted, callMode, ringtoneStyle])

  // Global keyboard shortcuts: Ctrl/Cmd+K for search, Escape closes any open modal/drawer
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        if (!user) return
        e.preventDefault()
        setShowSearch(v => !v)
        return
      }
      if (e.key === 'Escape') {
        setShowEmoji(false)
        setShowMediaMenu(false)
        setShowMobileMenu(false)
        setReactionPickerId(null)
        setActiveMessageId(null)
        setShowSafetyCode(false)
        setShowSearch(false)
        setShowDeviceSettings(false)
        setShowProfileSettings(false)
        setShowGallery(false)
        setShowSpace(false)
        setShowWatch(false)
        setShowCameraModal(false)
        setShowCallLogs(false)
        setShowCallMore(false)
        setShowRecordMenu(false)
        setShowLogoutModal(false)
        setShowDoodle(false)
        setShowGames(false)
        setShowMoodPicker(false)
        setShowPollModal(false)
        setShowChangelog(false)
        setLightboxIndex(null)
        setPendingFiles([])
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [user])

  useEffect(() => {
    if (!user || !lockSettings.idleMinutes) return
    let idleTimer: number | null = null
    const reset = () => {
      if (idleTimer !== null) window.clearTimeout(idleTimer)
      idleTimer = window.setTimeout(() => setIsLocked(true), lockSettings.idleMinutes * 60_000)
    }
    const events = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll']
    events.forEach(ev => window.addEventListener(ev, reset, { passive: true }))
    reset()
    return () => {
      if (idleTimer !== null) window.clearTimeout(idleTimer)
      events.forEach(ev => window.removeEventListener(ev, reset))
    }
  }, [user, lockSettings.idleMinutes])

  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = Date.now()
      setMessages(current => current.some(m => isExpiredMessage(m.expiresAt, now))
        ? current.filter(m => !isExpiredMessage(m.expiresAt, now))
        : current)
    }, 30_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    const usernameValue = user?.username
    if (!usernameValue) return
    let cancelled = false
    Promise.all([
      getOrCreateLocalDeviceKey(usernameValue).catch(() => null),
      deriveKey(`${usernameValue}-liquidcomm-device-key`),
    ])
      .then(async ([strongKey, legacyKey]) => {
        if (cancelled) return
        const activeKey = strongKey ?? legacyKey
        localKeyRef.current = activeKey
        const stored = await loadMessages()
        if (cancelled) return
        const readable = await Promise.all(stored.map(async item => {
          if (item.localCipher && item.localIv) {
            try {
              return { ...item, text: await decryptText(item.localCipher, item.localIv, activeKey) }
            } catch {
              if (strongKey) {
                try {
                  const migratedText = await decryptText(item.localCipher, item.localIv, legacyKey)
                  const reencrypted = await encryptText(migratedText, strongKey)
                  await saveMessage({ ...item, text: 'Encrypted message', localCipher: reencrypted.cipher, localIv: reencrypted.iv }).catch(() => undefined)
                  return { ...item, text: migratedText, localCipher: reencrypted.cipher, localIv: reencrypted.iv }
                } catch { return item }
              }
              return item
            }
          }
          if (item.cipher && item.iv && item.text === 'Encrypted message') {
            try {
              return { ...item, text: await decryptText(item.cipher, item.iv, activeKey) }
            } catch {
              if (strongKey) {
                try {
                  const migratedText = await decryptText(item.cipher, item.iv, legacyKey)
                  const reencrypted = await encryptText(migratedText, strongKey)
                  await saveMessage({ ...item, text: 'Encrypted message', localCipher: reencrypted.cipher, localIv: reencrypted.iv }).catch(() => undefined)
                  return { ...item, text: migratedText, localCipher: reencrypted.cipher, localIv: reencrypted.iv }
                } catch { return item }
              }
              return item
            }
          }
          return item
        }))
        const savedBlobs = await loadAllMediaBlobs()
        if (cancelled) return
        const nextUrls: Record<string, string> = { ...mediaUrlsRef.current }
        for (const [id, blob] of Object.entries(savedBlobs)) {
          if (!nextUrls[id]) nextUrls[id] = URL.createObjectURL(blob)
        }
        mediaUrlsRef.current = nextUrls
        setMediaUrls(nextUrls)
        if (!cancelled) setMessages(readable)
      })
      .catch(console.error)
    return () => { cancelled = true }
  }, [user?.username])

  const activeUsername = user?.username ?? pendingLogin?.username ?? null

  useEffect(() => {
    if (!activeUsername) return
    const usernameValue = activeUsername
    let partnerName: AccountId = normalizeUsername(usernameValue) === 'Penguin' ? 'Shyam' : 'Penguin'
    let socket: WebSocket | null = null
    let reconnectTimer: number | undefined
    let disposed = false

    const ensureSessionKeyPair = async () => {
      if (!sessionKeyPairRef.current) {
        sessionKeyPairRef.current = await createSessionKeyPair()
      }
      return sessionKeyPairRef.current
    }

    const sendKeyExchange = async (ws: WebSocket | null, requestReply: boolean) => {
      if (!ws || ws.readyState !== WebSocket.OPEN) return
      try {
        const pair = await ensureSessionKeyPair()
        const publicJwk = await exportPublicKey(pair)
        ws.send(JSON.stringify({ type: 'key_exchange', to: partnerName, publicKey: publicJwk, requestReply }))
      } catch (error) {
        setDeliveryError(error instanceof Error ? error.message : secureContextError())
      }
    }

    const saveLocalEncrypted = async (message: Message, plaintext: string) => {
      if (localKeyRef.current) {
        try {
          const localPayload = await encryptText(plaintext, localKeyRef.current)
          await saveMessage({ ...message, text: 'Encrypted message', localCipher: localPayload.cipher, localIv: localPayload.iv })
          return
        } catch { /* fall through */ }
      }
      await saveMessage({ ...message, text: 'Encrypted message' })
    }

    const processIncomingMessage = async (message: any, allowRetryKeyExchange: boolean): Promise<'ok' | 'buffered' | 'failed'> => {
      const decryptionKey = message.encScheme === 'passphrase'
        ? vaultPassphraseKeyRef.current
        : message.encScheme === 'vault'
          ? storageKeyRef.current
          : keyRef.current
      if (!decryptionKey) {
        if (!pendingMessagesRef.current.some(item => item.id === message.id)) {
          pendingMessagesRef.current = [...pendingMessagesRef.current.slice(-49), message]
        }
        if (message.encScheme === 'passphrase') {
          setDeliveryError('Enter the shared Vault Passphrase in Account Settings to decrypt messages.')
        } else if (message.encScheme !== 'vault') {
          await sendKeyExchange(socket, true)
        }
        return 'buffered'
      }
      const existing = await loadMessages()
      if (existing.some(item => item.id === message.id)) return 'ok'
      try {
        const text = await decryptText(message.payload.cipher, message.payload.iv, decryptionKey)
        const received: Message = {
          id: message.id,
          sender: message.from,
          senderId: message.from,
          text,
          time: message.time,
          sentAt: message.sentAt ?? Date.now(),
          encrypted: true,
          cipher: message.payload.cipher,
          iv: message.payload.iv,
          status: message.readAt ? 'read' : 'delivered',
          readAt: message.readAt,
          ...(message.replyTo ? { replyTo: message.replyTo } : {}),
          ...(message.reactions ? { reactions: message.reactions } : {}),
          ...(message.editedAt ? { editedAt: message.editedAt } : {}),
          ...(message.deleted ? { deleted: true } : {}),
          ...(message.expiresAt ? { expiresAt: message.expiresAt } : {}),
        }
        setMessages(current => current.some(item => item.id === received.id) ? current : [...current, received])
        await saveLocalEncrypted(received, text)
        retriedDecryptIdsRef.current.delete(message.id)
        if (callActiveRef.current && !callChatOpenRef.current) setCallUnreadCount(c => c + 1)
        if (!shouldFollowRef.current) setScrollUnread(c => c + 1)
        if (!tabVisibleRef.current || !document.hasFocus()) {
          setTabUnreadCount(c => c + 1)
          if (msgChimeEnabledRef.current) playMessageChime()
        }
        notifyUser(message.from, text, 'pengiverse-msg')
        return 'ok'
      } catch {
        if (allowRetryKeyExchange && message.encScheme !== 'vault' && !retriedDecryptIdsRef.current.has(message.id)) {
          retriedDecryptIdsRef.current.add(message.id)
          if (!pendingMessagesRef.current.some(item => item.id === message.id)) {
            pendingMessagesRef.current = [...pendingMessagesRef.current.slice(-49), message]
          }
          await sendKeyExchange(socket, true)
          return 'buffered'
        }
        setDeliveryError('Could not decrypt a received message. Ask your partner to refresh and reconnect.')
        return 'failed'
      }
    }

    const fetchAndDecryptDriveMedia = async (id: string, meta: FileMeta): Promise<string | null> => {
      if (mediaUrlsRef.current[id]) return mediaUrlsRef.current[id]
      if (!storageKeyRef.current || !sessionTokenRef.current || !apiBaseRef.current) return null
      if (downloadingMediaRef.current.has(id)) return null
      downloadingMediaRef.current.add(id)
      try {
        setMessages(current => current.map(item => item.id === id ? { ...item, transferDirection: 'receiving', transferProgress: 0 } : item))
        const res = await fetch(`${apiBaseRef.current}/api/media/${encodeURIComponent(id)}`, {
          headers: { Authorization: `Bearer ${sessionTokenRef.current}` },
        })
        if (!res.ok) throw new Error(`Media download failed (${res.status})`)
        const envelope = new Uint8Array(await res.arrayBuffer())
        const blob = await decryptBlobEnvelope(envelope, storageKeyRef.current, meta.mimeType)
        const url = URL.createObjectURL(blob)
        mediaUrlsRef.current = { ...mediaUrlsRef.current, [id]: url }
        setMediaUrls(current => ({ ...current, [id]: url }))
        await saveMediaBlob(id, blob)
        setMessages(current => current.map(item => item.id === id ? { ...item, transferDirection: undefined, transferProgress: 100 } : item))
        return url
      } catch {
        setMessages(current => current.map(item => item.id === id ? { ...item, transferDirection: undefined } : item))
        return null
      } finally {
        downloadingMediaRef.current.delete(id)
      }
    }

    const hydrateDriveHistory = async (vaultKey: CryptoKey, wsUrl: string, token: string) => {
      const apiBase = signalingHttpBase(wsUrl)
      try {
        const res = await fetch(`${apiBase}/api/messages`, {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (!res.ok) return
        const data = await res.json() as { enabled?: boolean; messages?: any[] }
        if (!data.enabled || !Array.isArray(data.messages)) return
        const hydrated: Message[] = []
        const autoDownloadQueue: { id: string; meta: FileMeta }[] = []
        for (const rec of data.messages) {
          if (!rec?.id) continue
          if (rec.kind === 'drive_file' && rec.meta?.cipher && rec.meta?.iv) {
            try {
              const metaBytes = await decryptBytes(rec.meta.cipher, rec.meta.iv, vaultKey)
              const meta = JSON.parse(new TextDecoder().decode(metaBytes)) as FileMeta
              const msg: Message = {
                id: rec.id,
                sender: rec.from,
                senderId: rec.from,
                text: rec.deleted ? '' : (meta.name || 'file'),
                time: rec.time || '',
                sentAt: rec.sentAt ?? Date.now(),
                encrypted: true,
                status: rec.readAt ? 'read' : rec.deliveredAt ? 'delivered' : 'sent',
                deliveredAt: rec.deliveredAt,
                readAt: rec.readAt,
                fileMeta: rec.deleted ? undefined : meta,
                driveStored: true,
                ...(rec.replyTo ? { replyTo: rec.replyTo } : {}),
                ...(rec.reactions ? { reactions: rec.reactions } : {}),
                ...(rec.deleted ? { deleted: true } : {}),
                ...(rec.starred ? { starred: true } : {}),
                ...(rec.expiresAt ? { expiresAt: rec.expiresAt } : {}),
              }
              hydrated.push(msg)
              await saveMessage(msg)
              if (!rec.deleted && !mediaUrlsRef.current[rec.id] && meta.size <= DRIVE_AUTO_PREVIEW_MAX_BYTES) {
                autoDownloadQueue.push({ id: rec.id, meta })
              }
            } catch { /* skip unreadable record */ }
          } else if (rec.deleted && rec.id) {
            const msg: Message = {
              id: rec.id,
              sender: rec.from,
              senderId: rec.from,
              text: '',
              time: rec.time || '',
              sentAt: rec.sentAt ?? Date.now(),
              encrypted: true,
              status: 'delivered',
              deleted: true,
              driveStored: true,
            }
            hydrated.push(msg)
            await saveMessage(msg)
          } else if (rec.payload?.cipher && rec.payload?.iv && (rec.encScheme === 'vault' || rec.encScheme === 'passphrase')) {
            const decKey = rec.encScheme === 'passphrase' ? vaultPassphraseKeyRef.current : vaultKey
            if (!decKey) continue
            try {
              const text = await decryptText(rec.payload.cipher, rec.payload.iv, decKey)
              const msg: Message = {
                id: rec.id,
                sender: rec.from,
                senderId: rec.from,
                text,
                time: rec.time || '',
                sentAt: rec.sentAt ?? Date.now(),
                encrypted: true,
                cipher: rec.payload.cipher,
                iv: rec.payload.iv,
                status: rec.readAt ? 'read' : rec.deliveredAt ? 'delivered' : 'sent',
                deliveredAt: rec.deliveredAt,
                readAt: rec.readAt,
                driveStored: true,
                ...(rec.replyTo ? { replyTo: rec.replyTo } : {}),
                ...(rec.reactions ? { reactions: rec.reactions } : {}),
                ...(rec.editedAt ? { editedAt: rec.editedAt } : {}),
                ...(rec.starred ? { starred: true } : {}),
                ...(rec.expiresAt ? { expiresAt: rec.expiresAt } : {}),
              }
              hydrated.push(msg)
              await saveLocalEncrypted(msg, text)
            } catch { /* skip unreadable record */ }
          }
        }
        if (hydrated.length > 0 && !disposed) {
          setMessages(current => {
            const byId = new Map<string, Message>()
            for (const item of current) byId.set(item.id, item)
            for (const item of hydrated) {
              const existing = byId.get(item.id)
              byId.set(item.id, existing ? { ...existing, ...item, text: item.text || existing.text } : item)
            }
            return Array.from(byId.values()).sort((a, b) => (a.sentAt ?? 0) - (b.sentAt ?? 0))
          })
        }
        for (const item of autoDownloadQueue) {
          if (disposed) break
          await fetchAndDecryptDriveMedia(item.id, item.meta)
        }
      } catch { /* Drive sync unavailable temporarily */ }
    }

    const refreshScheduled = async (apiBase: string, token: string, vaultKey?: CryptoKey | null) => {
      if (!apiBase || !token) return
      try {
        const res = await fetch(`${apiBase}/api/scheduled`, {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (!res.ok) return
        const data = await res.json() as { items?: any[] }
        if (!Array.isArray(data.items)) return
        const decoded: ScheduledItemView[] = []
        for (const rec of data.items) {
          if (!rec?.id) continue
          let text = scheduledTextCacheRef.current.get(rec.id) || ''
          if (!text && rec.payload?.cipher && rec.payload?.iv) {
            const decKey = rec.encScheme === 'passphrase'
              ? vaultPassphraseKeyRef.current
              : rec.encScheme === 'vault'
                ? (vaultKey ?? storageKeyRef.current)
                : keyRef.current
            if (decKey) {
              try { text = await decryptText(rec.payload.cipher, rec.payload.iv, decKey) } catch { text = '' }
            }
          }
          decoded.push({
            id: rec.id,
            text: text || '(Encrypted scheduled message)',
            sendAt: Number(rec.sendAt) || Date.now(),
            createdAt: Number(rec.createdAt) || undefined,
          })
        }
        if (!disposed) setScheduledItems(decoded)
      } catch { /* ignore temporary network error */ }
    }

    const flushPendingIce = async (peer: RTCPeerConnection) => {
      if (!peer.remoteDescription || pendingIceRef.current.length === 0) return
      const candidates = [...pendingIceRef.current]
      pendingIceRef.current = []
      for (const candidate of candidates) {
        try {
          await peer.addIceCandidate(new RTCIceCandidate(candidate))
        } catch { /* ignore stale candidate */ }
      }
    }

    let reconnectAttempt = 0
    let pingTimer: number | null = null

    const extractMoods = (raw: unknown) => {
      if (!raw || typeof raw !== 'object') return
      const r = raw as Record<string, { mood?: UserMood; lastSeenAt?: number; timezone?: string }>
      setMoods(prev => ({
        Shyam: r.Shyam?.mood?.label ? r.Shyam.mood : prev.Shyam,
        Penguin: r.Penguin?.mood?.label ? r.Penguin.mood : prev.Penguin,
      }))
      const pEntry = r[partnerName]
      if (pEntry) {
        setPartnerMeta(prev => ({
          ...prev,
          lastSeenAt: typeof pEntry.lastSeenAt === 'number' && pEntry.lastSeenAt > 0 ? pEntry.lastSeenAt : prev.lastSeenAt,
          timezone: typeof pEntry.timezone === 'string' && pEntry.timezone ? pEntry.timezone : prev.timezone,
        }))
      }
    }

    const flushOfflineOutbox = async (ws: WebSocket) => {
      if (ws.readyState !== WebSocket.OPEN || pendingOutboxRef.current.length === 0) return
      const usePassphrase = Boolean(vaultPassphraseKeyRef.current)
      const useVault = !usePassphrase && driveEnabledRef.current && Boolean(storageKeyRef.current)
      const key = usePassphrase ? vaultPassphraseKeyRef.current : useVault ? storageKeyRef.current : keyRef.current
      if (!key) return
      const activeEncScheme = usePassphrase ? 'passphrase' : useVault ? 'vault' : 'ecdh'
      const queue = [...pendingOutboxRef.current]
      pendingOutboxRef.current = []
      for (const item of queue) {
        try {
          const payload = await encryptText(item.text, key)
          ws.send(JSON.stringify({
            type: 'message',
            id: item.id,
            to: partnerName,
            payload,
            encScheme: activeEncScheme,
            time: item.time,
            sentAt: item.sentAt,
            ...(item.replyTo ? { replyTo: item.replyTo } : {}),
            ...(item.expiresAt ? { expiresAt: item.expiresAt } : {}),
          }))
          setMessages(current => current.map(m => m.id === item.id ? { ...m, status: 'sending', cipher: payload.cipher, iv: payload.iv } : m))
        } catch {
          pendingOutboxRef.current.push(item)
        }
      }
    }

    const connect = async () => {
      if (disposed) return
      const url = (import.meta as any).env?.VITE_SIGNALING_URL || `ws://${window.location.hostname}:8080`
      apiBaseRef.current = signalingHttpBase(url)
      const currentSocket = new WebSocket(url)
      socket = currentSocket
      signalingRef.current = currentSocket

      currentSocket.onopen = async () => {
        if (disposed || signalingRef.current !== currentSocket) return
        reconnectAttempt = 0
        setWsReconnecting(false)
        setConnectionStatus('Registering…')
        if (pingTimer) window.clearInterval(pingTimer)
        pingTimer = window.setInterval(() => {
          if (currentSocket.readyState === WebSocket.OPEN) {
            currentSocket.send(JSON.stringify({ type: 'ping' }))
          }
        }, 25000)
        const myTz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || '' } catch { return '' } })()
        const deviceLabel = detectDeviceLabel()
        if (passwordRef.current) {
          currentSocket.send(JSON.stringify({ type: 'register', user: usernameValue, password: passwordRef.current, timezone: myTz, deviceLabel }))
        } else if (sessionTokenRef.current) {
          currentSocket.send(JSON.stringify({ type: 'register', user: usernameValue, token: sessionTokenRef.current, timezone: myTz, deviceLabel }))
        } else {
          disposed = true
          clearSession()
          setSigningIn(false)
          setPendingLogin(null)
          setUser(null)
        }
      }

      currentSocket.onmessage = async event => {
        if (disposed || signalingRef.current !== currentSocket) return
        let message
        try { message = JSON.parse(event.data) } catch { return }

        if (message.type === 'registered') {
          const canonicalUser: AccountId = message.user === 'Shyam' || message.user === 'Penguin'
            ? message.user
            : normalizeUsername(usernameValue) ?? 'Shyam'
          partnerName = partnerOfUser(canonicalUser)
          setConnectionStatus('Connected')
          setDeliveryError('')
          setAuthError('')
          setSigningIn(false)
          if (typeof message.socketId === 'string') setCurrentSocketId(message.socketId)
          if (Array.isArray(message.sessions)) setActiveSessions(message.sessions)
          if (Array.isArray(message.iceServers)) {
            serverIceServersRef.current = message.iceServers
            if (message.iceServers.length > 0) turnEnabledRef.current = true
          }
          const resolvedRole: Role = message.role === 'Administrator' || message.role === 'Standard User'
            ? message.role
            : ACCOUNTS[canonicalUser].role
          const serverProfiles = extractProfileNames(message.profiles)
          if (serverProfiles) setProfiles(serverProfiles)
          extractMoods(message.profiles)
          if (message.preferences && typeof message.preferences === 'object') {
            setPreferences(current => ({
              accent: ACCENT_PRESETS.some(p => p.id === message.preferences.accent) ? message.preferences.accent : current.accent,
              wallpaper: WALLPAPER_PRESETS.some(p => p.id === message.preferences.wallpaper) ? message.preferences.wallpaper : current.wallpaper,
            }))
          }
          if (message.settings && typeof message.settings.disappearingMs === 'number') {
            setDisappearingMs(message.settings.disappearingMs)
          }
          if (message.settings && Object.prototype.hasOwnProperty.call(message.settings, 'pinnedMessage')) {
            setPinnedMessage(message.settings.pinnedMessage || null)
          }
          if (message.space && typeof message.space === 'object') {
            setSpace({
              notes: String(message.space.notes || ''),
              dates: Array.isArray(message.space.dates) ? message.space.dates : [],
              scores: message.space.scores || DEFAULT_GAME_SCORES,
              playlist: Array.isArray(message.space.playlist) ? message.space.playlist : [],
            })
          }
          if (message.profilePersistence === 'drive' || message.profilePersistence === 'session') {
            setProfilePersistence(message.profilePersistence)
          }
          setUser(current => (
            current && current.username === canonicalUser && current.role === resolvedRole
              ? current
              : { username: canonicalUser, role: resolvedRole }
          ))
          setPendingLogin(null)
          if (typeof message.token === 'string' && message.token) {
            sessionTokenRef.current = message.token
            saveSession({ username: canonicalUser, role: resolvedRole, token: message.token })
            passwordRef.current = ''
          }
          const isDriveOn = Boolean(message.driveEnabled && typeof message.storageKey === 'string' && message.storageKey)
          driveEnabledRef.current = isDriveOn
          setDriveEnabled(isDriveOn)
          if (isDriveOn) {
            try {
              const vaultKey = await importVaultKey(message.storageKey)
              storageKeyRef.current = vaultKey
              const activeToken = sessionTokenRef.current || message.token
              const wsUrl = (import.meta as any).env?.VITE_SIGNALING_URL || `ws://${window.location.hostname}:8080`
              if (activeToken) {
                hydrateDriveHistory(vaultKey, wsUrl, activeToken).catch(() => undefined)
                refreshScheduled(signalingHttpBase(wsUrl), activeToken, vaultKey).catch(() => undefined)
                fetch(`${signalingHttpBase(wsUrl)}/api/call-logs`, { headers: { Authorization: `Bearer ${activeToken}` } })
                  .then(r => r.ok ? r.json() : null)
                  .then(d => { if (Array.isArray(d?.logs)) setCallLogs(d.logs) })
                  .catch(() => undefined)
              }
            } catch {
              driveEnabledRef.current = false
              setDriveEnabled(false)
            }
          } else {
            const activeToken = sessionTokenRef.current || message.token
            const wsUrl = (import.meta as any).env?.VITE_SIGNALING_URL || `ws://${window.location.hostname}:8080`
            if (activeToken) {
              refreshScheduled(signalingHttpBase(wsUrl), activeToken, null).catch(() => undefined)
              fetch(`${signalingHttpBase(wsUrl)}/api/call-logs`, { headers: { Authorization: `Bearer ${activeToken}` } })
                .then(r => r.ok ? r.json() : null)
                .then(d => { if (Array.isArray(d?.logs)) setCallLogs(d.logs) })
                .catch(() => undefined)
            }
          }
          setPassword('')
          await sendKeyExchange(socket, true)
          flushOfflineOutbox(currentSocket).catch(() => undefined)
        }
        if (message.type === 'call_log_updated' && message.entry?.id) {
          setCallLogs(prev => [message.entry as CallLogEntry, ...prev.filter(x => x.id !== message.entry.id)].slice(0, 500))
          return
        }
        if (message.type === 'call_log_deleted' && message.id) {
          setCallLogs(prev => prev.filter(x => x.id !== message.id))
          return
        }
        if (message.type === 'call_logs_cleared') {
          setCallLogs([])
          return
        }
        if (message.type === 'scheduled_updated') {
          const activeToken = sessionTokenRef.current
          if (apiBaseRef.current && activeToken) {
            refreshScheduled(apiBaseRef.current, activeToken, storageKeyRef.current).catch(() => undefined)
          }
          return
        }
        if (message.type === 'scheduled_sent' && message.id) {
          const cached = scheduledTextCacheRef.current.get(message.id)
          scheduledTextCacheRef.current.delete(message.id)
          setScheduledItems(prev => prev.filter(item => item.id !== message.id))
          let resolvedText = cached || ''
          if (!resolvedText && message.payload?.cipher && message.payload?.iv) {
            const decKey = message.encScheme === 'passphrase'
              ? vaultPassphraseKeyRef.current
              : message.encScheme === 'vault'
                ? storageKeyRef.current
                : keyRef.current
            if (decKey) {
              try { resolvedText = await decryptText(message.payload.cipher, message.payload.iv, decKey) } catch { /* ignore */ }
            }
          }
          if (resolvedText) {
            const delivered: Message = {
              id: message.id,
              sender: message.from,
              senderId: message.from,
              text: resolvedText,
              time: message.time || new Date(message.sentAt || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              sentAt: message.sentAt ?? Date.now(),
              encrypted: true,
              cipher: message.payload?.cipher,
              iv: message.payload?.iv,
              status: message.deliveryStatus === 'sent' ? 'sent' : 'delivered',
              deliveredAt: message.deliveredAt,
              driveStored: driveEnabledRef.current,
              ...(message.replyTo ? { replyTo: message.replyTo } : {}),
              ...(message.expiresAt ? { expiresAt: message.expiresAt } : {}),
            }
            setMessages(current => current.some(m => m.id === delivered.id) ? current : [...current, delivered])
            saveLocalEncrypted(delivered, resolvedText).catch(() => undefined)
          }
          return
        }
        if (message.type === 'pong') return
        if (message.type === 'sessions_updated' && Array.isArray(message.sessions)) {
          setActiveSessions(message.sessions)
          return
        }
        if (message.type === 'profile_updated') {
          const serverProfiles = extractProfileNames(message.profiles)
          if (serverProfiles) setProfiles(serverProfiles)
          extractMoods(message.profiles)
        }
        if (message.type === 'message_star' && message.id) {
          const starred = Boolean(message.starred)
          setMessages(current => current.map(item => {
            if (item.id !== message.id) return item
            const updated = { ...item, starred }
            saveMessage({ ...updated, text: updated.fileMeta ? updated.text : (updated.localCipher ? 'Encrypted message' : updated.text) }).catch(() => undefined)
            return updated
          }))
          return
        }
        if (message.type === 'settings_updated') {
          if (typeof message.settings?.disappearingMs === 'number') setDisappearingMs(message.settings.disappearingMs)
          if (message.settings && Object.prototype.hasOwnProperty.call(message.settings, 'pinnedMessage')) {
            setPinnedMessage(message.settings.pinnedMessage || null)
          }
        }
        if (message.type === 'space_updated' && message.space) {
          setSpace({
            notes: String(message.space.notes || ''),
            dates: Array.isArray(message.space.dates) ? message.space.dates : [],
            scores: message.space.scores || DEFAULT_GAME_SCORES,
            playlist: Array.isArray(message.space.playlist) ? message.space.playlist : [],
          })
        }
        if (message.type === 'watch_react' && typeof message.emoji === 'string') {
          const id = crypto.randomUUID()
          setWatchReactions(prev => [...prev.slice(-12), { id, emoji: message.emoji }])
          window.setTimeout(() => setWatchReactions(prev => prev.filter(r => r.id !== id)), 2400)
          return
        }
        if (message.type === 'doodle_stroke' && message.stroke) {
          setIncomingStroke({ ...message.stroke, seq: Date.now() + Math.random() })
          return
        }
        if (message.type === 'poll_vote' && message.id && typeof message.optionIndex === 'number' && message.from) {
          setMessages(current => current.map(item => {
            if (item.id !== message.id) return item
            const parsed = parsePollMessage(item.text)
            if (!parsed) return item
            const nextVotes: Record<string, string[]> = {}
            Object.entries(parsed.votes).forEach(([k, list]) => { nextVotes[k] = list.filter(u => u !== message.from) })
            const key = String(message.optionIndex)
            nextVotes[key] = [...(nextVotes[key] || []), message.from]
            const updatedText = `__PV_POLL__:${JSON.stringify({ kind: 'poll', question: parsed.question, options: parsed.options, votes: nextVotes })}`
            const updated = { ...item, text: updatedText }
            saveMessage(updated).catch(() => undefined)
            return updated
          }))
          return
        }
        if (message.type === 'watch_sync') {
          setWatchState(prev => ({
            url: typeof message.url === 'string' ? message.url : prev.url,
            playing: message.action === 'play' ? true : message.action === 'pause' ? false : message.action === 'load' ? false : prev.playing,
            time: typeof message.time === 'number' ? message.time : prev.time,
            seq: prev.seq + 1,
          }))
          if (message.action === 'load' && message.url) setShowWatch(true)
          return
        }
        if (message.type === 'watch_library_updated') {
          if (sessionTokenRef.current && apiBaseRef.current) {
            fetch(`${apiBaseRef.current}/api/watch/videos`, { headers: { Authorization: `Bearer ${sessionTokenRef.current}` } })
              .then(r => r.ok ? r.json() : null)
              .then(d => { if (Array.isArray(d?.videos)) setWatchDriveVideos(d.videos) })
              .catch(() => undefined)
          }
          return
        }
        if (message.type === 'game_event') {
          if (message.action === 'move' && Array.isArray(message.board)) {
            setGameState({
              board: message.board,
              turn: message.turn === 'Penguin' ? 'Penguin' : 'Shyam',
              scores: message.scores || { Shyam: 0, Penguin: 0 },
            })
          } else if (message.action === 'reset') {
            setGameState(prev => ({
              board: Array(9).fill(''),
              turn: message.turn === 'Penguin' ? 'Penguin' : 'Shyam',
              scores: prev.scores,
            }))
          } else if (message.action === 'prompt' && typeof message.promptIdx === 'number') {
            setPromptIdx(message.promptIdx)
          } else if (message.action === 'c4' && Array.isArray(message.board)) {
            setC4State({ board: message.board, turn: message.turn === 'Penguin' ? 'Penguin' : 'Shyam' })
          } else if (message.action === 'c4_reset') {
            setC4State({ board: Array(42).fill(''), turn: message.turn === 'Penguin' ? 'Penguin' : 'Shyam' })
          } else if (message.action === 'rps' && message.choices) {
            const c = message.choices as { Shyam: RpsChoice; Penguin: RpsChoice }
            setRpsState({ choices: c, roundWinner: getRpsWinner(c.Shyam, c.Penguin) })
          } else if (message.action === 'rps_reset') {
            setRpsState({ choices: { Shyam: '', Penguin: '' }, roundWinner: null })
          } else if (message.action === 'memory' && message.memory) {
            setMemoryState(message.memory)
          } else if (message.action === 'memory_reset' && message.memory) {
            setMemoryState(message.memory)
          }
          return
        }
        if (message.type === 'typing') {
          setPartnerTyping(Boolean(message.active))
          if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current)
          if (message.active) {
            typingTimeoutRef.current = window.setTimeout(() => setPartnerTyping(false), 3500)
          }
          return
        }
        if (message.type === 'read_receipt' && Array.isArray(message.messageIds)) {
          const readSet = new Set<string>(message.messageIds)
          const readAt = typeof message.readAt === 'number' ? message.readAt : Date.now()
          setMessages(current => current.map(item => readSet.has(item.id) ? { ...item, status: 'read', readAt } : item))
          return
        }
        if (message.type === 'message_reaction' && message.id && message.emoji && message.from) {
          setMessages(current => current.map(item => {
            if (item.id !== message.id) return item
            const nextReactions: ReactionMap = { ...(item.reactions ?? {}) }
            const usersSet = new Set(nextReactions[message.emoji] ?? [])
            if (message.action === 'remove') usersSet.delete(message.from)
            else usersSet.add(message.from)
            if (usersSet.size === 0) delete nextReactions[message.emoji]
            else nextReactions[message.emoji] = Array.from(usersSet)
            const updated = { ...item, reactions: nextReactions }
            saveMessage({ ...updated, text: updated.fileMeta ? updated.text : (updated.localCipher ? 'Encrypted message' : updated.text) }).catch(() => undefined)
            return updated
          }))
          return
        }
        if (message.type === 'message_edit' && message.id && message.payload?.cipher && message.payload?.iv) {
          const decKey = message.encScheme === 'passphrase'
            ? vaultPassphraseKeyRef.current
            : message.encScheme === 'vault'
              ? storageKeyRef.current
              : keyRef.current
          if (!decKey) return
          try {
            const nextText = await decryptText(message.payload.cipher, message.payload.iv, decKey)
            const editedAt = typeof message.editedAt === 'number' ? message.editedAt : Date.now()
            setMessages(current => current.map(item => {
              if (item.id !== message.id || item.sender !== message.from) return item
              const updated: Message = { ...item, text: nextText, cipher: message.payload.cipher, iv: message.payload.iv, editedAt }
              saveLocalEncrypted(updated, nextText).catch(() => undefined)
              return updated
            }))
          } catch { /* ignore unreadable edit */ }
          return
        }
        if (message.type === 'message_delete' && message.id) {
          setMessages(current => current.map(item => {
            if (item.id !== message.id || item.sender !== message.from) return item
            const updated: Message = { ...item, deleted: true, text: '', fileMeta: undefined, cipher: undefined, iv: undefined, localCipher: undefined, localIv: undefined }
            saveMessage(updated).catch(() => undefined)
            return updated
          }))
          return
        }
        if (message.type === 'force_logout') {
          disposed = true
          handleLogout(false, { skipServer: true, notice: message.reason || 'Logged out from all devices.' })
          return
        }
        if (message.type === 'auth_error') {
          disposed = true
          clearSession()
          sessionTokenRef.current = ''
          passwordRef.current = ''
          keyRef.current = null
          partnerKeyFingerprintRef.current = ''
          setSafetyCode('')
          pendingMessagesRef.current = []
          setConnectionStatus('Authentication rejected')
          setAuthError(message.error || 'Invalid username or password.')
          setSigningIn(false)
          setPendingLogin(null)
          setPassword('')
          setUser(null)
        }
        if (message.type === 'presence') {
          const serverProfiles = extractProfileNames(message.profiles)
          if (serverProfiles) setProfiles(serverProfiles)
          extractMoods(message.profiles)
          const isOnline = Boolean(message.online)
          partnerOnlineRef.current = isOnline
          setPartnerMeta(prev => ({ ...prev, online: isOnline }))
          setConnectionStatus(isOnline ? 'Partner online' : 'Partner offline')
          if (isOnline) {
            await sendKeyExchange(socket, true)
          } else {
            keyRef.current = null
            partnerKeyFingerprintRef.current = ''
            setSafetyCode('')
          }
        }
        if (message.type === 'delivery') {
          const nextStatus: 'sent' | 'delivered' = message.status === 'sent' ? 'sent' : 'delivered'
          setMessages(current => current.map(item => {
            if (item.id !== message.id) return item
            if (item.status === 'read' || item.readAt) return item
            if (item.status === 'delivered' && nextStatus === 'sent') return item
            return {
              ...item,
              status: nextStatus,
              ...(typeof message.deliveredAt === 'number' ? { deliveredAt: message.deliveredAt } : {}),
            }
          }))
        }
        if (message.type === 'delivered_receipt' && Array.isArray(message.messageIds)) {
          const idSet = new Set<string>(message.messageIds)
          const deliveredAt = typeof message.deliveredAt === 'number' ? message.deliveredAt : Date.now()
          setMessages(current => current.map(item => {
            if (!idSet.has(item.id) || item.status === 'read' || item.readAt) return item
            return { ...item, status: 'delivered', deliveredAt }
          }))
        }
        if (message.type === 'delivery_error') {
          setDeliveryError(message.error)
          cancelledTransfersRef.current.add(message.id)
          setMessages(current => current.map(item => item.id === message.id ? { ...item, status: 'failed', transferDirection: undefined } : item))
        }
        if (message.type === 'drive_file' && message.meta?.cipher && message.meta?.iv) {
          if (!storageKeyRef.current) return
          try {
            const metaBytes = await decryptBytes(message.meta.cipher, message.meta.iv, storageKeyRef.current)
            const meta = JSON.parse(new TextDecoder().decode(metaBytes)) as FileMeta
            const received: Message = {
              id: message.id,
              sender: message.from as 'Shyam' | 'Penguin',
              senderId: message.from as 'Shyam' | 'Penguin',
              text: meta.name || 'file',
              time: message.time || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              sentAt: message.sentAt ?? Date.now(),
              encrypted: true,
              status: 'delivered',
              fileMeta: meta,
              driveStored: true,
              ...(message.replyTo ? { replyTo: message.replyTo } : {}),
              ...(message.expiresAt ? { expiresAt: message.expiresAt } : {}),
            }
            setMessages(current => current.some(item => item.id === received.id) ? current : [...current, received])
            await saveMessage(received)
            if (callActiveRef.current && !callChatOpenRef.current) setCallUnreadCount(c => c + 1)
            if (!tabVisibleRef.current || !document.hasFocus()) {
              setTabUnreadCount(c => c + 1)
              if (msgChimeEnabledRef.current) playMessageChime()
            }
            notifyUser(message.from, `Sent ${meta.name}`, 'pengiverse-msg')
            if (meta.size <= DRIVE_AUTO_PREVIEW_MAX_BYTES) {
              await fetchAndDecryptDriveMedia(received.id, meta)
            }
          } catch {
            setDeliveryError('Could not decrypt incoming Google Drive media metadata.')
          }
          return
        }
        if (message.type === 'file_ack') {
          const nextStatus: 'sent' | 'delivered' = message.status === 'sent' ? 'sent' : 'delivered'
          setMessages(current => current.map(item => {
            if (item.id !== message.id) return item
            const resolvedStatus = (item.status === 'read' || item.readAt) ? 'read' : nextStatus
            return {
              ...item,
              status: resolvedStatus,
              ...(typeof message.deliveredAt === 'number' ? { deliveredAt: message.deliveredAt } : {}),
              transferProgress: 100,
              transferDirection: undefined,
            }
          }))
        }
        if (message.type === 'file_cancel') {
          cancelledTransfersRef.current.add(message.id)
          incomingFilesRef.current.delete(message.id)
          setMessages(current => current.map(item => item.id === message.id ? { ...item, status: 'failed', transferDirection: undefined, text: item.fileMeta ? `${item.fileMeta.name} (cancelled)` : 'Transfer cancelled' } : item))
        }
        if (message.type === 'file_start' && message.meta?.cipher && message.meta?.iv) {
          if (!keyRef.current) {
            setDeliveryError('Session encryption key is not ready to receive media.')
            await sendKeyExchange(currentSocket, true)
            return
          }
          try {
            const metaBytes = await decryptBytes(message.meta.cipher, message.meta.iv, keyRef.current)
            const meta = JSON.parse(new TextDecoder().decode(metaBytes)) as FileMeta
            const totalChunks = Math.max(0, Number(meta.totalChunks || 0))
            const entry = {
              meta: {
                name: meta.name || 'file',
                mimeType: meta.mimeType || 'application/octet-stream',
                size: Number(meta.size || 0),
                isFolder: Boolean(meta.isFolder),
                fileCount: meta.fileCount,
                totalChunks,
              },
              sender: message.from as 'Shyam' | 'Penguin',
              time: message.time || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              sentAt: message.sentAt ?? Date.now(),
              chunks: new Array<Uint8Array | null>(totalChunks).fill(null),
              receivedCount: 0,
            }
            incomingFilesRef.current.set(message.id, entry)
            const placeholder: Message = {
              id: message.id,
              sender: entry.sender,
              senderId: entry.sender,
              text: entry.meta.name,
              time: entry.time,
              sentAt: entry.sentAt,
              encrypted: true,
              status: 'sending',
              fileMeta: entry.meta,
              transferProgress: totalChunks === 0 ? 100 : 0,
              transferDirection: 'receiving',
            }
            setMessages(current => current.some(item => item.id === message.id) ? current : [...current, placeholder])
          } catch {
            setDeliveryError('Could not decrypt incoming file metadata.')
          }
          return
        }
        if (message.type === 'file_chunk' && message.payload?.cipher && message.payload?.iv) {
          const entry = incomingFilesRef.current.get(message.id)
          if (!entry || !keyRef.current) return
          try {
            const chunkBytes = await decryptBytes(message.payload.cipher, message.payload.iv, keyRef.current)
            const idx = Number(message.index)
            if (idx >= 0 && idx < entry.chunks.length) {
              if (entry.chunks[idx] === null) entry.receivedCount += 1
              entry.chunks[idx] = chunkBytes
            }
            const progress = entry.meta.totalChunks > 0
              ? Math.min(99, Math.round((entry.receivedCount / entry.meta.totalChunks) * 100))
              : 100
            setMessages(current => current.map(item => item.id === message.id ? { ...item, transferProgress: progress } : item))
          } catch {
            incomingFilesRef.current.delete(message.id)
            setDeliveryError('Could not decrypt an incoming file chunk.')
            setMessages(current => current.map(item => item.id === message.id ? { ...item, status: 'failed', transferDirection: undefined } : item))
          }
          return
        }
        if (message.type === 'file_end') {
          const entry = incomingFilesRef.current.get(message.id)
          if (!entry) return
          incomingFilesRef.current.delete(message.id)
          const missing = entry.chunks.some(c => c === null)
          if (missing) {
            setMessages(current => current.map(item => item.id === message.id ? { ...item, status: 'failed', transferDirection: undefined } : item))
            return
          }
          const parts: BlobPart[] = entry.chunks.map(chunk => {
            const copy = new Uint8Array((chunk as Uint8Array).byteLength)
            copy.set(chunk as Uint8Array)
            return copy
          })
          const blob = new Blob(parts, { type: entry.meta.mimeType || 'application/octet-stream' })
          const url = URL.createObjectURL(blob)
          mediaUrlsRef.current = { ...mediaUrlsRef.current, [message.id]: url }
          setMediaUrls(current => ({ ...current, [message.id]: url }))
          await saveMediaBlob(message.id, blob)
          const completed: Message = {
            id: message.id,
            sender: entry.sender,
            senderId: entry.sender,
            text: entry.meta.name,
            time: entry.time,
            sentAt: entry.sentAt,
            encrypted: true,
            status: 'delivered',
            fileMeta: entry.meta,
          }
          setMessages(current => current.map(item => item.id === message.id ? completed : item))
          await saveMessage(completed)
          currentSocket.send(JSON.stringify({ type: 'file_ack', id: message.id, to: partnerName }))
          return
        }
        if (message.type === 'error') setDeliveryError(message.error)

        if (message.type === 'key_exchange' && message.publicKey) {
          const fingerprint = keyFingerprint(message.publicKey)
          if (!fingerprint) return
          try {
            const pair = await ensureSessionKeyPair()
            if (fingerprint !== partnerKeyFingerprintRef.current || !keyRef.current) {
              keyRef.current = await deriveSessionKey(pair.privateKey, message.publicKey)
              partnerKeyFingerprintRef.current = fingerprint
              exportPublicKey(pair)
                .then(myPub => computeSafetyCode(myPub, message.publicKey))
                .then(code => { if (!disposed) setSafetyCode(code) })
                .catch(() => undefined)
              setDeliveryError(current => (
                current.includes('key') || current.includes('decrypt') ? '' : current
              ))
              if (pendingMessagesRef.current.length > 0) {
                const queued = [...pendingMessagesRef.current]
                pendingMessagesRef.current = []
                for (const queuedMessage of queued) {
                  await processIncomingMessage(queuedMessage, false)
                }
              }
              flushOfflineOutbox(currentSocket).catch(() => undefined)
            }
            if (message.requestReply !== false) {
              await sendKeyExchange(socket, false)
            }
          } catch {
            setDeliveryError('Failed to establish session encryption key.')
          }
        }

        if (message.type === 'message') {
          await processIncomingMessage(message, true)
        }

        if (message.type === 'offer') {
          const incomingCallId = typeof message.callId === 'string' && message.callId ? message.callId : undefined
          if (peerRef.current) {
            signalingRef.current?.send(JSON.stringify({ type: 'call_busy', to: message.from, callId: incomingCallId }))
            return
          }
          pendingIceRef.current = []
          pendingOfferRef.current = {
            callId: incomingCallId,
            offer: message.offer,
            mode: message.mode === 'audio' ? 'audio' : 'video',
          }
          activeCallIdRef.current = incomingCallId ?? null
          setCallStatus('Ringing…')
          setCallMode(message.mode === 'audio' ? 'audio' : 'video')
          setIncomingCall(true)
        }
        if (message.type === 'call_ringing') {
          if (typeof message.callId === 'string' && message.callId) {
            activeCallIdRef.current = message.callId
          }
        }
        if (message.type === 'call_answered_elsewhere') {
          const targetId = typeof message.callId === 'string' && message.callId ? message.callId : ''
          const matchesPending = !targetId || targetId === pendingOfferRef.current?.callId
          const matchesActive = !targetId || targetId === activeCallIdRef.current
          if (matchesPending || matchesActive) {
            pendingOfferRef.current = null
            pendingIceRef.current = []
            activeCallIdRef.current = null
            setIncomingCall(false)
            if (peerRef.current) {
              endCallRef.current(false, message.reason || 'Answered on another device')
            } else {
              setCallStatus(message.reason || 'Answered on another device')
            }
          }
        }
        if (message.type === 'answer' && peerRef.current) {
          if (message.callId && activeCallIdRef.current && message.callId !== activeCallIdRef.current) return
          try {
            if (peerRef.current.signalingState === 'have-local-offer') {
              await peerRef.current.setRemoteDescription(new RTCSessionDescription(message.answer))
              await flushPendingIce(peerRef.current)
            }
          } catch {
            setCallStatus('Failed to apply call answer')
          }
        }
        if (message.type === 'ice' && message.candidate) {
          if (message.callId && activeCallIdRef.current && message.callId !== activeCallIdRef.current) return
          const peer = peerRef.current
          if (peer && peer.remoteDescription) {
            try {
              await peer.addIceCandidate(new RTCIceCandidate(message.candidate))
            } catch { /* ignore stale candidate */ }
          } else {
            pendingIceRef.current.push(message.candidate)
          }
        }
        if (message.type === 'call_accept') {
          if (message.callId && activeCallIdRef.current && message.callId !== activeCallIdRef.current) return
          setCallStatus('Connecting…')
        }
        if (message.type === 'call_media_state') {
          if (message.callId && activeCallIdRef.current && message.callId !== activeCallIdRef.current) return
          if (typeof message.micMuted === 'boolean') setPartnerMicMuted(message.micMuted)
          return
        }
        if (message.type === 'recording_started') {
          setPartnerRecording(true)
          return
        }
        if (message.type === 'recording_stopped') {
          setPartnerRecording(false)
          return
        }
        if (message.type === 'call_busy') {
          if (message.callId && activeCallIdRef.current && message.callId !== activeCallIdRef.current) return
          endCallRef.current(false, 'Partner is busy')
        }
        if (message.type === 'call_reject') {
          if (message.callId && activeCallIdRef.current && message.callId !== activeCallIdRef.current) return
          endCallRef.current(false, 'Call declined')
        }
        if (message.type === 'call_upgrade' && peerRef.current && message.offer) {
          if (message.callId && activeCallIdRef.current && message.callId !== activeCallIdRef.current) return
          try {
            const peer = peerRef.current
            if (message.mode === 'video') setCallMode('video')
            await peer.setRemoteDescription(new RTCSessionDescription(message.offer))
            await flushPendingIce(peer)
            const answer = await peer.createAnswer()
            const tunedSdp = enhanceSdpQuality(answer.sdp, callQualityPrefsRef.current)
            const finalSdp = await applySafeLocalDescription(peer, answer, tunedSdp)
            currentSocket.send(JSON.stringify({ type: 'answer', to: message.from, callId: activeCallIdRef.current ?? undefined, answer: { type: answer.type, sdp: finalSdp } }))
          } catch (err) {
            console.warn('call_upgrade/ICE restart failed:', err)
            setCallStatus('Could not switch call mode')
          }
          return
        }
        if (message.type === 'call_end') {
          const targetId = typeof message.callId === 'string' && message.callId ? message.callId : ''
          if (targetId && activeCallIdRef.current && targetId !== activeCallIdRef.current && targetId !== pendingOfferRef.current?.callId) return
          endCallRef.current(false, message.reason || 'Call ended')
        }
      }

      currentSocket.onclose = () => {
        if (pingTimer) { window.clearInterval(pingTimer); pingTimer = null }
        if (disposed || signalingRef.current !== currentSocket) return
        setWsReconnecting(true)
        setConnectionStatus('Reconnecting…')
        const delay = Math.min(15000, 1000 * Math.pow(2, reconnectAttempt))
        reconnectAttempt += 1
        reconnectTimer = window.setTimeout(connect, delay)
      }
      currentSocket.onerror = () => {
        if (disposed || signalingRef.current !== currentSocket) return
        currentSocket.close()
      }
    }

    const onOnlineRetry = () => {
      if (disposed) return
      if (!signalingRef.current || signalingRef.current.readyState === WebSocket.CLOSED) {
        if (reconnectTimer) window.clearTimeout(reconnectTimer)
        reconnectAttempt = 0
        connect()
      }
    }
    window.addEventListener('online', onOnlineRetry)

    connect()
    return () => {
      disposed = true
      window.removeEventListener('online', onOnlineRetry)
      if (pingTimer) window.clearInterval(pingTimer)
      if (reconnectTimer) window.clearTimeout(reconnectTimer)
      const activeSocket = socket
      if (signalingRef.current === activeSocket) signalingRef.current = null
      activeSocket?.close()
    }
  }, [activeUsername])

  const handleLogin = (event: React.FormEvent) => {
    event.preventDefault()
    if (signingIn) return
    if (!isSecureCommunicationContext()) {
      setAuthError(secureContextError())
      return
    }
    const trimmed = username.trim()
    if (!trimmed || !password) {
      setAuthError('Invalid username or password.')
      return
    }
    clearSession()
    passwordRef.current = password
    sessionTokenRef.current = ''
    setAuthError('')
    setSigningIn(true)
    setPendingLogin({ username: trimmed })
  }

  const getSignalingHttpBase = () => {
    if (apiBaseRef.current) return apiBaseRef.current
    const wsUrl = (import.meta as any).env?.VITE_SIGNALING_URL || `ws://${window.location.hostname}:8080`
    return signalingHttpBase(wsUrl)
  }

  const handleRequestOtp = async (event?: React.FormEvent) => {
    event?.preventDefault()
    if (otpBusy || signingIn) return
    if (!isSecureCommunicationContext()) {
      setAuthError(secureContextError())
      return
    }
    const cleanEmail = otpEmail.trim().toLowerCase()
    if (!cleanEmail || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(cleanEmail)) {
      setAuthError('Enter a valid email address.')
      setOtpNotice('')
      return
    }
    setOtpBusy(true)
    setAuthError('')
    setOtpNotice('')
    try {
      const res = await fetch(`${getSignalingHttpBase()}/api/auth/otp/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (res.status === 503) setEmailOtpEnabled(false)
        if (typeof data.retryAfterSec === 'number' && data.retryAfterSec > 0) {
          setOtpCooldown(data.retryAfterSec)
        }
        setAuthError(data.error || 'Could not send OTP code.')
        return
      }
      setOtpStep('code')
      setOtpCode('')
      setOtpCooldown(typeof data.cooldownSec === 'number' ? data.cooldownSec : 60)
      setOtpNotice(data.message || 'If that email matches an account, a 6-digit code has been sent.')
    } catch {
      setAuthError('Could not reach the server. Please try again.')
    } finally {
      setOtpBusy(false)
    }
  }

  const handleVerifyOtp = async (event: React.FormEvent) => {
    event.preventDefault()
    if (otpBusy || signingIn) return
    const cleanEmail = otpEmail.trim().toLowerCase()
    const cleanCode = otpCode.replace(/\s+/g, '')
    if (!/^\d{6}$/.test(cleanCode)) {
      setAuthError('Enter the 6-digit code from your email.')
      return
    }
    setOtpBusy(true)
    setAuthError('')
    try {
      const res = await fetch(`${getSignalingHttpBase()}/api/auth/otp/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, code: cleanCode }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.token || (data.user !== 'Shyam' && data.user !== 'Penguin')) {
        setAuthError(data.error || 'Invalid or expired code.')
        return
      }
      const resolvedRole: Role = data.role === 'Administrator' || data.role === 'Standard User'
        ? data.role
        : ACCOUNTS[data.user as AccountId].role
      passwordRef.current = ''
      sessionTokenRef.current = data.token
      saveSession({ username: data.user, role: resolvedRole, token: data.token })
      setOtpCode('')
      setOtpNotice('')
      setSigningIn(true)
      setPendingLogin({ username: data.user })
    } catch {
      setAuthError('Could not verify code right now. Please try again.')
    } finally {
      setOtpBusy(false)
    }
  }

  const openProfileSettings = () => {
    if (!user) return
    setShowDeviceSettings(false)
    setProfileDisplayName(profiles[user.username])
    setProfileEmailPassword('')
    setCurrentPasswordInput('')
    setNewPasswordInput('')
    setConfirmPasswordInput('')
    setProfileError('')
    setProfileSuccess('')
    setShowProfileSettings(true)
    if (sessionTokenRef.current && apiBaseRef.current) {
      fetch(`${apiBaseRef.current}/api/sessions`, {
        headers: { Authorization: `Bearer ${sessionTokenRef.current}` },
      })
        .then(r => r.ok ? r.json() : null)
        .then(d => { if (Array.isArray(d?.sessions)) setActiveSessions(d.sessions) })
        .catch(() => undefined)
      fetch(`${apiBaseRef.current}/api/profile`, {
        headers: { Authorization: `Bearer ${sessionTokenRef.current}` },
      })
        .then(r => r.ok ? r.json() : null)
        .then(data => {
          if (!data) return
          if (typeof data.email === 'string') setProfileEmail(data.email)
          if (data.emailSource === 'profile' || data.emailSource === 'env' || data.emailSource === 'none') {
            setProfileEmailSource(data.emailSource)
          }
          if (typeof data.emailLocked === 'boolean') setProfileEmailLocked(data.emailLocked)
          if (typeof data.emailOtpEnabled === 'boolean') setEmailOtpEnabled(data.emailOtpEnabled)
        })
        .catch(() => undefined)
    }
  }

  const saveLoginEmail = async (event: React.SyntheticEvent, clear = false) => {
    event.preventDefault()
    if (!user || profileBusy) return
    const trimmed = clear ? '' : profileEmail.trim().toLowerCase()
    if (!clear && (!trimmed || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(trimmed))) {
      setProfileError('Enter a valid email address.')
      setProfileSuccess('')
      return
    }
    if (!profileEmailPassword) {
      setProfileError('Enter your current password to update your login email.')
      setProfileSuccess('')
      return
    }
    if (!sessionTokenRef.current || !apiBaseRef.current) {
      setProfileError('Not connected to signaling server yet.')
      setProfileSuccess('')
      return
    }
    setProfileBusy(true)
    setProfileError('')
    setProfileSuccess('')
    try {
      const res = await fetch(`${apiBaseRef.current}/api/profile`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${sessionTokenRef.current}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: trimmed,
          currentPassword: profileEmailPassword,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setProfileError(data.error || 'Could not update login email.')
        return
      }
      setProfileEmail(typeof data.email === 'string' ? data.email : trimmed)
      if (data.emailSource === 'profile' || data.emailSource === 'env' || data.emailSource === 'none') {
        setProfileEmailSource(data.emailSource)
      }
      if (typeof data.emailLocked === 'boolean') setProfileEmailLocked(data.emailLocked)
      setProfileEmailPassword('')
      setProfileSuccess(clear ? 'Saved login email removed.' : 'Login email updated for Email OTP sign-in.')
    } catch {
      setProfileError('Network error while updating login email.')
    } finally {
      setProfileBusy(false)
    }
  }

  const saveDisplayName = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!user || profileBusy) return
    const trimmed = profileDisplayName.trim()
    if (!trimmed) {
      setProfileError('Display name cannot be empty.')
      setProfileSuccess('')
      return
    }
    if (trimmed.length > 32) {
      setProfileError('Display name must be 32 characters or fewer.')
      setProfileSuccess('')
      return
    }
    if (!sessionTokenRef.current || !apiBaseRef.current) {
      setProfileError('Not connected to signaling server yet.')
      setProfileSuccess('')
      return
    }
    setProfileBusy(true)
    setProfileError('')
    setProfileSuccess('')
    try {
      const res = await fetch(`${apiBaseRef.current}/api/profile`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${sessionTokenRef.current}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ displayName: trimmed }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setProfileError(data.error || 'Could not update display name.')
        return
      }
      const nextProfiles = extractProfileNames(data.profiles)
      if (nextProfiles) setProfiles(nextProfiles)
      if (data.persisted === 'drive' || data.persisted === 'session') setProfilePersistence(data.persisted)
      setProfileDisplayName(data.displayName || trimmed)
      setProfileSuccess('Display name updated.')
    } catch {
      setProfileError('Network error while updating display name.')
    } finally {
      setProfileBusy(false)
    }
  }

  const saveNewPassword = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!user || profileBusy) return
    if (!currentPasswordInput) {
      setProfileError('Enter your current password.')
      setProfileSuccess('')
      return
    }
    if (newPasswordInput.length < 6) {
      setProfileError('New password must be at least 6 characters.')
      setProfileSuccess('')
      return
    }
    if (newPasswordInput !== confirmPasswordInput) {
      setProfileError('New password and confirmation do not match.')
      setProfileSuccess('')
      return
    }
    if (!sessionTokenRef.current || !apiBaseRef.current) {
      setProfileError('Not connected to signaling server yet.')
      setProfileSuccess('')
      return
    }
    setProfileBusy(true)
    setProfileError('')
    setProfileSuccess('')
    try {
      const res = await fetch(`${apiBaseRef.current}/api/profile`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${sessionTokenRef.current}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          currentPassword: currentPasswordInput,
          newPassword: newPasswordInput,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setProfileError(data.error || 'Could not update password.')
        return
      }
      if (typeof data.token === 'string' && data.token) {
        sessionTokenRef.current = data.token
        saveSession({ username: user.username, role: user.role, token: data.token })
      }
      if (data.persisted === 'drive' || data.persisted === 'session') setProfilePersistence(data.persisted)
      setCurrentPasswordInput('')
      setNewPasswordInput('')
      setConfirmPasswordInput('')
      setProfileSuccess('Password updated. Other logged-in devices will need to sign in again.')
    } catch {
      setProfileError('Network error while updating password.')
    } finally {
      setProfileBusy(false)
    }
  }

  const handleLogout = (allDevices = false, options?: { skipServer?: boolean; notice?: string }) => {
    setShowLogoutModal(false)
    if (callActive || peerRef.current) {
      endCallRef.current(true, 'Call ended')
    }
    const oldSocket = signalingRef.current
    signalingRef.current = null
    const activeToken = sessionTokenRef.current
    const activeApiBase = apiBaseRef.current
    if (!options?.skipServer) {
      if (allDevices && activeToken && activeApiBase) {
        fetch(`${activeApiBase}/api/sessions/logout-all`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${activeToken}` },
        }).catch(() => undefined)
      } else if (oldSocket?.readyState === WebSocket.OPEN) {
        oldSocket.send(JSON.stringify({ type: 'logout', ...(allDevices ? { allDevices: true } : {}) }))
      }
    }
    clearSession()
    sessionTokenRef.current = ''
    passwordRef.current = ''
    keyRef.current = null
    localKeyRef.current = null
    storageKeyRef.current = null
    driveEnabledRef.current = false
    setDriveEnabled(false)
    uploadAbortsRef.current.forEach(abort => abort())
    uploadAbortsRef.current.clear()
    downloadingMediaRef.current.clear()
    partnerKeyFingerprintRef.current = ''
    setSafetyCode('')
    setShowSafetyCode(false)
    partnerOnlineRef.current = false
    setPartnerMeta(prev => ({ ...prev, online: false }))
    pendingMessagesRef.current = []
    retriedDecryptIdsRef.current.clear()
    sessionKeyPairRef.current = null
    pendingOfferRef.current = null
    activeCallIdRef.current = null
    pendingIceRef.current = []
    oldSocket?.close()
    setMessages([])
    setDraft('')
    setShowEmoji(false)
    setShowScheduled(false)
    setScheduledItems([])
    setShowWatch(false)
    setShowCameraModal(false)
    setShowCallLogs(false)
    setCallLogs([])
    setCallLogsError('')
    setWatchDriveVideos([])
    setWatchDriveUploadPct(null)
    setWatchDriveError('')
    setActiveSessions([])
    setCurrentSocketId('')
    setTabUnreadCount(0)
    streamTokenCacheRef.current.clear()
    fetchingStreamTokenRef.current.clear()
    setScheduledError('')
    scheduledTextCacheRef.current.clear()
    setShowMediaMenu(false)
    setIsDraggingFiles(false)
    setPartnerTyping(false)
    setReplyTarget(null)
    setEditingMessageId(null)
    setReactionPickerId(null)
    setShowSearch(false)
    setSearchQuery('')
    setShowGallery(false)
    setIsLocked(false)
    incomingFilesRef.current.clear()
    cancelledTransfersRef.current.clear()
    Object.values(mediaUrlsRef.current).forEach(url => URL.revokeObjectURL(url))
    mediaUrlsRef.current = {}
    setMediaUrls({})
    setShowDeviceSettings(false)
    setShowProfileSettings(false)
    setProfileError('')
    setProfileSuccess('')
    setCurrentPasswordInput('')
    setNewPasswordInput('')
    setConfirmPasswordInput('')
    setDeliveryError('')
    setAuthError(options?.notice || '')
    setSigningIn(false)
    setLoginMode('password')
    setOtpStep('email')
    setOtpEmail('')
    setOtpCode('')
    setOtpNotice('')
    setOtpCooldown(0)
    setProfileEmail('')
    setProfileEmailSource('none')
    setProfileEmailLocked(false)
    setProfileEmailPassword('')
    setPendingLogin(null)
    setUsername('')
    setPassword('')
    setConnectionStatus('Local session')
    setUser(null)
  }

  const sendMessage = async () => {
    const text = draft.trim()
    if (!text || !user) return
    setDeliveryError('')
    const usePassphrase = Boolean(vaultPassphraseKeyRef.current)
    const useVault = !usePassphrase && driveEnabledRef.current && Boolean(storageKeyRef.current)
    const key = usePassphrase ? vaultPassphraseKeyRef.current : useVault ? storageKeyRef.current : keyRef.current
    const activeEncScheme = usePassphrase ? 'passphrase' : useVault ? 'vault' : 'ecdh'
    if (!key || signalingRef.current?.readyState !== WebSocket.OPEN) {
      if (editingMessageId) {
        setDeliveryError('Reconnect to edit this message.')
        return
      }
      // Queue into offline outbox so it sends automatically when reconnected
      const sentAt = Date.now()
      const ttl = disappearingMsRef.current
      const expiresAt = ttl > 0 ? sentAt + ttl : undefined
      const currentReply = replyTarget ?? undefined
      const id = crypto.randomUUID()
      const time = new Date(sentAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      const pendingMsg: Message = {
        id,
        sender: user.username,
        senderId: user.username,
        text,
        time,
        sentAt,
        encrypted: false,
        status: 'pending',
        ...(currentReply ? { replyTo: currentReply } : {}),
        ...(expiresAt ? { expiresAt } : {}),
      }
      pendingOutboxRef.current.push({ id, text, sentAt, time, replyTo: currentReply, expiresAt })
      setMessages(current => [...current, pendingMsg])
      if (localKeyRef.current) {
        encryptText(text, localKeyRef.current)
          .then(lp => saveMessage({ ...pendingMsg, text: 'Encrypted message', localCipher: lp.cipher, localIv: lp.iv }))
          .catch(() => saveMessage({ ...pendingMsg, text: 'Encrypted message' }))
      } else {
        saveMessage({ ...pendingMsg, text: 'Encrypted message' }).catch(() => undefined)
      }
      setReplyTarget(null)
      setDraft('')
      setDeliveryError('Offline — queued and will send automatically when reconnected.')
      return
    }
    if (editingMessageId) {
      try {
        const payload = await encryptText(text, key)
        const editedAt = Date.now()
        setMessages(current => current.map(item => {
          if (item.id !== editingMessageId || item.sender !== user.username) return item
          const updated: Message = { ...item, text, cipher: payload.cipher, iv: payload.iv, editedAt }
          if (localKeyRef.current) {
            encryptText(text, localKeyRef.current)
              .then(lp => saveMessage({ ...updated, text: 'Encrypted message', localCipher: lp.cipher, localIv: lp.iv }))
              .catch(() => saveMessage({ ...updated, text: 'Encrypted message' }))
          } else {
            saveMessage({ ...updated, text: 'Encrypted message' }).catch(() => undefined)
          }
          return updated
        }))
        signalingRef.current.send(JSON.stringify({
          type: 'message_edit',
          id: editingMessageId,
          to: partnerOfUser(user.username),
          payload,
          encScheme: activeEncScheme,
          editedAt,
        }))
        setEditingMessageId(null)
        setDraft('')
      } catch {
        setDeliveryError('Could not edit message.')
      }
      return
    }
    try {
      const payload = await encryptText(text, key)
      const sentAt = Date.now()
      const ttl = disappearingMsRef.current
      const expiresAt = ttl > 0 ? sentAt + ttl : undefined
      const currentReply = replyTarget ?? undefined
      const message: Message = {
        id: crypto.randomUUID(),
        sender: user.username,
        senderId: user.username,
        text: 'Encrypted message',
        time: new Date(sentAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        sentAt,
        encrypted: true,
        cipher: payload.cipher,
        iv: payload.iv,
        status: 'sending',
        driveStored: useVault || usePassphrase,
        ...(currentReply ? { replyTo: currentReply } : {}),
        ...(expiresAt ? { expiresAt } : {}),
      }
      setMessages(current => [...current, { ...message, text }])
      if (localKeyRef.current) {
        try {
          const localPayload = await encryptText(text, localKeyRef.current)
          await saveMessage({ ...message, text: 'Encrypted message', localCipher: localPayload.cipher, localIv: localPayload.iv })
        } catch {
          await saveMessage({ ...message, text: 'Encrypted message' })
        }
      } else {
        await saveMessage({ ...message, text: 'Encrypted message' })
      }
      signalingRef.current.send(JSON.stringify({
        type: 'message',
        id: message.id,
        to: partnerOfUser(user.username),
        payload,
        encScheme: activeEncScheme,
        time: message.time,
        sentAt,
        ...(currentReply ? { replyTo: currentReply } : {}),
        ...(expiresAt ? { expiresAt } : {}),
      }))
      signalingRef.current.send(JSON.stringify({ type: 'typing', to: partnerOfUser(user.username), active: false }))
      setReplyTarget(null)
      setDraft('')
    } catch {
      setDeliveryError('Message encryption or delivery failed.')
    }
  }

  const sendDirectText = async (text: string) => {
    if (!text || !user) return
    setDeliveryError('')
    const usePassphrase = Boolean(vaultPassphraseKeyRef.current)
    const useVault = !usePassphrase && driveEnabledRef.current && Boolean(storageKeyRef.current)
    const key = usePassphrase ? vaultPassphraseKeyRef.current : useVault ? storageKeyRef.current : keyRef.current
    const activeEncScheme = usePassphrase ? 'passphrase' : useVault ? 'vault' : 'ecdh'
    if (!key || signalingRef.current?.readyState !== WebSocket.OPEN) {
      const sentAt = Date.now()
      const id = crypto.randomUUID()
      const time = new Date(sentAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      const pendingMsg: Message = { id, sender: user.username, senderId: user.username, text, time, sentAt, encrypted: false, status: 'pending' }
      pendingOutboxRef.current.push({ id, text, sentAt, time })
      setMessages(current => [...current, pendingMsg])
      if (localKeyRef.current) {
        encryptText(text, localKeyRef.current)
          .then(lp => saveMessage({ ...pendingMsg, text: 'Encrypted message', localCipher: lp.cipher, localIv: lp.iv }))
          .catch(() => saveMessage({ ...pendingMsg, text: 'Encrypted message' }))
      } else {
        saveMessage({ ...pendingMsg, text: 'Encrypted message' }).catch(() => undefined)
      }
      return
    }
    try {
      const payload = await encryptText(text, key)
      const sentAt = Date.now()
      const message: Message = {
        id: crypto.randomUUID(),
        sender: user.username,
        senderId: user.username,
        text,
        time: new Date(sentAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        sentAt,
        encrypted: true,
        cipher: payload.cipher,
        iv: payload.iv,
        status: 'sending',
        driveStored: useVault || usePassphrase,
      }
      setMessages(current => [...current, message])
      if (localKeyRef.current) {
        try {
          const lp = await encryptText(text, localKeyRef.current)
          await saveMessage({ ...message, text: 'Encrypted message', localCipher: lp.cipher, localIv: lp.iv })
        } catch {
          await saveMessage({ ...message, text: 'Encrypted message' })
        }
      } else {
        await saveMessage({ ...message, text: 'Encrypted message' })
      }
      signalingRef.current.send(JSON.stringify({ type: 'message', id: message.id, to: partnerOfUser(user.username), payload, encScheme: activeEncScheme, time: message.time, sentAt }))
    } catch { /* ignore */ }
  }

  const handleCreatePoll = (question: string, options: string[]) => {
    sendDirectText(encodePollMessage(question, options))
  }

  const refreshScheduledList = async () => {
    if (!apiBaseRef.current || !sessionTokenRef.current) return
    try {
      const res = await fetch(`${apiBaseRef.current}/api/scheduled`, {
        headers: { Authorization: `Bearer ${sessionTokenRef.current}` },
      })
      if (!res.ok) return
      const data = await res.json() as { items?: any[] }
      if (!Array.isArray(data.items)) return
      const decoded: ScheduledItemView[] = []
      for (const rec of data.items) {
        if (!rec?.id) continue
        let text = scheduledTextCacheRef.current.get(rec.id) || ''
        if (!text && rec.payload?.cipher && rec.payload?.iv) {
          const decKey = rec.encScheme === 'passphrase'
            ? vaultPassphraseKeyRef.current
            : rec.encScheme === 'vault'
              ? storageKeyRef.current
              : keyRef.current
          if (decKey) {
            try { text = await decryptText(rec.payload.cipher, rec.payload.iv, decKey) } catch { text = '' }
          }
        }
        decoded.push({
          id: rec.id,
          text: text || '(Encrypted scheduled message)',
          sendAt: Number(rec.sendAt) || Date.now(),
          createdAt: Number(rec.createdAt) || undefined,
        })
      }
      setScheduledItems(decoded)
    } catch { /* ignore */ }
  }

  const handleScheduleMessage = async (text: string, sendAt: number): Promise<boolean> => {
    if (!user || !apiBaseRef.current || !sessionTokenRef.current) {
      setScheduledError('Not connected to server yet.')
      return false
    }
    const usePassphrase = Boolean(vaultPassphraseKeyRef.current)
    const useVault = !usePassphrase && driveEnabledRef.current && Boolean(storageKeyRef.current)
    const key = usePassphrase ? vaultPassphraseKeyRef.current : useVault ? storageKeyRef.current : keyRef.current
    const activeEncScheme = usePassphrase ? 'passphrase' : useVault ? 'vault' : 'ecdh'
    if (!key) {
      setScheduledError('Encryption key is not ready yet.')
      return false
    }
    setScheduledBusy(true)
    setScheduledError('')
    try {
      const id = crypto.randomUUID()
      const payload = await encryptText(text, key)
      const displayTime = new Date(sendAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      const ttl = disappearingMsRef.current
      const expiresAt = ttl > 0 ? sendAt + ttl : undefined
      const res = await fetch(`${apiBaseRef.current}/api/scheduled`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${sessionTokenRef.current}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          id,
          payload,
          encScheme: activeEncScheme,
          sendAt,
          displayTime,
          ...(expiresAt ? { expiresAt } : {}),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setScheduledError(data.error || 'Could not schedule message.')
        return false
      }
      scheduledTextCacheRef.current.set(id, text)
      setScheduledItems(prev => [...prev.filter(x => x.id !== id), { id, text, sendAt, createdAt: Date.now() }].sort((a, b) => a.sendAt - b.sendAt))
      if (draft.trim() === text.trim()) {
        setDraft('')
        if (composerRef.current) composerRef.current.style.height = '42px'
      }
      return true
    } catch {
      setScheduledError('Network error while scheduling message.')
      return false
    } finally {
      setScheduledBusy(false)
    }
  }

  const handleUpdateScheduled = async (id: string, text: string, sendAt: number): Promise<boolean> => {
    if (!user || !apiBaseRef.current || !sessionTokenRef.current) {
      setScheduledError('Not connected to server yet.')
      return false
    }
    const usePassphrase = Boolean(vaultPassphraseKeyRef.current)
    const useVault = !usePassphrase && driveEnabledRef.current && Boolean(storageKeyRef.current)
    const key = usePassphrase ? vaultPassphraseKeyRef.current : useVault ? storageKeyRef.current : keyRef.current
    const activeEncScheme = usePassphrase ? 'passphrase' : useVault ? 'vault' : 'ecdh'
    if (!key) {
      setScheduledError('Encryption key is not ready yet.')
      return false
    }
    setScheduledBusy(true)
    setScheduledError('')
    try {
      const payload = await encryptText(text, key)
      const displayTime = new Date(sendAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      const ttl = disappearingMsRef.current
      const expiresAt = ttl > 0 ? sendAt + ttl : undefined
      const res = await fetch(`${apiBaseRef.current}/api/scheduled/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${sessionTokenRef.current}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          payload,
          encScheme: activeEncScheme,
          sendAt,
          displayTime,
          ...(expiresAt ? { expiresAt } : {}),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setScheduledError(data.error || 'Could not update scheduled message.')
        return false
      }
      scheduledTextCacheRef.current.set(id, text)
      setScheduledItems(prev => prev.map(x => x.id === id ? { ...x, text, sendAt } : x).sort((a, b) => a.sendAt - b.sendAt))
      return true
    } catch {
      setScheduledError('Network error while updating scheduled message.')
      return false
    } finally {
      setScheduledBusy(false)
    }
  }

  const handleSendScheduledNow = async (id: string) => {
    if (!apiBaseRef.current || !sessionTokenRef.current) return
    try {
      await fetch(`${apiBaseRef.current}/api/scheduled/${encodeURIComponent(id)}/send-now`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${sessionTokenRef.current}` },
      })
    } catch {
      setScheduledError('Could not send scheduled message now.')
    }
  }

  const handleDeleteScheduled = async (id: string) => {
    if (!apiBaseRef.current || !sessionTokenRef.current) return
    scheduledTextCacheRef.current.delete(id)
    setScheduledItems(prev => prev.filter(x => x.id !== id))
    try {
      await fetch(`${apiBaseRef.current}/api/scheduled/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${sessionTokenRef.current}` },
      })
    } catch {
      setScheduledError('Could not cancel scheduled message.')
    }
  }

  const handlePollVote = (messageId: string, optionIndex: number) => {
    if (!user) return
    setMessages(current => current.map(item => {
      if (item.id !== messageId) return item
      const parsed = parsePollMessage(item.text)
      if (!parsed) return item
      const nextVotes: Record<string, string[]> = {}
      Object.entries(parsed.votes).forEach(([k, list]) => { nextVotes[k] = list.filter(u => u !== user.username) })
      const key = String(optionIndex)
      nextVotes[key] = [...(nextVotes[key] || []), user.username]
      const updated = { ...item, text: `__PV_POLL__:${JSON.stringify({ kind: 'poll', question: parsed.question, options: parsed.options, votes: nextVotes })}` }
      saveMessage(updated).catch(() => undefined)
      return updated
    }))
    if (signalingRef.current?.readyState === WebSocket.OPEN) {
      signalingRef.current.send(JSON.stringify({ type: 'poll_vote', id: messageId, optionIndex }))
    }
  }

  const handleWatchReact = (emoji: string) => {
    const id = crypto.randomUUID()
    setWatchReactions(prev => [...prev.slice(-12), { id, emoji }])
    window.setTimeout(() => setWatchReactions(prev => prev.filter(r => r.id !== id)), 2400)
    if (user && signalingRef.current?.readyState === WebSocket.OPEN) {
      signalingRef.current.send(JSON.stringify({ type: 'watch_react', to: partnerOfUser(user.username), emoji }))
    }
  }

  const handleAddPlaylistTrack = (title: string, url: string) => {
    if (!user) return
    const cur = space.playlist || []
    const nextItem: PlaylistItem = { id: crypto.randomUUID(), title, url, addedBy: user.username }
    const nextSpace: SharedSpace = { ...space, playlist: [...cur, nextItem] }
    setSpace(nextSpace)
    saveSharedSpace(nextSpace).catch(() => undefined)
  }

  const handleRemovePlaylistTrack = (id: string) => {
    const nextSpace: SharedSpace = { ...space, playlist: (space.playlist || []).filter(p => p.id !== id) }
    setSpace(nextSpace)
    saveSharedSpace(nextSpace).catch(() => undefined)
  }

  const handleLiveStroke = (stroke: Omit<LiveStrokeEvent, 'seq'>) => {
    if (user && signalingRef.current?.readyState === WebSocket.OPEN) {
      signalingRef.current.send(JSON.stringify({ type: 'doodle_stroke', to: partnerOfUser(user.username), stroke }))
    }
  }

  const updateDisplayPref = (patch: Partial<DisplayPrefs>) => {
    const next: DisplayPrefs = { ...displayPrefs, ...patch }
    setDisplayPrefs(next)
    saveDisplayPrefs(next)
    applyDisplayPrefs(next)
    if (patch.themeMode !== undefined) {
      setTheme(resolveEffectiveTheme(patch.themeMode))
    }
  }

  const handleDraftChange = (value: string) => {
    setDraft(value)
    if (composerRef.current) {
      composerRef.current.style.height = '42px'
      composerRef.current.style.height = `${Math.min(120, Math.max(42, composerRef.current.scrollHeight))}px`
    }
    if (!user || signalingRef.current?.readyState !== WebSocket.OPEN) return
    const now = Date.now()
    if (value.trim() && now - lastTypingSentRef.current > 1800) {
      lastTypingSentRef.current = now
      signalingRef.current.send(JSON.stringify({ type: 'typing', to: partnerOfUser(user.username), active: true }))
    } else if (!value.trim()) {
      signalingRef.current.send(JSON.stringify({ type: 'typing', to: partnerOfUser(user.username), active: false }))
    }
  }

  const toggleReaction = (messageId: string, emoji: string) => {
    if (!user) return
    const existing = messages.find(m => m.id === messageId)
    if (!existing) return
    const currentList = existing.reactions?.[emoji] ?? []
    const action: 'add' | 'remove' = currentList.includes(user.username) ? 'remove' : 'add'
    setMessages(current => current.map(item => {
      if (item.id !== messageId) return item
      const nextReactions: ReactionMap = { ...(item.reactions ?? {}) }
      const usersSet = new Set(nextReactions[emoji] ?? [])
      if (action === 'remove') usersSet.delete(user.username)
      else usersSet.add(user.username)
      if (usersSet.size === 0) delete nextReactions[emoji]
      else nextReactions[emoji] = Array.from(usersSet)
      const updated = { ...item, reactions: nextReactions }
      saveMessage({ ...updated, text: updated.fileMeta ? updated.text : (updated.localCipher ? 'Encrypted message' : updated.text) }).catch(() => undefined)
      return updated
    }))
    if (signalingRef.current?.readyState === WebSocket.OPEN) {
      signalingRef.current.send(JSON.stringify({ type: 'message_reaction', to: partnerOfUser(user.username), id: messageId, emoji, action }))
    }
    setReactionPickerId(null)
  }

  const startEditMessage = (message: Message) => {
    if (message.fileMeta || message.deleted || message.sender !== user?.username) return
    setReplyTarget(null)
    setEditingMessageId(message.id)
    setDraft(message.text)
    setReactionPickerId(null)
  }

  const deleteOwnMessage = (message: Message) => {
    if (!user || message.sender !== user.username || message.deleted) return
    setMessages(current => current.map(item => {
      if (item.id !== message.id) return item
      const updated: Message = { ...item, deleted: true, text: '', fileMeta: undefined, cipher: undefined, iv: undefined, localCipher: undefined, localIv: undefined }
      saveMessage(updated).catch(() => undefined)
      return updated
    }))
    if (signalingRef.current?.readyState === WebSocket.OPEN) {
      signalingRef.current.send(JSON.stringify({ type: 'message_delete', to: partnerOfUser(user.username), id: message.id }))
    }
    if (editingMessageId === message.id) {
      setEditingMessageId(null)
      setDraft('')
    }
  }

  const togglePinMessage = (message: Message) => {
    if (!user || message.deleted) return
    const nextPinned: PinnedMessageRef | null = pinnedMessage?.id === message.id
      ? null
      : {
          id: message.id,
          sender: message.sender,
          preview: message.fileMeta ? message.fileMeta.name : message.text.slice(0, 120),
          isMedia: Boolean(message.fileMeta),
          pinnedAt: Date.now(),
        }
    setPinnedMessage(nextPinned)
    if (signalingRef.current?.readyState === WebSocket.OPEN) {
      signalingRef.current.send(JSON.stringify({ type: 'message_pin', pinnedMessage: nextPinned }))
    }
  }

  const deleteMediaFromDrive = async (id: string) => {
    if (!sessionTokenRef.current || !apiBaseRef.current) return
    try {
      if (driveEnabled) {
        await fetch(`${apiBaseRef.current}/api/media/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${sessionTokenRef.current}` },
        })
      }
      setMessages(current => current.map(item => item.id === id ? { ...item, deleted: true, text: '', fileMeta: undefined } : item))
      if (mediaUrlsRef.current[id]) {
        URL.revokeObjectURL(mediaUrlsRef.current[id])
        const next = { ...mediaUrlsRef.current }
        delete next[id]
        mediaUrlsRef.current = next
        setMediaUrls(next)
      }
      if (driveEnabled) {
        fetch(`${apiBaseRef.current}/api/drive/quota`, { headers: { Authorization: `Bearer ${sessionTokenRef.current}` } })
          .then(r => r.ok ? r.json() : null)
          .then(d => { if (d?.quota) setDriveQuota(d.quota) })
          .catch(() => undefined)
      }
    } catch {
      setDeliveryError('Could not delete media from Drive.')
    }
  }

  const saveSharedSpace = async (nextSpace: SharedSpace) => {
    if (!sessionTokenRef.current || !apiBaseRef.current) return
    setSpaceSaving(true)
    try {
      const res = await fetch(`${apiBaseRef.current}/api/space`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${sessionTokenRef.current}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(nextSpace),
      })
      if (res.ok) {
        const data = await res.json()
        if (data.space) setSpace(data.space)
      }
    } finally {
      setSpaceSaving(false)
    }
  }

  const toggleManualPip = async () => {
    const videoEl = remoteVideo.current as (HTMLVideoElement & { requestPictureInPicture?: () => Promise<unknown> }) | null
    if (!videoEl?.requestPictureInPicture) return
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture()
      else await videoEl.requestPictureInPicture()
    } catch { /* PiP unavailable */ }
  }

  const saveCustomVaultPassphrase = async () => {
    const trimmed = vaultPassphraseDraft.trim()
    if (trimmed.length < 6) {
      setProfileError('Vault passphrase must be at least 6 characters.')
      return
    }
    const key = await deriveVaultPassphraseKey(trimmed)
    vaultPassphraseKeyRef.current = key
    saveVaultPassphrase(trimmed)
    setVaultPassphraseActive(true)
    setVaultPassphraseDraft('')
    setProfileSuccess('Zero-knowledge vault passphrase active in memory for this tab only.')
  }

  const clearCustomVaultPassphrase = () => {
    vaultPassphraseKeyRef.current = null
    saveVaultPassphrase('')
    setVaultPassphraseActive(false)
    setProfileSuccess('Switched back to automatic encryption.')
  }

  const resolveWatchUrl = (url: string) => {
    void streamTokenVersion
    if (!url.startsWith('watch_drive:')) return url
    const fileId = url.slice('watch_drive:'.length)
    if (!fileId || !apiBaseRef.current || !sessionTokenRef.current) return ''
    const cachedEntry = streamTokenCacheRef.current.get(fileId)
    const fallbackTok = watchDriveVideos.find(v => v.id === fileId)?.streamToken
    const isFresh = cachedEntry && (Date.now() - cachedEntry.fetchedAt < 90 * 60 * 1000)
    const cached = isFresh ? cachedEntry.token : (!cachedEntry ? fallbackTok : '')
    if (cached) {
      return `${apiBaseRef.current}/api/watch/stream/${encodeURIComponent(fileId)}?token=${encodeURIComponent(cached)}`
    }
    if (!fetchingStreamTokenRef.current.has(fileId)) {
      fetchingStreamTokenRef.current.add(fileId)
      fetch(`${apiBaseRef.current}/api/watch/stream-token/${encodeURIComponent(fileId)}`, {
        headers: { Authorization: `Bearer ${sessionTokenRef.current}` },
      })
        .then(r => r.ok ? r.json() : null)
        .then(d => {
          if (d?.streamToken) {
            streamTokenCacheRef.current.set(fileId, { token: d.streamToken, fetchedAt: Date.now() })
            setStreamTokenVersion(v => v + 1)
          }
        })
        .catch(() => undefined)
        .finally(() => fetchingStreamTokenRef.current.delete(fileId))
    }
    return ''
  }

  const refreshWatchVideos = async () => {
    if (!apiBaseRef.current || !sessionTokenRef.current) return
    setWatchDriveLoading(true)
    setWatchDriveError('')
    try {
      const res = await fetch(`${apiBaseRef.current}/api/watch/videos`, {
        headers: { Authorization: `Bearer ${sessionTokenRef.current}` },
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || 'Could not load Watch_Together videos')
      const list = Array.isArray(data?.videos) ? data.videos : []
      for (const v of list) {
        if (v?.id && v?.streamToken) streamTokenCacheRef.current.set(v.id, { token: v.streamToken, fetchedAt: Date.now() })
      }
      setWatchDriveVideos(list)
    } catch (err) {
      setWatchDriveError(err instanceof Error ? err.message : 'Could not load Watch_Together videos')
    } finally {
      setWatchDriveLoading(false)
    }
  }

  const uploadWatchVideo = (file: File) => {
    if (!apiBaseRef.current || !sessionTokenRef.current) return
    setWatchDriveError('')
    setWatchDriveUploadPct(0)
    const mimeType = file.type || 'video/mp4'
    const endpoint = `${apiBaseRef.current}/api/watch/upload?name=${encodeURIComponent(file.name)}&mimeType=${encodeURIComponent(mimeType)}`
    const xhr = new XMLHttpRequest()
    xhr.open('POST', endpoint)
    xhr.setRequestHeader('Authorization', `Bearer ${sessionTokenRef.current}`)
    xhr.setRequestHeader('Content-Type', mimeType)
    xhr.upload.onprogress = ev => {
      if (ev.lengthComputable && ev.total > 0) {
        setWatchDriveUploadPct(Math.round((ev.loaded / ev.total) * 100))
      }
    }
    xhr.onload = () => {
      setWatchDriveUploadPct(null)
      let parsed: any = null
      try { parsed = JSON.parse(xhr.responseText || '{}') } catch { /* ignore */ }
      if (xhr.status >= 200 && xhr.status < 300 && parsed?.video) {
        if (parsed.video.id && parsed.video.streamToken) {
          streamTokenCacheRef.current.set(parsed.video.id, { token: parsed.video.streamToken, fetchedAt: Date.now() })
        }
        setWatchDriveVideos(prev => [parsed.video, ...prev.filter(v => v.id !== parsed.video.id)])
      } else {
        setWatchDriveError(parsed?.error || `Upload failed (${xhr.status})`)
      }
    }
    xhr.onerror = () => {
      setWatchDriveUploadPct(null)
      setWatchDriveError('Network error while uploading video.')
    }
    xhr.send(file)
  }

  const deleteWatchVideo = async (fileId: string) => {
    if (!apiBaseRef.current || !sessionTokenRef.current) return
    setWatchDriveError('')
    try {
      const res = await fetch(`${apiBaseRef.current}/api/watch/videos/${encodeURIComponent(fileId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${sessionTokenRef.current}` },
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || 'Could not delete video')
      setWatchDriveVideos(prev => prev.filter(v => v.id !== fileId))
      if (watchState.url === `watch_drive:${fileId}`) {
        handleWatchSync('load', { url: '', time: 0 })
      }
    } catch (err) {
      setWatchDriveError(err instanceof Error ? err.message : 'Could not delete video')
    }
  }

  const refreshCallLogs = async () => {
    if (!apiBaseRef.current || !sessionTokenRef.current) return
    setCallLogsLoading(true)
    setCallLogsError('')
    try {
      const res = await fetch(`${apiBaseRef.current}/api/call-logs`, {
        headers: { Authorization: `Bearer ${sessionTokenRef.current}` },
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || 'Could not load call history')
      setCallLogs(Array.isArray(data?.logs) ? data.logs : [])
    } catch (err) {
      setCallLogsError(err instanceof Error ? err.message : 'Could not load call history')
    } finally {
      setCallLogsLoading(false)
    }
  }

  const openCallLogsModal = () => {
    const now = Date.now()
    setLastSeenCallLogTs(now)
    try { localStorage.setItem('pengiverse-calllog-seen-ts', String(now)) } catch { /* ignore */ }
    setShowCallLogs(true)
    refreshCallLogs()
  }

  const deleteCallLogEntry = async (id: string) => {
    if (!apiBaseRef.current || !sessionTokenRef.current) return
    setCallLogs(prev => prev.filter(x => x.id !== id))
    try {
      await fetch(`${apiBaseRef.current}/api/call-logs/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${sessionTokenRef.current}` },
      })
    } catch { /* ignore */ }
  }

  const clearAllCallLogs = async () => {
    if (!apiBaseRef.current || !sessionTokenRef.current) return
    setCallLogs([])
    try {
      await fetch(`${apiBaseRef.current}/api/call-logs`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${sessionTokenRef.current}` },
      })
    } catch { /* ignore */ }
  }

  const unseenMissedCallCount = user
    ? callLogs.filter(x => x.callee === user.username && (x.status === 'missed' || x.status === 'cancelled' || x.status === 'busy') && (x.startedAt || 0) > lastSeenCallLogTs).length
    : 0

  const handleWatchSync = (action: 'load' | 'play' | 'pause' | 'seek', payload: { url?: string; time?: number }) => {
    setWatchState(prev => ({
      url: payload.url !== undefined ? payload.url : prev.url,
      playing: action === 'play' ? true : action === 'pause' ? false : action === 'load' ? false : prev.playing,
      time: payload.time !== undefined ? payload.time : prev.time,
      seq: prev.seq + 1,
    }))
    if (user && signalingRef.current?.readyState === WebSocket.OPEN) {
      signalingRef.current.send(JSON.stringify({ type: 'watch_sync', to: partnerOfUser(user.username), action, ...payload }))
    }
  }

  const toggleStarMessage = (message: Message) => {
    if (!user || message.deleted) return
    const starred = !message.starred
    setMessages(current => current.map(item => {
      if (item.id !== message.id) return item
      const updated = { ...item, starred }
      saveMessage({ ...updated, text: updated.fileMeta ? updated.text : (updated.localCipher ? 'Encrypted message' : updated.text) }).catch(() => undefined)
      return updated
    }))
    if (signalingRef.current?.readyState === WebSocket.OPEN) {
      signalingRef.current.send(JSON.stringify({ type: 'message_star', to: partnerOfUser(user.username), id: message.id, starred }))
    }
  }

  const copyMessageText = async (message: Message) => {
    if (message.deleted || !message.text) return
    try {
      await navigator.clipboard.writeText(message.text)
      setCopiedId(message.id)
      window.setTimeout(() => setCopiedId(curr => curr === message.id ? null : curr), 1200)
    } catch { /* clipboard unavailable */ }
  }

  const saveMood = (nextMood: UserMood) => {
    if (!user) return
    setMoods(prev => ({ ...prev, [user.username]: nextMood }))
    if (signalingRef.current?.readyState === WebSocket.OPEN) {
      signalingRef.current.send(JSON.stringify({ type: 'mood_update', mood: nextMood }))
    }
  }

  const saveBlobAsSticker = async (blob: Blob, name = 'Sticker') => {
    try {
      const compressed = await compressImageToBlob(blob, { maxDim: 220, quality: 0.78, mimeType: 'image/webp' })
      const dataUrl = await blobToDataUrl(compressed)
      const next: StickerItem[] = [{ id: crypto.randomUUID(), name, dataUrl, createdAt: Date.now() }, ...stickers].slice(0, 24)
      setStickers(next)
      saveStickers(next)
      setDeliveryError('')
      setProfileSuccess('Saved as reusable sticker!')
    } catch {
      setDeliveryError('Could not save sticker.')
    }
  }

  const handleCustomWallpaperUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const compressed = await compressImageToBlob(file, { maxDim: 1280, quality: 0.72, mimeType: 'image/jpeg' })
      const dataUrl = await blobToDataUrl(compressed)
      setCustomWallpaper(dataUrl)
      saveCustomWallpaper(dataUrl)
      updatePreference({ wallpaper: 'custom' })
      setProfileSuccess('Custom wallpaper applied.')
    } catch {
      setProfileError('Could not load wallpaper image.')
    }
  }

  const clearCustomWallpaper = () => {
    setCustomWallpaper('')
    saveCustomWallpaper('')
    updatePreference({ wallpaper: 'aurora' })
    setProfileSuccess('Custom wallpaper cleared.')
  }

  const updateAudioPref = async (patch: Partial<AudioPrefs>) => {
    const next = { ...audioPrefs, ...patch }
    setAudioPrefs(next)
    saveAudioPrefs(next)
    const targetAudioTracks = rawAudioStreamRef.current?.getAudioTracks() ?? streamRef.current?.getAudioTracks() ?? []
    if (targetAudioTracks.length && (patch.echoCancellation !== undefined || patch.noiseSuppression !== undefined)) {
      const isNatural = callQualityPrefsRef.current.audioMode === 'natural'
      for (const track of targetAudioTracks) {
        try {
          await track.applyConstraints({
            echoCancellation: next.echoCancellation,
            noiseSuppression: isNatural ? false : next.noiseSuppression,
          })
        } catch { /* unsupported constraint */ }
      }
    }
  }

  const updateCallQualityPref = async (patch: Partial<CallQualityPrefs>) => {
    const next: CallQualityPrefs = { ...callQualityPrefsRef.current, ...patch }
    callQualityPrefsRef.current = next
    setCallQualityPrefs(next)
    saveCallQualityPrefs(next)

    // Live-update real-time Web Audio DSP processor
    voiceEnhancerRef.current?.update(next)

    // Live-update raw microphone constraints when mode or AGC changes
    if (patch.audioMode !== undefined || patch.autoGainControl !== undefined) {
      const rawTracks = rawAudioStreamRef.current?.getAudioTracks() ?? []
      const isNatural = next.audioMode === 'natural'
      for (const track of rawTracks) {
        try {
          await track.applyConstraints({
            echoCancellation: audioPrefs.echoCancellation,
            noiseSuppression: isNatural ? false : audioPrefs.noiseSuppression,
            autoGainControl: isNatural ? false : next.autoGainControl,
          })
        } catch { /* unsupported constraint */ }
      }
      const audioSender = peerRef.current?.getSenders().find(s => s.track?.kind === 'audio')
      if (audioSender) await optimizeAudioSender(audioSender, next.audioMode)
    }

    // Live-update outgoing video sender bitrate & capture mode when quality preset changes
    if (patch.videoPreset !== undefined && peerRef.current && callMode === 'video' && !screenSharing) {
      const videoSender = peerRef.current.getSenders().find(s => s.track?.kind === 'video')
      if (videoSender) {
        await optimizeVideoSender(videoSender, peerRef.current, next.videoPreset, false)
        const track = videoSender.track
        if (track && typeof track.applyConstraints === 'function') {
          try {
            const dims = VIDEO_PROFILES[next.videoPreset]
            await track.applyConstraints({
              width: { ideal: dims.width },
              height: { ideal: dims.height },
              frameRate: { ideal: dims.fps },
            })
          } catch { /* driver declined live resize */ }
        }
      }
    }
  }

  const bumpGameScore = (gameKey: keyof AllGameScores, winnerId: AccountId) => {
    const cur = space.scores || DEFAULT_GAME_SCORES
    const nextScores: AllGameScores = {
      ...cur,
      [gameKey]: {
        ...cur[gameKey],
        [winnerId]: (cur[gameKey]?.[winnerId] || 0) + 1,
      },
    }
    const nextSpace: SharedSpace = { ...space, scores: nextScores }
    setSpace(nextSpace)
    saveSharedSpace(nextSpace).catch(() => undefined)
  }

  const handleGameMove = (index: number) => {
    if (!user) return
    const winner = getWinner(gameState.board)
    if (winner || gameState.turn !== user.username || gameState.board[index]) return
    const mark: 'X' | 'O' = user.username === 'Shyam' ? 'X' : 'O'
    const nextBoard = [...gameState.board]
    nextBoard[index] = mark
    const nextWinner = getWinner(nextBoard)
    const nextScores = { ...gameState.scores }
    if (nextWinner === 'X') {
      nextScores.Shyam += 1
      bumpGameScore('ttt', 'Shyam')
    }
    if (nextWinner === 'O') {
      nextScores.Penguin += 1
      bumpGameScore('ttt', 'Penguin')
    }
    const nextTurn: AccountId = user.username === 'Shyam' ? 'Penguin' : 'Shyam'
    const next: GameState = { board: nextBoard, turn: nextTurn, scores: nextScores }
    setGameState(next)
    if (signalingRef.current?.readyState === WebSocket.OPEN) {
      signalingRef.current.send(JSON.stringify({ type: 'game_event', to: partnerOfUser(user.username), action: 'move', ...next }))
    }
  }

  const handleC4Drop = (col: number) => {
    if (!user) return
    if (getConnect4Winner(c4State.board) || c4State.turn !== user.username) return
    let targetRow = -1
    for (let r = 5; r >= 0; r -= 1) {
      if (!c4State.board[r * 7 + col]) { targetRow = r; break }
    }
    if (targetRow === -1) return
    const nextBoard = [...c4State.board]
    nextBoard[targetRow * 7 + col] = user.username === 'Shyam' ? 'R' : 'Y'
    const w = getConnect4Winner(nextBoard)
    if (w === 'R') bumpGameScore('c4', 'Shyam')
    if (w === 'Y') bumpGameScore('c4', 'Penguin')
    const nextTurn: AccountId = user.username === 'Shyam' ? 'Penguin' : 'Shyam'
    setC4State({ board: nextBoard, turn: nextTurn })
    if (signalingRef.current?.readyState === WebSocket.OPEN) {
      signalingRef.current.send(JSON.stringify({ type: 'game_event', to: partnerOfUser(user.username), action: 'c4', board: nextBoard, turn: nextTurn }))
    }
  }

  const handleC4Reset = () => {
    if (!user) return
    const nextTurn: AccountId = c4State.turn === 'Shyam' ? 'Penguin' : 'Shyam'
    setC4State({ board: Array(42).fill(''), turn: nextTurn })
    if (signalingRef.current?.readyState === WebSocket.OPEN) {
      signalingRef.current.send(JSON.stringify({ type: 'game_event', to: partnerOfUser(user.username), action: 'c4_reset', turn: nextTurn }))
    }
  }

  const handleRpsPick = (choice: Exclude<RpsChoice, ''>) => {
    if (!user || rpsState.roundWinner) return
    const nextChoices = { ...rpsState.choices, [user.username]: choice }
    const rw = getRpsWinner(nextChoices.Shyam, nextChoices.Penguin)
    if (rw === 'Shyam' || rw === 'Penguin') bumpGameScore('rps', rw)
    setRpsState({ choices: nextChoices, roundWinner: rw })
    if (signalingRef.current?.readyState === WebSocket.OPEN) {
      signalingRef.current.send(JSON.stringify({ type: 'game_event', to: partnerOfUser(user.username), action: 'rps', choices: nextChoices }))
    }
  }

  const handleRpsReset = () => {
    if (!user) return
    setRpsState({ choices: { Shyam: '', Penguin: '' }, roundWinner: null })
    if (signalingRef.current?.readyState === WebSocket.OPEN) {
      signalingRef.current.send(JSON.stringify({ type: 'game_event', to: partnerOfUser(user.username), action: 'rps_reset' }))
    }
  }

  const handleMemoryFlip = (index: number) => {
    if (!user || memoryState.turn !== user.username || memoryState.flipped.length >= 2) return
    if (memoryState.flipped.includes(index) || memoryState.matched.includes(index)) return
    const nextFlipped = [...memoryState.flipped, index]
    if (nextFlipped.length === 1) {
      const next: MemoryGameState = { ...memoryState, flipped: nextFlipped }
      setMemoryState(next)
      if (signalingRef.current?.readyState === WebSocket.OPEN) {
        signalingRef.current.send(JSON.stringify({ type: 'game_event', to: partnerOfUser(user.username), action: 'memory', memory: next }))
      }
      return
    }
    const [a, b] = nextFlipped
    if (memoryState.deck[a] === memoryState.deck[b]) {
      const nextMatched = [...memoryState.matched, a, b]
      const nextPairs = { ...memoryState.pairs, [user.username]: memoryState.pairs[user.username] + 1 }
      if (nextMatched.length === memoryState.deck.length) {
        if (nextPairs.Shyam > nextPairs.Penguin) bumpGameScore('memory', 'Shyam')
        else if (nextPairs.Penguin > nextPairs.Shyam) bumpGameScore('memory', 'Penguin')
      }
      const next: MemoryGameState = { ...memoryState, flipped: [], matched: nextMatched, pairs: nextPairs }
      setMemoryState(next)
      if (signalingRef.current?.readyState === WebSocket.OPEN) {
        signalingRef.current.send(JSON.stringify({ type: 'game_event', to: partnerOfUser(user.username), action: 'memory', memory: next }))
      }
    } else {
      const showing: MemoryGameState = { ...memoryState, flipped: nextFlipped }
      setMemoryState(showing)
      if (signalingRef.current?.readyState === WebSocket.OPEN) {
        signalingRef.current.send(JSON.stringify({ type: 'game_event', to: partnerOfUser(user.username), action: 'memory', memory: showing }))
      }
      window.setTimeout(() => {
        const nextTurn: AccountId = user.username === 'Shyam' ? 'Penguin' : 'Shyam'
        const resetFlip: MemoryGameState = { ...showing, flipped: [], turn: nextTurn }
        setMemoryState(resetFlip)
        if (signalingRef.current?.readyState === WebSocket.OPEN) {
          signalingRef.current.send(JSON.stringify({ type: 'game_event', to: partnerOfUser(user.username), action: 'memory', memory: resetFlip }))
        }
      }, 900)
    }
  }

  const handleMemoryReset = () => {
    if (!user) return
    const next: MemoryGameState = { deck: createShuffledMemoryDeck(), flipped: [], matched: [], turn: 'Shyam', pairs: { Shyam: 0, Penguin: 0 } }
    setMemoryState(next)
    if (signalingRef.current?.readyState === WebSocket.OPEN) {
      signalingRef.current.send(JSON.stringify({ type: 'game_event', to: partnerOfUser(user.username), action: 'memory_reset', memory: next }))
    }
  }

  const handleGameReset = () => {
    if (!user) return
    const nextTurn: AccountId = gameState.turn === 'Shyam' ? 'Penguin' : 'Shyam'
    setGameState(prev => ({ board: Array(9).fill(''), turn: nextTurn, scores: prev.scores }))
    if (signalingRef.current?.readyState === WebSocket.OPEN) {
      signalingRef.current.send(JSON.stringify({ type: 'game_event', to: partnerOfUser(user.username), action: 'reset', turn: nextTurn }))
    }
  }

  const handleNextPrompt = () => {
    const nextIdx = (promptIdx + 1) % WOULD_YOU_RATHER_PROMPTS.length
    setPromptIdx(nextIdx)
    if (user && signalingRef.current?.readyState === WebSocket.OPEN) {
      signalingRef.current.send(JSON.stringify({ type: 'game_event', to: partnerOfUser(user.username), action: 'prompt', promptIdx: nextIdx }))
    }
  }

  const handleClearLocalCache = async () => {
    if (!window.confirm('Clear cached messages and media on this device? (Messages synced to Google Drive will reload on reconnect.)')) return
    try {
      Object.values(mediaUrlsRef.current).forEach(url => URL.revokeObjectURL(url))
      mediaUrlsRef.current = {}
      setMediaUrls({})
      setMessages([])
      await new Promise<void>(resolve => {
        const req = indexedDB.deleteDatabase(DB_NAME)
        req.onsuccess = () => resolve()
        req.onerror = () => resolve()
        req.onblocked = () => resolve()
      })
      setProfileSuccess('Local browser cache cleared on this device.')
    } catch {
      setProfileError('Could not clear local cache.')
    }
  }

  const handleRevokeOtherDevices = async () => {
    if (!user || !sessionTokenRef.current || !apiBaseRef.current) return
    try {
      const res = await fetch(`${apiBaseRef.current}/api/sessions/revoke-others`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${sessionTokenRef.current}` },
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setProfileError(data.error || 'Could not sign out other devices.')
        return
      }
      if (data.token) {
        sessionTokenRef.current = data.token
        saveSession({ username: user.username, role: user.role, token: data.token })
      }
      setProfileSuccess('All other devices have been signed out.')
    } catch {
      setProfileError('Network error while revoking other sessions.')
    }
  }

  const handleDownloadFullBackup = async () => {
    if (!sessionTokenRef.current || !apiBaseRef.current) return
    try {
      const res = await fetch(`${apiBaseRef.current}/api/backup`, {
        headers: { Authorization: `Bearer ${sessionTokenRef.current}` },
      })
      if (!res.ok) {
        setProfileError('Could not download backup.')
        return
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `PengiVerse_backup_${new Date().toISOString().slice(0, 10)}.json`
      a.click()
      URL.revokeObjectURL(url)
      setProfileSuccess('Full backup downloaded.')
    } catch {
      setProfileError('Network error while downloading backup.')
    }
  }

  const sendDoodleBlob = async (blob: Blob) => {
    await sendBlobTransfer(blob, { name: `doodle_${Date.now()}.png`, mimeType: 'image/png' })
  }

  const sendPromptToChat = (text: string) => {
    setDraft(text)
    setShowEmoji(false)
    setShowMediaMenu(false)
  }

  const updatePreference = async (patch: Partial<UserPreferences>) => {
    const next = { ...preferences, ...patch }
    setPreferences(next)
    if (sessionTokenRef.current && apiBaseRef.current) {
      fetch(`${apiBaseRef.current}/api/profile`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${sessionTokenRef.current}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ preferences: patch }),
      }).catch(() => undefined)
    }
  }

  const updateDisappearingMode = async (ms: number) => {
    setDisappearingMs(ms)
    if (!sessionTokenRef.current || !apiBaseRef.current) return
    try {
      const res = await fetch(`${apiBaseRef.current}/api/profile`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${sessionTokenRef.current}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ disappearingMs: ms }),
      })
      if (!res.ok) {
        const d = await res.json().catch(() => ({}))
        setProfileError(d.error || 'Could not update disappearing messages.')
      } else {
        setProfileSuccess(ms > 0 ? `New messages disappear after ${formatDisappearingLabel(ms)}.` : 'Disappearing messages turned off.')
      }
    } catch {
      setProfileError('Network error while updating disappearing messages.')
    }
  }

  const handleSavePin = async () => {
    const trimmed = pinDraft.trim()
    if (!/^\d{4,6}$/.test(trimmed)) {
      setProfileError('PIN must be 4 to 6 digits.')
      return
    }
    const pinHash = await hashPin(trimmed)
    const next: LockSettings = { ...lockSettings, enabled: true, pinHash }
    setLockSettings(next)
    saveLockSettings(next)
    setPinDraft('')
    setProfileSuccess('App lock PIN saved on this device.')
  }

  const handleClearPin = () => {
    const next: LockSettings = { enabled: false, idleMinutes: 0, pinHash: '' }
    setLockSettings(next)
    saveLockSettings(next)
    setIsLocked(false)
    setProfileSuccess('App lock PIN cleared.')
  }

  const handleUnlock = async (enteredPin: string) => {
    if (!lockSettings.pinHash) {
      setIsLocked(false)
      setLockError('')
      return
    }
    const enteredHash = await hashPin(enteredPin.trim())
    if (enteredHash === lockSettings.pinHash) {
      setIsLocked(false)
      setLockError('')
    } else {
      setLockError('Incorrect PIN.')
    }
  }

  const jumpToMessage = (id: string) => {
    const el = document.getElementById(`msg-${id}`)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      el.classList.add('message-highlight')
      window.setTimeout(() => el.classList.remove('message-highlight'), 1400)
    }
  }

  const handlePipPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const preview = localPreviewRef.current
    const stage = callStageRef.current
    if (!preview || !stage) return
    const pRect = preview.getBoundingClientRect()
    const sRect = stage.getBoundingClientRect()
    const origX = pipPos ? pipPos.x : pRect.left - sRect.left
    const origY = pipPos ? pipPos.y : pRect.top - sRect.top
    pipDragRef.current = { startX: e.clientX, startY: e.clientY, origX, origY }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const handlePipPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = pipDragRef.current
    const preview = localPreviewRef.current
    const stage = callStageRef.current
    if (!drag || !preview || !stage) return
    const maxX = Math.max(8, stage.clientWidth - preview.offsetWidth - 8)
    const maxY = Math.max(8, stage.clientHeight - preview.offsetHeight - 8)
    const nextX = Math.min(maxX, Math.max(8, drag.origX + (e.clientX - drag.startX)))
    const nextY = Math.min(maxY, Math.max(8, drag.origY + (e.clientY - drag.startY)))
    setPipPos({ x: nextX, y: nextY })
  }

  const handlePipPointerUp = () => {
    pipDragRef.current = null
  }

  const cancelTransfer = (id: string) => {
    cancelledTransfersRef.current.add(id)
    incomingFilesRef.current.delete(id)
    const abortUpload = uploadAbortsRef.current.get(id)
    if (abortUpload) {
      abortUpload()
      uploadAbortsRef.current.delete(id)
    }
    if (user && signalingRef.current?.readyState === WebSocket.OPEN) {
      signalingRef.current.send(JSON.stringify({ type: 'file_cancel', id, to: partnerOfUser(user.username) }))
    }
    setMessages(current => current.map(item => item.id === id ? { ...item, status: 'failed', transferDirection: undefined, text: item.fileMeta ? `${item.fileMeta.name} (cancelled)` : 'Transfer cancelled' } : item))
  }

  const loadDriveMedia = async (message: Message) => {
    const fileMeta = message.fileMeta
    if (!fileMeta || mediaUrlsRef.current[message.id]) return
    if (!storageKeyRef.current || !sessionTokenRef.current || !apiBaseRef.current) {
      setDeliveryError('Google Drive session is not ready.')
      return
    }
    if (downloadingMediaRef.current.has(message.id)) return
    downloadingMediaRef.current.add(message.id)
    try {
      setMessages(current => current.map(item => item.id === message.id ? { ...item, transferDirection: 'receiving', transferProgress: 0 } : item))
      const res = await fetch(`${apiBaseRef.current}/api/media/${encodeURIComponent(message.id)}`, {
        headers: { Authorization: `Bearer ${sessionTokenRef.current}` },
      })
      if (!res.ok) throw new Error(`Could not load media from Drive (${res.status})`)
      const envelope = new Uint8Array(await res.arrayBuffer())
      const blob = await decryptBlobEnvelope(envelope, storageKeyRef.current, fileMeta.mimeType)
      const url = URL.createObjectURL(blob)
      mediaUrlsRef.current = { ...mediaUrlsRef.current, [message.id]: url }
      setMediaUrls(current => ({ ...current, [message.id]: url }))
      await saveMediaBlob(message.id, blob)
      setMessages(current => current.map(item => item.id === message.id ? { ...item, transferDirection: undefined, transferProgress: 100 } : item))
    } catch (error) {
      setDeliveryError(error instanceof Error ? error.message : 'Failed to load media from Google Drive.')
      setMessages(current => current.map(item => item.id === message.id ? { ...item, transferDirection: undefined } : item))
    } finally {
      downloadingMediaRef.current.delete(message.id)
    }
  }

  const sendBlobTransfer = async (
    blob: Blob,
    options: { name: string; mimeType?: string; isFolder?: boolean; fileCount?: number },
  ) => {
    if (!user) return
    setDeliveryError('')
    const useDrive = driveEnabledRef.current && Boolean(storageKeyRef.current && sessionTokenRef.current && apiBaseRef.current)
    const key = useDrive ? storageKeyRef.current : keyRef.current
    const ws = signalingRef.current
    if (!key) {
      setDeliveryError('Waiting for secure session key. Make sure both users are online.')
      return
    }
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      setDeliveryError('Signaling server is disconnected.')
      return
    }

    const id = crypto.randomUUID()
    const sentAt = Date.now()
    const time = new Date(sentAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    const partnerName = partnerOfUser(user.username)
    const mimeType = options.mimeType || blob.type || 'application/octet-stream'
    const totalChunks = blob.size > 0 ? Math.ceil(blob.size / FILE_CHUNK_SIZE) : 0
    const meta: FileMeta = {
      name: options.name,
      mimeType,
      size: blob.size,
      isFolder: options.isFolder,
      fileCount: options.fileCount,
      totalChunks,
    }

    const localUrl = URL.createObjectURL(blob)
    mediaUrlsRef.current = { ...mediaUrlsRef.current, [id]: localUrl }
    setMediaUrls(current => ({ ...current, [id]: localUrl }))

    const msg: Message = {
      id,
      sender: user.username,
      senderId: user.username,
      text: meta.name,
      time,
      sentAt,
      encrypted: true,
      status: 'sending',
      fileMeta: meta,
      transferProgress: 0,
      transferDirection: 'sending',
      driveStored: useDrive,
    }
    setMessages(current => [...current, msg])

    if (useDrive && storageKeyRef.current && sessionTokenRef.current && apiBaseRef.current) {
      try {
        const envelope = await encryptBlobEnvelope(blob, storageKeyRef.current)
        if (cancelledTransfersRef.current.has(id)) return
        const formattedName = formatDriveFileName(meta.name, sentAt)
        const { promise, abort } = uploadEncryptedMediaWithProgress(
          `${apiBaseRef.current}/api/media/${encodeURIComponent(id)}?name=${encodeURIComponent(formattedName)}`,
          sessionTokenRef.current,
          envelope,
          percent => {
            setMessages(current => current.map(item => item.id === id ? { ...item, transferProgress: percent } : item))
          },
        )
        uploadAbortsRef.current.set(id, abort)
        await promise
        uploadAbortsRef.current.delete(id)
        if (cancelledTransfersRef.current.has(id)) return
        const metaEncrypted = await encryptBytes(new TextEncoder().encode(JSON.stringify(meta)), storageKeyRef.current)
        ws.send(JSON.stringify({ type: 'drive_file', id, to: partnerName, time, sentAt, meta: metaEncrypted }))
        await saveMediaBlob(id, blob)
        const persisted: Message = {
          id,
          sender: user.username,
          senderId: user.username,
          text: meta.name,
          time,
          sentAt,
          encrypted: true,
          status: 'sending',
          fileMeta: meta,
          driveStored: true,
        }
        await saveMessage(persisted)
        setMessages(current => current.map(item => item.id === id ? { ...item, transferProgress: 100, transferDirection: undefined } : item))
      } catch (error: any) {
        uploadAbortsRef.current.delete(id)
        if (!cancelledTransfersRef.current.has(id) && !error?.aborted) {
          setDeliveryError(error instanceof Error ? error.message : 'Google Drive upload failed.')
          setMessages(current => current.map(item => item.id === id ? { ...item, status: 'failed', transferDirection: undefined } : item))
        }
      } finally {
        cancelledTransfersRef.current.delete(id)
      }
      return
    }

    try {
      const metaEncrypted = await encryptBytes(new TextEncoder().encode(JSON.stringify(meta)), key)
      ws.send(JSON.stringify({ type: 'file_start', id, to: partnerName, time, sentAt, meta: metaEncrypted }))

      for (let index = 0; index < totalChunks; index += 1) {
        if (cancelledTransfersRef.current.has(id)) return
        if (ws.readyState !== WebSocket.OPEN) throw new Error('Connection lost during transfer.')
        while (ws.bufferedAmount > 512 * 1024 && ws.readyState === WebSocket.OPEN) {
          if (cancelledTransfersRef.current.has(id)) return
          await new Promise(resolve => window.setTimeout(resolve, 40))
        }
        const start = index * FILE_CHUNK_SIZE
        const end = Math.min(blob.size, start + FILE_CHUNK_SIZE)
        const buffer = await blob.slice(start, end).arrayBuffer()
        const payload = await encryptBytes(new Uint8Array(buffer), key)
        if (cancelledTransfersRef.current.has(id)) return
        ws.send(JSON.stringify({ type: 'file_chunk', id, to: partnerName, index, total: totalChunks, payload }))
        const progress = Math.min(99, Math.round(((index + 1) / totalChunks) * 100))
        setMessages(current => current.map(item => item.id === id ? { ...item, transferProgress: progress } : item))
        if (index % 4 === 3) {
          await new Promise(resolve => window.setTimeout(resolve, 0))
        }
      }

      if (cancelledTransfersRef.current.has(id)) return
      ws.send(JSON.stringify({ type: 'file_end', id, to: partnerName }))
      await saveMediaBlob(id, blob)
      const persisted: Message = {
        id,
        sender: user.username,
        senderId: user.username,
        text: meta.name,
        time,
        sentAt,
        encrypted: true,
        status: 'delivered',
        fileMeta: meta,
      }
      await saveMessage(persisted)
      setMessages(current => current.map(item => item.id === id ? { ...item, transferProgress: 100, transferDirection: undefined, status: item.status === 'failed' ? 'failed' : 'delivered' } : item))
    } catch (error) {
      if (!cancelledTransfersRef.current.has(id)) {
        setDeliveryError(error instanceof Error ? error.message : 'Media transfer failed.')
        setMessages(current => current.map(item => item.id === id ? { ...item, status: 'failed', transferDirection: undefined } : item))
      }
    } finally {
      cancelledTransfersRef.current.delete(id)
    }
  }

  const sendFiles = async (fileList: File[]) => {
    for (const file of fileList) {
      await sendBlobTransfer(file, {
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
      })
    }
  }

  const sendFolder = async (fileList: File[], fallbackName = 'folder') => {
    if (!fileList.length) return
    setDeliveryError('')
    try {
      const firstPath = (fileList[0] as File & { webkitRelativePath?: string }).webkitRelativePath || ''
      const rootFolder = firstPath.split('/')[0] || fallbackName
      const entries = await Promise.all(fileList.map(async file => ({
        path: (file as File & { webkitRelativePath?: string }).webkitRelativePath || `${rootFolder}/${file.name}`,
        data: new Uint8Array(await file.arrayBuffer()),
        lastModified: file.lastModified,
      })))
      const zipBytes = buildZipFromFiles(entries)
      const zipCopy = new Uint8Array(zipBytes.byteLength)
      zipCopy.set(zipBytes)
      const zipBlob = new Blob([zipCopy], { type: 'application/zip' })
      await sendBlobTransfer(zipBlob, {
        name: `${rootFolder}.zip`,
        mimeType: 'application/zip',
        isFolder: true,
        fileCount: entries.length,
      })
    } catch {
      setDeliveryError('Could not package folder for sending.')
    }
  }

  const handleSendPendingFiles = async () => {
    const queue = [...pendingFiles]
    const cap = multiCaption.trim()
    setPendingFiles([])
    setMultiCaption('')
    for (const file of queue) {
      let toSend: Blob = file
      let name = file.name
      let mimeType = file.type || 'application/octet-stream'
      if (compressImages && file.type.startsWith('image/') && !file.type.includes('gif')) {
        try {
          toSend = await compressImageToBlob(file, { maxDim: 1600, quality: 0.78, mimeType: 'image/jpeg' })
          if (toSend !== file) {
            mimeType = 'image/jpeg'
            name = file.name.replace(/\.[^.]+$/, '') + '.jpg'
          }
        } catch { /* fallback to original */ }
      }
      await sendBlobTransfer(toSend, { name, mimeType })
    }
    if (cap) {
      setDraft(cap)
      window.setTimeout(() => {
        const sendBtn = document.querySelector<HTMLButtonElement>('button.send-button')
        sendBtn?.click()
      }, 60)
    }
  }

  const handleFileInputChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(event.target.files ?? [])
    event.target.value = ''
    setShowMediaMenu(false)
    if (selected.length) {
      setMultiCaption('')
      setPendingFiles(selected)
    }
  }

  const handleFolderInputChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(event.target.files ?? [])
    event.target.value = ''
    setShowMediaMenu(false)
    if (selected.length) await sendFolder(selected)
  }

  const handleChatDragEnter = (event: React.DragEvent) => {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    dragDepthRef.current += 1
    setIsDraggingFiles(true)
  }

  const handleChatDragOver = (event: React.DragEvent) => {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
  }

  const handleChatDragLeave = (event: React.DragEvent) => {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
    if (dragDepthRef.current === 0) setIsDraggingFiles(false)
  }

  const handleChatDrop = async (event: React.DragEvent) => {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    dragDepthRef.current = 0
    setIsDraggingFiles(false)
    if (!user) return
    const { files, hasFolder, folderName } = await collectDroppedEntries(event.dataTransfer.items)
    if (!files.length) return
    if (hasFolder) {
      await sendFolder(files, folderName || 'folder')
    } else {
      setMultiCaption('')
      setPendingFiles(files)
    }
  }

  const exportHistory = () => {
    const cleaned = messages.map(({ transferProgress: _tp, transferDirection: _td, ...rest }) => rest)
    const blob = new Blob([JSON.stringify(cleaned, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `PengiVerse_chat_${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    URL.revokeObjectURL(url)
  }

  const importHistory = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    const imported = JSON.parse(await file.text()) as Message[]
    for (const message of imported) await saveMessage(message)
    setMessages(await loadMessages())
  }

  const startCall = async (mode: 'video' | 'audio') => {
    const currentUser = userRef.current ?? user
    if (!currentUser || peerRef.current) return
    if (signalingRef.current?.readyState !== WebSocket.OPEN) {
      setDeliveryError('Signaling server is disconnected.')
      return
    }

    const pendingOfferEntry = pendingOfferRef.current
    const effectiveMode = pendingOfferEntry ? pendingOfferEntry.mode : mode
    const callId = pendingOfferEntry?.callId || (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `call_${Date.now()}_${Math.random().toString(36).slice(2)}`)
    activeCallIdRef.current = callId
    const partnerName = partnerOfUser(currentUser.username)

    setCallMode(effectiveMode)
    setCallActive(true)
    setIncomingCall(false)
    setCallStatus(pendingOfferEntry ? 'Connecting…' : 'Calling…')
    setRemoteVideoReady(false)
    setRemoteStream(null)
    remoteStreamRef.current = new MediaStream()
    setCallSeconds(0)

    try {
      const qualityPrefs = callQualityPrefsRef.current

      // Fetch fresh ICE/TURN servers before each call (fast 2.5s timeout)
      let activeIceServers = serverIceServersRef.current
      if (apiBaseRef.current && sessionTokenRef.current) {
        try {
          const ctrl = new AbortController()
          const to = window.setTimeout(() => ctrl.abort(), 2500)
          const r = await fetch(`${apiBaseRef.current}/api/ice-servers`, {
            headers: { Authorization: `Bearer ${sessionTokenRef.current}` },
            signal: ctrl.signal,
          })
          window.clearTimeout(to)
          if (r.ok) {
            const data = await r.json()
            if (typeof data.turnEnabled === 'boolean') turnEnabledRef.current = data.turnEnabled
            if (Array.isArray(data.iceServers)) {
              activeIceServers = data.iceServers
              serverIceServersRef.current = data.iceServers
            }
          }
        } catch { /* fall back to cached servers */ }
      }

      const rawAudioStream = await captureBestAudioStream(selectedMicrophone || undefined, audioPrefs, qualityPrefs)
      rawAudioStream.getAudioTracks().forEach(track => { track.enabled = micEnabled })
      rawAudioStreamRef.current = rawAudioStream

      const enhancer = createVoiceEnhancer(rawAudioStream, qualityPrefs)
      voiceEnhancerRef.current = enhancer
      const outgoingAudioTrack = enhancer ? enhancer.track : rawAudioStream.getAudioTracks()[0]
      if (outgoingAudioTrack) outgoingAudioTrack.enabled = micEnabled

      const combinedLocal = new MediaStream()
      if (outgoingAudioTrack) combinedLocal.addTrack(outgoingAudioTrack)

      let activeMode: 'video' | 'audio' = effectiveMode
      if (effectiveMode === 'video') {
        try {
          const videoStream = await captureBestVideoStream(selectedCamera || undefined, qualityPrefs.videoPreset)
          videoStream.getVideoTracks().forEach(track => {
            track.enabled = cameraEnabled
            combinedLocal.addTrack(track)
          })
        } catch (camErr) {
          console.warn('Camera unavailable, continuing as audio-only:', camErr)
          activeMode = 'audio'
          setCallMode('audio')
          setCameraEnabled(false)
          setDeliveryError('Camera unavailable — continuing with audio only.')
        }
      }

      const stream = combinedLocal
      streamRef.current = stream
      setLocalStream(stream)

      const peer = new RTCPeerConnection({
        iceServers: getIceServers(activeIceServers),
        iceCandidatePoolSize: 4,
        bundlePolicy: 'max-bundle',
        rtcpMuxPolicy: 'require',
        iceTransportPolicy: 'all',
      })
      stream.getTracks().forEach(track => peer.addTrack(track, stream))

      const videoSender = peer.getSenders().find(s => s.track?.kind === 'video')
      const audioSender = peer.getSenders().find(s => s.track?.kind === 'audio')
      await optimizeVideoSender(videoSender, peer, qualityPrefs.videoPreset, false)
      await optimizeAudioSender(audioSender, qualityPrefs.audioMode)

      const clearIceRestartTimer = () => {
        if (iceRestartTimerRef.current !== null) {
          window.clearTimeout(iceRestartTimerRef.current)
          iceRestartTimerRef.current = null
        }
      }

      const triggerIceRestart = async () => {
        if (peerRef.current !== peer) return
        if (peer.signalingState !== 'stable') return
        const now = Date.now()
        if (iceRestartAttemptsRef.current >= 2 || now - lastIceRestartAtRef.current < 6000) return
        if (signalingRef.current?.readyState !== WebSocket.OPEN) return
        iceRestartAttemptsRef.current += 1
        lastIceRestartAtRef.current = now
        setCallStatus(`Reconnecting… (attempt ${iceRestartAttemptsRef.current}/2)`)
        try {
          const restartOffer = await peer.createOffer({ iceRestart: true })
          const tunedRestart = enhanceSdpQuality(restartOffer.sdp, callQualityPrefsRef.current)
          const finalRestartSdp = await applySafeLocalDescription(peer, restartOffer, tunedRestart)
          signalingRef.current.send(JSON.stringify({
            type: 'call_upgrade',
            to: partnerName,
            callId: activeCallIdRef.current ?? callId,
            mode: activeMode,
            offer: { type: restartOffer.type, sdp: finalRestartSdp },
          }))
        } catch (err) {
          console.warn('ICE restart offer failed:', err)
        }
      }

      peer.ontrack = event => {
        const combined = remoteStreamRef.current ?? new MediaStream()
        const incomingTracks = event.streams[0]?.getTracks() ?? [event.track]
        for (const track of incomingTracks) {
          if (track && !combined.getTracks().some(existing => existing.id === track.id)) {
            combined.addTrack(track)
          }
        }
        remoteStreamRef.current = combined
        setRemoteStream(new MediaStream(combined.getTracks()))
        if (event.track.kind === 'video') setRemoteVideoReady(false)
      }

      peer.onconnectionstatechange = () => {
        const state = peer.connectionState
        if (state === 'connected') {
          clearIceRestartTimer()
          iceRestartAttemptsRef.current = 0
          setCallStatus('Connected')
          setConnectionStatus('Partner online')
          setConnectionQuality('Good')
          if (signalingRef.current?.readyState === WebSocket.OPEN) {
            signalingRef.current.send(JSON.stringify({
              type: 'call_media_state',
              to: partnerName,
              callId: activeCallIdRef.current ?? callId,
              micMuted: !micEnabledRef.current,
            }))
          }
        } else if (state === 'connecting') {
          setCallStatus('Connecting…')
        } else if (state === 'disconnected') {
          setCallStatus('Reconnecting…')
          setConnectionQuality('Fair')
          clearIceRestartTimer()
          iceRestartTimerRef.current = window.setTimeout(() => {
            if (peer.connectionState === 'disconnected' || peer.connectionState === 'failed') {
              triggerIceRestart().catch(() => undefined)
            }
          }, 4000)
        } else if (state === 'failed') {
          setConnectionQuality('Poor')
          if (iceRestartAttemptsRef.current < 2) {
            triggerIceRestart().catch(() => undefined)
          } else if (!turnEnabledRef.current) {
            setCallStatus('Network blocked direct call — TURN relay is not configured on Render')
          } else {
            setCallStatus('Connection failed — check network or firewall')
          }
        } else if (state === 'closed') {
          clearIceRestartTimer()
          setCallStatus('Call ended')
        }
      }

      peer.oniceconnectionstatechange = () => {
        const iceState = peer.iceConnectionState
        if (iceState === 'connected' || iceState === 'completed') {
          clearIceRestartTimer()
          iceRestartAttemptsRef.current = 0
          setCallStatus('Connected')
          setConnectionQuality('Good')
        } else if (iceState === 'checking') {
          clearIceRestartTimer()
          iceRestartTimerRef.current = window.setTimeout(() => {
            if (peer.iceConnectionState === 'checking') {
              if (iceRestartAttemptsRef.current < 2) {
                triggerIceRestart().catch(() => undefined)
              } else if (!turnEnabledRef.current) {
                setCallStatus('Network blocked direct call — TURN relay is not configured on Render')
              }
            }
          }, 9000)
        } else if (iceState === 'disconnected') {
          setCallStatus('Reconnecting…')
        } else if (iceState === 'failed') {
          if (iceRestartAttemptsRef.current < 2) {
            setCallStatus('Connection failed — retrying…')
            triggerIceRestart().catch(() => undefined)
          } else if (!turnEnabledRef.current) {
            setCallStatus('Network blocked direct call — TURN relay is not configured on Render')
          } else {
            setCallStatus('Connection failed — check network or firewall')
          }
        }
      }

      peer.onicecandidate = event => {
        if (event.candidate && signalingRef.current?.readyState === WebSocket.OPEN) {
          signalingRef.current.send(JSON.stringify({
            type: 'ice',
            to: partnerName,
            callId: activeCallIdRef.current ?? callId,
            candidate: event.candidate.toJSON(),
          }))
        }
      }

      peerRef.current = peer

      if (pendingOfferEntry) {
        pendingOfferRef.current = null
        await peer.setRemoteDescription(new RTCSessionDescription(pendingOfferEntry.offer))
        const queuedCandidates = [...pendingIceRef.current]
        pendingIceRef.current = []
        for (const candidate of queuedCandidates) {
          try { await peer.addIceCandidate(new RTCIceCandidate(candidate)) } catch { /* ignore stale candidate */ }
        }
        const answer = await peer.createAnswer()
        const tunedSdp = enhanceSdpQuality(answer.sdp, qualityPrefs)
        const finalAnswerSdp = await applySafeLocalDescription(peer, answer, tunedSdp)
        signalingRef.current?.send(JSON.stringify({
          type: 'answer',
          to: partnerName,
          callId,
          answer: { type: answer.type, sdp: finalAnswerSdp },
        }))
      } else {
        pendingIceRef.current = []
        const offer = await peer.createOffer()
        const tunedSdp = enhanceSdpQuality(offer.sdp, qualityPrefs)
        const finalOfferSdp = await applySafeLocalDescription(peer, offer, tunedSdp)
        signalingRef.current?.send(JSON.stringify({
          type: 'offer',
          to: partnerName,
          callId,
          offer: { type: offer.type, sdp: finalOfferSdp },
          mode: activeMode,
        }))
      }

      if ('getStats' in peer) {
        const qualityTimer = window.setInterval(async () => {
          if (peer.connectionState !== 'connected') return
          try {
            const stats = await peer.getStats()
            let packetLoss = 0
            let packets = 0
            let rttMs: number | null = null
            let resolution = ''
            let recvResolution = ''
            let fps: number | null = null
            let codec = ''
            let route = ''
            let bitrateKbps: number | null = null
            let audioBitrateKbps: number | null = null
            const now = Date.now()

            stats.forEach(report => {
              if (report.type === 'remote-inbound-rtp' && typeof report.packetsLost === 'number') {
                packetLoss += report.packetsLost
                packets += report.packetsReceived ?? 0
              }
              if (report.type === 'candidate-pair' && report.state === 'succeeded') {
                if (typeof report.currentRoundTripTime === 'number') {
                  const rtt = report.currentRoundTripTime
                  rttMs = Math.round(rtt * 1000)
                  setConnectionQuality(rtt > 0.35 ? 'Poor' : rtt > 0.15 ? 'Fair' : 'Good')
                }
                if (report.localCandidateId && report.remoteCandidateId) {
                  const lc = stats.get(report.localCandidateId) as { candidateType?: string } | undefined
                  const rc = stats.get(report.remoteCandidateId) as { candidateType?: string } | undefined
                  if (lc?.candidateType === 'relay' || rc?.candidateType === 'relay') route = 'TURN relay'
                  else if (lc?.candidateType === 'srflx' || rc?.candidateType === 'srflx') route = 'P2P (STUN)'
                  else if (lc?.candidateType === 'host' && rc?.candidateType === 'host') route = 'Direct LAN'
                }
              }
              if (report.type === 'outbound-rtp' && report.kind === 'video') {
                if (report.frameWidth && report.frameHeight) resolution = `${report.frameWidth}×${report.frameHeight}`
                if (typeof report.framesPerSecond === 'number') fps = Math.round(report.framesPerSecond)
                if (report.codecId) {
                  const codecReport = stats.get(report.codecId) as { mimeType?: string } | undefined
                  if (codecReport?.mimeType) codec = codecReport.mimeType.replace(/^video\//i, '').toUpperCase()
                }
                if (typeof report.bytesSent === 'number') {
                  if (lastBytesRef.current.ts > 0 && now > lastBytesRef.current.ts) {
                    bitrateKbps = Math.max(0, Math.round(((report.bytesSent - lastBytesRef.current.bytes) * 8) / (now - lastBytesRef.current.ts)))
                  }
                  lastBytesRef.current = { bytes: report.bytesSent, ts: now }
                }
              }
              if (report.type === 'outbound-rtp' && report.kind === 'audio' && typeof report.bytesSent === 'number') {
                if (lastAudioBytesRef.current.ts > 0 && now > lastAudioBytesRef.current.ts) {
                  audioBitrateKbps = Math.max(0, Math.round(((report.bytesSent - lastAudioBytesRef.current.bytes) * 8) / (now - lastAudioBytesRef.current.ts)))
                }
                lastAudioBytesRef.current = { bytes: report.bytesSent, ts: now }
              }
              if (report.type === 'inbound-rtp' && report.kind === 'video' && report.frameWidth && report.frameHeight) {
                recvResolution = `${report.frameWidth}×${report.frameHeight}`
              }
            })
            const lossPct = packets + packetLoss > 0 ? Math.round((packetLoss / (packets + packetLoss)) * 100) : 0
            setCallStats({ rttMs, bitrateKbps, audioBitrateKbps, packetLossPct: lossPct, resolution, recvResolution, fps, codec, route })
            const isConstrained = lossPct > 5 || (rttMs !== null && rttMs > 280)
            const isTurn = route === 'TURN relay'
            const liveVideoSender = peer.getSenders().find(s => s.track?.kind === 'video')
            if (callQualityPrefsRef.current.videoPreset === 'auto' && liveVideoSender?.track?.contentHint !== 'detail') {
              if (isConstrained) {
                adaptVideoSender(liveVideoSender, { maxBitrate: 450_000, maxFramerate: 20, scaleResolutionDownBy: 2 })
              } else if (isTurn) {
                adaptVideoSender(liveVideoSender, { maxBitrate: 850_000, maxFramerate: 24, scaleResolutionDownBy: 1.5 })
              } else if (rttMs !== null && rttMs < 180 && lossPct <= 2) {
                adaptVideoSender(liveVideoSender, { maxBitrate: 1_500_000, maxFramerate: 30, scaleResolutionDownBy: 1 })
              }
            }
            if (lossPct > 8 || (rttMs !== null && rttMs > 350)) {
              setConnectionQuality('Poor')
              setPoorNetworkVideoPrompt(true)
            } else {
              setPoorNetworkVideoPrompt(false)
            }
          } catch { /* stats unavailable */ }
        }, 2000)
        ;(window as any).__liquidCommQualityTimer = qualityTimer
      }
    } catch (error) {
      console.error('startCall failed:', error)
      if (iceRestartTimerRef.current !== null) {
        window.clearTimeout(iceRestartTimerRef.current)
        iceRestartTimerRef.current = null
      }
      voiceEnhancerRef.current?.dispose()
      voiceEnhancerRef.current = null
      rawAudioStreamRef.current?.getTracks().forEach(track => track.stop())
      rawAudioStreamRef.current = null
      peerRef.current?.close()
      peerRef.current = null
      streamRef.current?.getTracks().forEach(track => track.stop())
      streamRef.current = null
      setLocalStream(null)
      pendingOfferRef.current = null
      pendingIceRef.current = []
      const detail = error instanceof DOMException && error.name === 'NotAllowedError'
        ? 'Camera/microphone permission was denied.'
        : error instanceof Error && error.message
          ? `Could not start call: ${error.message}`
          : 'Could not start call media.'
      setCallStatus(error instanceof DOMException && error.name === 'NotAllowedError' ? 'Camera/microphone permission denied' : 'Call failed to start')
      setDeliveryError(detail)
      setCallActive(false)
    }
  }

  const endCall = (notifyPeer = true, nextStatus = 'Call ended') => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop()
      recorderRef.current = null
      setRecording(false)
      setRecordingDuration(0)
    }
    const activeUser = userRef.current
    const endingCallId = activeCallIdRef.current ?? pendingOfferRef.current?.callId ?? undefined
    if (notifyPeer && signalingRef.current?.readyState === WebSocket.OPEN && activeUser) {
      signalingRef.current.send(JSON.stringify({ type: 'call_end', to: partnerOfUser(activeUser.username), callId: endingCallId }))
    }
    if (iceRestartTimerRef.current !== null) {
      window.clearTimeout(iceRestartTimerRef.current)
      iceRestartTimerRef.current = null
    }
    iceRestartAttemptsRef.current = 0
    lastIceRestartAtRef.current = 0
    voiceEnhancerRef.current?.dispose()
    voiceEnhancerRef.current = null
    rawAudioStreamRef.current?.getTracks().forEach(track => track.stop())
    rawAudioStreamRef.current = null
    streamRef.current?.getTracks().forEach(track => track.stop())
    peerRef.current?.getSenders().forEach(sender => sender.track?.stop())
    peerRef.current?.close()
    peerRef.current = null
    streamRef.current = null
    remoteStreamRef.current = null
    pendingOfferRef.current = null
    activeCallIdRef.current = null
    pendingIceRef.current = []
    lastBytesRef.current = { bytes: 0, ts: 0 }
    lastAudioBytesRef.current = { bytes: 0, ts: 0 }
    if (localVideo.current) localVideo.current.srcObject = null
    if (remoteVideo.current) remoteVideo.current.srcObject = null
    setLocalStream(null)
    setRemoteStream(null)
    setRemoteVideoReady(false)
    setScreenSharing(false)
    setCallActive(false)
    setIncomingCall(false)
    setCallStatus(nextStatus)
    setConnectionQuality('Waiting')
    setCallStats({ rttMs: null, bitrateKbps: null, audioBitrateKbps: null, packetLossPct: null, resolution: '', recvResolution: '', fps: null, codec: '', route: '' })
    setLiveMicLevel(0)
    setRemoteMuted(false)
    setPartnerMicMuted(false)
    setPartnerRecording(false)
    setShowCallMore(false)
    setShowRecordMenu(false)
    setCallSeconds(0)
    if ((window as any).__liquidCommQualityTimer) {
      window.clearInterval((window as any).__liquidCommQualityTimer)
      delete (window as any).__liquidCommQualityTimer
    }
    if (signalingRef.current?.readyState === WebSocket.OPEN) {
      setConnectionStatus(partnerOnlineRef.current ? 'Partner online' : 'Partner offline')
    }
  }
  endCallRef.current = endCall

  const toggleMic = () => {
    const nextEnabled = !micEnabled
    streamRef.current?.getAudioTracks().forEach(track => { track.enabled = nextEnabled })
    rawAudioStreamRef.current?.getAudioTracks().forEach(track => { track.enabled = nextEnabled })
    setMicEnabled(nextEnabled)
    const activeUser = userRef.current ?? user
    if (activeUser && signalingRef.current?.readyState === WebSocket.OPEN) {
      signalingRef.current.send(JSON.stringify({
        type: 'call_media_state',
        to: partnerOfUser(activeUser.username),
        callId: activeCallIdRef.current ?? undefined,
        micMuted: !nextEnabled,
      }))
    }
  }

  const toggleSpeakerMute = () => {
    setRemoteMuted(prev => {
      const next = !prev
      if (remoteVideo.current) remoteVideo.current.muted = next
      return next
    })
  }

  const toggleCamera = () => {
    streamRef.current?.getVideoTracks().forEach(track => { track.enabled = !cameraEnabled })
    setCameraEnabled(value => !value)
  }

  const upgradeCallToVideo = async () => {
    const peer = peerRef.current
    if (!peer || !user || callMode === 'video') return
    try {
      const qualityPrefs = callQualityPrefsRef.current
      const cam = await captureBestVideoStream(selectedCamera || undefined, qualityPrefs.videoPreset)
      const videoTrack = cam.getVideoTracks()[0]
      if (!videoTrack) return
      const existing = streamRef.current ?? new MediaStream()
      existing.addTrack(videoTrack)
      streamRef.current = existing
      const videoSender = peer.addTrack(videoTrack, existing)
      await optimizeVideoSender(videoSender, peer, qualityPrefs.videoPreset, false)
      setLocalStream(new MediaStream(existing.getTracks()))
      setCallMode('video')
      setCameraEnabled(true)
      const offer = await peer.createOffer()
      const tunedSdp = enhanceSdpQuality(offer.sdp, qualityPrefs)
      const finalUpgradeSdp = await applySafeLocalDescription(peer, offer, tunedSdp)
      signalingRef.current?.send(JSON.stringify({
        type: 'call_upgrade',
        to: partnerOfUser(user.username),
        callId: activeCallIdRef.current ?? undefined,
        mode: 'video',
        offer: { type: offer.type, sdp: finalUpgradeSdp },
      }))
    } catch {
      setCallStatus('Could not enable camera for video upgrade')
    }
  }

  const toggleScreenShare = async () => {
    const peer = peerRef.current
    if (!peer) return
    const qualityPrefs = callQualityPrefsRef.current
    if (screenSharing) {
      streamRef.current?.getVideoTracks().forEach(track => track.stop())
      setScreenSharing(false)
      try {
        const camera = await captureBestVideoStream(selectedCamera || undefined, qualityPrefs.videoPreset)
        const cameraTrack = camera.getVideoTracks()[0]
        const sender = peer.getSenders().find(item => item.track?.kind === 'video')
        await sender?.replaceTrack(cameraTrack)
        await optimizeVideoSender(sender, peer, qualityPrefs.videoPreset, false)
        const audioTracks = streamRef.current?.getAudioTracks() ?? []
        const nextStream = new MediaStream([...audioTracks, cameraTrack])
        streamRef.current = nextStream
        setLocalStream(nextStream)
        setCameraEnabled(true)
      } catch { setCallStatus('Could not restore camera') }
      return
    }
    try {
      const display = await navigator.mediaDevices.getDisplayMedia({
        video: {
          width: { ideal: 2560 },
          height: { ideal: 1440 },
          frameRate: { ideal: 60 },
        },
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      })
      const displayTrack = display.getVideoTracks()[0]
      if (displayTrack && 'contentHint' in displayTrack) {
        try { displayTrack.contentHint = 'detail' } catch { /* ignore */ }
      }
      const sender = peer.getSenders().find(item => item.track?.kind === 'video')
      await sender?.replaceTrack(displayTrack)
      await optimizeVideoSender(sender, peer, qualityPrefs.videoPreset, true)
      displayTrack.onended = () => {
        setScreenSharing(false)
        captureBestVideoStream(selectedCamera || undefined, callQualityPrefsRef.current.videoPreset)
          .then(async camera => {
            const camTrack = camera.getVideoTracks()[0]
            if (!camTrack) return
            const activeSender = peerRef.current?.getSenders().find(item => item.track?.kind === 'video')
            await activeSender?.replaceTrack(camTrack)
            await optimizeVideoSender(activeSender, peerRef.current, callQualityPrefsRef.current.videoPreset, false)
            const audioTracks = streamRef.current?.getAudioTracks() ?? []
            const restored = new MediaStream([...audioTracks, camTrack])
            streamRef.current = restored
            setLocalStream(restored)
            setCameraEnabled(true)
          })
          .catch(() => setCallStatus('Could not restore camera'))
      }
      setScreenSharing(true)
      setLocalStream(display)
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'NotAllowedError')) setCallStatus('Screen sharing unavailable')
    }
  }

  const toggleFullscreen = async () => {
    const stage = document.querySelector('.call-stage')
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await stage?.requestFullscreen()
    } catch { setDeliveryError('Full-screen mode is not available') }
  }

  const startRecording = async (mode: 'remote' | 'local' | 'both' = 'both') => {
    if (!callActive || user?.role !== 'Administrator' || !streamRef.current) return
    if (recording) return
    setShowRecordMenu(false)
    setRecordingMode(mode)

    chunksRef.current = []
    setRecordingDuration(0)

    try {
      if (!recordingCanvasRef.current) recordingCanvasRef.current = document.createElement('canvas')
      const canvas = recordingCanvasRef.current
      const refVideo = mode === 'local' ? localVideo.current : remoteVideo.current
      const isPortrait = Boolean(refVideo?.videoWidth && refVideo?.videoHeight && refVideo.videoHeight > refVideo.videoWidth)
      const W = isPortrait ? 1080 : 1920
      const H = isPortrait ? 1920 : 1080
      canvas.width = W
      canvas.height = H
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Canvas recording is unavailable')

      const drawCover = (video: HTMLVideoElement, x: number, y: number, width: number, height: number) => {
        if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return
        const videoRatio = video.videoWidth / video.videoHeight
        const boxRatio = width / height
        let sx = 0
        let sy = 0
        let sw = video.videoWidth
        let sh = video.videoHeight
        if (videoRatio > boxRatio) {
          sw = video.videoHeight * boxRatio
          sx = (video.videoWidth - sw) / 2
        } else {
          sh = video.videoWidth / boxRatio
          sy = (video.videoHeight - sh) / 2
        }
        context.drawImage(video, sx, sy, sw, sh, x, y, width, height)
      }

      const drawFrame = () => {
        context.fillStyle = '#090a0d'
        context.fillRect(0, 0, W, H)

        if (mode === 'local') {
          const localEl = localVideo.current
          if (localEl && cameraEnabled && callMode === 'video' && localEl.readyState >= 2) {
            drawCover(localEl, 0, 0, W, H)
          } else {
            context.fillStyle = '#171820'
            context.fillRect(0, 0, W, H)
            context.fillStyle = '#f4f5f7'
            context.font = '600 48px Arial'
            context.textAlign = 'center'
            context.fillText(profiles[user.username] || user.username, W / 2, H / 2)
          }
        } else {
          const remoteEl = remoteVideo.current
          if (remoteEl && remoteStream && remoteVideoReady) {
            drawCover(remoteEl, 0, 0, W, H)
          } else {
            context.fillStyle = '#171820'
            context.fillRect(0, 0, W, H)
            context.fillStyle = '#f4f5f7'
            context.font = '600 48px Arial'
            context.textAlign = 'center'
            context.fillText(profiles[partner] || partner, W / 2, H / 2)
          }
          if (mode === 'both') {
            const pipWidth = isPortrait ? 270 : 384
            const pipHeight = isPortrait ? 360 : 216
            const pipX = W - pipWidth - 40
            const pipY = H - pipHeight - 40
            context.fillStyle = '#171820'
            context.fillRect(pipX - 4, pipY - 4, pipWidth + 8, pipHeight + 8)
            if (cameraEnabled && callMode === 'video' && localVideo.current?.readyState && localVideo.current.readyState >= 2) {
              drawCover(localVideo.current as HTMLVideoElement, pipX, pipY, pipWidth, pipHeight)
            } else {
              context.fillStyle = '#20212a'
              context.fillRect(pipX, pipY, pipWidth, pipHeight)
              context.fillStyle = '#f4f5f7'
              context.font = '600 28px Arial'
              context.textAlign = 'center'
              context.fillText(profiles[user.username] || user.username, pipX + pipWidth / 2, pipY + pipHeight / 2)
            }
          }
        }

        recordingAnimationRef.current = requestAnimationFrame(drawFrame)
      }
      drawFrame()

      const composedStream = canvas.captureStream(30)
      const audioContext = new AudioContext()
      recordingAudioContextRef.current = audioContext
      await audioContext.resume()
      const destination = audioContext.createMediaStreamDestination()
      const sources: AudioNode[] = []

      const addAudioSource = (stream: MediaStream | null) => {
        if (!stream) return
        const audioTracks = stream.getAudioTracks().filter(track => track.readyState === 'live')
        if (!audioTracks.length) return
        const sourceStream = new MediaStream(audioTracks)
        try {
          const source = audioContext.createMediaStreamSource(sourceStream)
          source.connect(destination)
          sources.push(source)
        } catch { /* track unavailable */ }
      }

      if (mode === 'local') {
        addAudioSource(streamRef.current)
      } else if (mode === 'remote') {
        addAudioSource(remoteStreamRef.current)
      } else {
        addAudioSource(streamRef.current)
        addAudioSource(remoteStreamRef.current)
      }
      recordingSourcesRef.current = sources

      destination.stream.getAudioTracks().forEach(track => composedStream.addTrack(track))

      const mp4Types = [
        'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
        'video/mp4;codecs=avc1,mp4a.40.2',
        'video/mp4',
      ]
      const webmTypes = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
      const mimeType = [...mp4Types, ...webmTypes].find(type => MediaRecorder.isTypeSupported(type))
      if (!mimeType) throw new Error('No supported MediaRecorder format')

      const recorder = new MediaRecorder(composedStream, { mimeType, videoBitsPerSecond: 5_000_000, audioBitsPerSecond: 128_000 })
      recorder.ondataavailable = event => { if (event.data.size > 0) chunksRef.current.push(event.data) }
      recorder.onstop = () => {
        if (recordingAnimationRef.current) cancelAnimationFrame(recordingAnimationRef.current)
        recordingAnimationRef.current = null
        recordingSourcesRef.current.forEach(source => source.disconnect())
        recordingSourcesRef.current = []
        recordingAudioContextRef.current?.close().catch(() => undefined)
        recordingAudioContextRef.current = null
        composedStream.getTracks().forEach(track => track.stop())

        const mimeContainer = mimeType.split(';')[0]
        const blob = new Blob(chunksRef.current, { type: mimeContainer })
        if (!blob.size) {
          setDeliveryError('Recording could not generate a playable file')
          return
        }
        const url = URL.createObjectURL(blob)
        const extension = mimeContainer === 'video/mp4' ? 'mp4' : 'webm'
        const tag = mode === 'remote' ? (profiles[partner] || partner) : mode === 'local' ? 'MyVideo' : 'Call'
        const safeTag = tag.replace(/[^a-zA-Z0-9_-]/g, '') || 'Call'
        const name = `PengiVerse_${safeTag}_${new Date().toISOString().slice(0, 10)}_${new Date().toTimeString().slice(0, 8).replace(/:/g, '-')}.${extension}`
        setRecordings(current => [...current, { name, url }])
      }
      recorder.onerror = () => setDeliveryError('Recording failed unexpectedly')
      recorder.start(1000)
      recorderRef.current = recorder
      setRecording(true)
      if (signalingRef.current?.readyState === WebSocket.OPEN) {
        signalingRef.current.send(JSON.stringify({ type: 'recording_started', to: partner, mode }))
      }
    } catch (error) {
      setRecording(false)
      setDeliveryError(error instanceof Error ? error.message : 'Recording could not start')
    }
  }

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') recorderRef.current.stop()
    recorderRef.current = null
    setRecording(false)
    setRecordingDuration(0)
    if (signalingRef.current?.readyState === WebSocket.OPEN && user) {
      signalingRef.current.send(JSON.stringify({ type: 'recording_stopped', to: partner }))
    }
  }

  const orderedMessages = [...messages]
    .filter(m => !isExpiredMessage(m.expiresAt))
    .sort((a, b) => (a.sentAt ?? 0) - (b.sentAt ?? 0) || a.id.localeCompare(b.id))

  const unreadableCount = orderedMessages.filter(m => m.text === 'Encrypted message' && !m.fileMeta && !m.deleted).length
  const filteredOrdered = hideUnreadable
    ? orderedMessages.filter(m => !(m.text === 'Encrypted message' && !m.fileMeta && !m.deleted))
    : orderedMessages

  const visibleMessages = showSearch && searchQuery.trim()
    ? filteredOrdered.filter(m => !m.deleted && (
      m.text.toLowerCase().includes(searchQuery.trim().toLowerCase()) ||
      (m.fileMeta?.name ?? '').toLowerCase().includes(searchQuery.trim().toLowerCase())
    ))
    : filteredOrdered

  const isSearching = Boolean(showSearch && searchQuery.trim())
  const totalVisible = visibleMessages.length
  const renderedMessages = isSearching ? visibleMessages : visibleMessages.slice(-visibleLimit)
  const hiddenCount = isSearching ? 0 : Math.max(0, totalVisible - renderedMessages.length)

  const galleryItems = orderedMessages.filter(m => m.fileMeta && !m.deleted).map(m => ({
    id: m.id,
    sender: m.sender,
    time: m.time,
    sentAt: m.sentAt,
    fileMeta: m.fileMeta!,
    driveStored: m.driveStored,
  }))

  const lightboxItems: LightboxItem[] = orderedMessages
    .filter(m => m.fileMeta && !m.deleted && mediaUrls[m.id])
    .map(m => {
      const kind = inferPreviewKind(m.fileMeta!.mimeType, m.fileMeta!.name)
      return kind === 'image' || kind === 'video'
        ? {
            id: m.id,
            url: mediaUrls[m.id],
            name: m.fileMeta!.name,
            kind,
            sender: profiles[m.sender] || m.sender,
            time: m.time,
          }
        : null
    })
    .filter((x): x is LightboxItem => Boolean(x))

  const starredSummaries: StarredSummary[] = orderedMessages
    .filter(m => m.starred && !m.deleted)
    .map(m => ({
      id: m.id,
      sender: m.sender,
      text: m.fileMeta ? m.fileMeta.name : m.text,
      time: m.time,
      isMedia: Boolean(m.fileMeta),
    }))

  const memorySummaries: MemorySummary[] = orderedMessages
    .filter(m => m.fileMeta && !m.deleted && mediaUrls[m.id])
    .map(m => {
      const kind = inferPreviewKind(m.fileMeta!.mimeType, m.fileMeta!.name)
      return kind === 'image' || kind === 'video'
        ? {
            id: m.id,
            name: m.fileMeta!.name,
            url: mediaUrls[m.id],
            kind,
            sender: m.sender,
            sentAt: m.sentAt ?? Date.now(),
          }
        : null
    })
    .filter((x): x is MemorySummary => Boolean(x))
    .sort((a, b) => b.sentAt - a.sentAt)

  const openLightboxForId = (id: string) => {
    const idx = lightboxItems.findIndex(item => item.id === id)
    if (idx >= 0) setLightboxIndex(idx)
  }

  useEffect(() => {
    const onVis = () => setTabVisible(document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener('focus', onVis)
    return () => {
      document.removeEventListener('visibilitychange', onVis)
      window.removeEventListener('focus', onVis)
    }
  }, [])

  useEffect(() => {
    if (!user || isLocked || !shouldFollowMessages || !tabVisible) return
    if (signalingRef.current?.readyState !== WebSocket.OPEN) return
    const unreadIds = messages
      .filter(m => m.sender !== user.username && !m.readAt && !m.deleted)
      .map(m => m.id)
    if (!unreadIds.length) return
    const readAt = Date.now()
    setMessages(current => current.map(m => unreadIds.includes(m.id) ? { ...m, readAt } : m))
    signalingRef.current.send(JSON.stringify({
      type: 'read_receipt',
      to: partnerOfUser(user.username),
      messageIds: unreadIds,
      readAt,
    }))
  }, [messages, user, isLocked, shouldFollowMessages, tabVisible])

  const handleMessageScroll = () => {
    const element = messagesRef.current
    if (!element) return
    const atBottom = element.scrollHeight - element.scrollTop - element.clientHeight < 80
    shouldFollowRef.current = atBottom
    setShouldFollowMessages(atBottom)
    if (atBottom) setScrollUnread(0)
  }

  useEffect(() => {
    if (shouldFollowMessages) endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages, shouldFollowMessages])

  useEffect(() => {
    if (!localVideo.current) return
    if (localStream && (cameraEnabled || screenSharing) && callMode === 'video') {
      localVideo.current.srcObject = localStream
      localVideo.current.muted = true
      localVideo.current.play().catch(() => undefined)
    } else if (!localStream) {
      localVideo.current.srcObject = null
    }
  }, [localStream, callActive, cameraEnabled, screenSharing, callMode])

  useEffect(() => {
    if (remoteVideo.current && remoteStream) {
      remoteVideo.current.srcObject = remoteStream
      remoteVideo.current.muted = remoteMutedRef.current
      remoteVideo.current.play().catch(() => undefined)
    }
  }, [remoteStream, callActive])

  useEffect(() => {
    if (remoteVideo.current) remoteVideo.current.muted = remoteMuted
  }, [remoteMuted])

  useEffect(() => {
    if (callStatus !== 'Connected') return
    const timer = window.setInterval(() => setCallSeconds(value => value + 1), 1000)
    return () => window.clearInterval(timer)
  }, [callStatus])

  useEffect(() => {
    if (!recording) return
    const timer = window.setInterval(() => setRecordingDuration(value => value + 1), 1000)
    return () => window.clearInterval(timer)
  }, [recording])

  const refreshDevices = async () => {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices()
      setCameraDevices(devices.filter(device => device.kind === 'videoinput'))
      setMicrophoneDevices(devices.filter(device => device.kind === 'audioinput'))
      setSpeakerDevices(devices.filter(device => device.kind === 'audiooutput'))
    } catch {
      setDeliveryError('Device settings are unavailable in this browser')
    }
  }

  useEffect(() => {
    if (!showDeviceSettings) return
    refreshDevices()
  }, [showDeviceSettings])

  // Live mic level meter inside Device Settings during an active call
  useEffect(() => {
    if (!showDeviceSettings || !callActive) { setLiveMicLevel(0); return }
    const timer = window.setInterval(() => {
      setLiveMicLevel(voiceEnhancerRef.current ? voiceEnhancerRef.current.getLevel() : 0)
    }, 60)
    return () => window.clearInterval(timer)
  }, [showDeviceSettings, callActive])

  const switchCamera = async (deviceId: string) => {
    if (!peerRef.current || !streamRef.current) return
    try {
      const qualityPrefs = callQualityPrefsRef.current
      const replacement = await captureBestVideoStream(deviceId, qualityPrefs.videoPreset)
      const replacementTrack = replacement.getVideoTracks()[0]
      const sender = peerRef.current.getSenders().find(item => item.track?.kind === 'video')
      await sender?.replaceTrack(replacementTrack)
      await optimizeVideoSender(sender, peerRef.current, qualityPrefs.videoPreset, false)
      streamRef.current.getVideoTracks().forEach(track => track.stop())
      const oldAudioTracks = streamRef.current.getAudioTracks()
      const newStream = new MediaStream([...oldAudioTracks, replacementTrack])
      streamRef.current = newStream
      setLocalStream(newStream)
      setSelectedCamera(deviceId)
      setCameraEnabled(true)
    } catch {
      setCallStatus('Could not switch camera')
    }
  }

  const switchMicrophone = async (deviceId: string) => {
    if (!peerRef.current) return
    try {
      const qualityPrefs = callQualityPrefsRef.current
      const replacementRaw = await captureBestAudioStream(deviceId, audioPrefs, qualityPrefs)
      replacementRaw.getAudioTracks().forEach(track => { track.enabled = micEnabled })
      voiceEnhancerRef.current?.dispose()
      rawAudioStreamRef.current?.getTracks().forEach(track => track.stop())
      rawAudioStreamRef.current = replacementRaw

      const enhancer = createVoiceEnhancer(replacementRaw, qualityPrefs)
      voiceEnhancerRef.current = enhancer
      const replacementTrack = enhancer ? enhancer.track : replacementRaw.getAudioTracks()[0]
      replacementTrack.enabled = micEnabled

      const sender = peerRef.current.getSenders().find(item => item.track?.kind === 'audio')
      await sender?.replaceTrack(replacementTrack)
      await optimizeAudioSender(sender, qualityPrefs.audioMode)
      if (streamRef.current) {
        const videoTracks = streamRef.current.getVideoTracks()
        const nextStream = new MediaStream([...videoTracks, replacementTrack])
        streamRef.current = nextStream
        setLocalStream(nextStream)
      }
      setSelectedMicrophone(deviceId)
    } catch {
      setCallStatus('Could not switch microphone')
    }
  }

  const switchSpeaker = async (deviceId: string) => {
    setSelectedSpeaker(deviceId)
    const remote = remoteVideo.current as (HTMLVideoElement & { setSinkId?: (id: string) => Promise<void> }) | null
    if (remote?.setSinkId) {
      try { await remote.setSinkId(deviceId) } catch { setCallStatus('This browser could not change audio output') }
    }
  }

  if (!user) {
    return (
      <main className="login-page">
        <button className="theme-button login-theme" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-label="Toggle theme">
          {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
        </button>
        <section className="brand-panel">
          <div className="brand-mark"><img src={`${import.meta.env.BASE_URL}pengiverse-logo.png`} alt="PengiVerse" /></div>
          <h1>PengiVerse</h1>
          <p>Just You. Just Me. Just Us.</p>
        </section>
        <section className="login-card">
          <div className="mobile-brand-header">
            <div className="brand-mark small"><img src={`${import.meta.env.BASE_URL}pengiverse-192.png`} alt="PengiVerse" /></div>
            <div>
              <strong>Pengi<span>Verse</span></strong>
              <p>Just You. Just Me. Just Us.</p>
            </div>
          </div>
          <div className="login-heading"><p>WELCOME BACK</p><h2>Sign in</h2></div>
          <div className="login-mode-tabs" role="tablist" aria-label="Sign in method">
            <button
              type="button"
              role="tab"
              aria-selected={loginMode === 'password'}
              className={loginMode === 'password' ? 'active' : ''}
              onClick={() => { setLoginMode('password'); setAuthError(''); setOtpNotice('') }}
            >
              Password
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={loginMode === 'otp'}
              className={loginMode === 'otp' ? 'active' : ''}
              onClick={() => { setLoginMode('otp'); setAuthError(''); setOtpNotice('') }}
            >
              Email OTP
            </button>
          </div>
          {loginMode === 'password' ? (
            <form onSubmit={handleLogin}>
              <label>Username<input value={username} onChange={e => { setUsername(e.target.value); if (authError) setAuthError('') }} placeholder="Enter username" autoComplete="username" /></label>
              <label>Password<input value={password} onChange={e => { setPassword(e.target.value); if (authError) setAuthError('') }} placeholder="Enter password" type="password" autoComplete="current-password" /></label>
              {authError && <p className="auth-error">{authError}</p>}
              <button className="primary-button" type="submit" disabled={signingIn}>{signingIn ? 'Signing in…' : <>Continue <ArrowUp size={18} /></>}</button>
            </form>
          ) : otpStep === 'email' ? (
            <form onSubmit={handleRequestOtp}>
              <label>Gmail / Email address<input type="email" value={otpEmail} onChange={e => { setOtpEmail(e.target.value); if (authError) setAuthError('') }} placeholder="you@gmail.com" autoComplete="email" autoFocus /></label>
              {emailOtpEnabled === false && (
                <p className="otp-info-note">Email OTP is not configured on the server yet. Add <code>GMAIL_REFRESH_TOKEN</code> on Render, or sign in with your password.</p>
              )}
              {authError && <p className="auth-error">{authError}</p>}
              <button className="primary-button" type="submit" disabled={otpBusy || emailOtpEnabled === false}>
                {otpBusy ? 'Sending code…' : <>Send OTP code <ArrowUp size={18} /></>}
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp}>
              <div className="otp-target-row">
                <span>Code sent to <strong>{otpEmail.trim().toLowerCase()}</strong></span>
                <button type="button" className="otp-link-btn" onClick={() => { setOtpStep('email'); setOtpCode(''); setAuthError(''); setOtpNotice('') }}>Change</button>
              </div>
              <label>6-digit login code
                <input
                  className="otp-code-input"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={otpCode}
                  onChange={e => { setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6)); if (authError) setAuthError('') }}
                  placeholder="000000"
                  autoFocus
                />
              </label>
              {otpNotice && <p className="profile-success otp-notice-text">{otpNotice}</p>}
              {authError && <p className="auth-error">{authError}</p>}
              <button className="primary-button" type="submit" disabled={otpBusy || signingIn || otpCode.length !== 6}>
                {otpBusy || signingIn ? 'Verifying…' : <>Verify &amp; sign in <ArrowUp size={18} /></>}
              </button>
              <button
                type="button"
                className="secondary-button otp-resend-btn"
                disabled={otpBusy || otpCooldown > 0}
                onClick={() => handleRequestOtp()}
              >
                {otpCooldown > 0 ? `Resend code in ${otpCooldown}s` : 'Resend code'}
              </button>
            </form>
          )}
          <div className="security-note"><LockKeyhole size={14} /> {renderWakeState === 'waking' ? 'Waking server… first load may take a moment' : 'End-to-end encrypted session'}</div>
        </section>
      </main>
    )
  }

  const partner = user.username === 'Shyam' ? 'Penguin' : 'Shyam'
  const myDisplayName = profiles[user.username] || user.username
  const partnerDisplayName = profiles[partner] || partner
  const myInitial = (myDisplayName[0] || user.username[0] || 'U').toUpperCase()
  const partnerInitial = (partnerDisplayName[0] || partner[0] || 'P').toUpperCase()

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="brand-mini">
          <div className="brand-mark small"><img src={`${import.meta.env.BASE_URL}pengiverse-192.png`} alt="PengiVerse" /></div>
          <strong>Pengi<span>Verse</span></strong>
          <button
            type="button"
            className="close-button"
            style={{ marginLeft: 'auto', width: 30, height: 30, position: 'relative' }}
            onClick={() => { setShowChangelog(true); setUnseenChangelog(false); markChangelogSeen() }}
            title="What's New"
            aria-label="What's New"
          >
            <Sparkles size={14} />
            {unseenChangelog && <span className="whatsnew-dot" style={{ top: 2, right: 2 }} />}
          </button>
        </div>
        <div className="profile-card" onClick={() => setShowMoodPicker(true)} role="button" tabIndex={0} title="Set mood / status" onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') setShowMoodPicker(true) }} style={{ cursor: 'pointer' }}>
          <div className="avatar">{myInitial}</div>
          <div><strong>{myDisplayName}</strong><p><span className="mood-inline">{moods[user.username]?.emoji || '🟢'} {moods[user.username]?.label || 'Available'}</span></p></div>
        </div>
        <div className="connection-card">
          <div className="connection-icon"><Phone size={18} /></div>
          <div><strong>{partnerDisplayName}</strong><p>{connectionStatus}</p></div>
        </div>
        <div className="side-actions">
          <button onClick={() => startCall('video')}><Video size={18} /> Video call</button>
          <button onClick={() => startCall('audio')}><Phone size={18} /> Audio call</button>
        </div>
        {user.role === 'Administrator' && (
          <div className="recordings-panel">
            <div className="section-title"><span>Recordings</span><span>{recordings.length}</span></div>
            {recordings.length === 0 ? <p className="empty-recordings">No recordings yet</p> : recordings.map(recordingItem => (
              <a key={recordingItem.url} href={recordingItem.url} download={recordingItem.name}><Download size={15} /> {recordingItem.name}</a>
            ))}
          </div>
        )}
        <div className="sidebar-footer">
          <button onClick={() => setShowWatch(true)} title="Watch Together" aria-label="Watch Together"><Tv size={16} /></button>
          <button onClick={() => setShowGames(true)} title="Mini-Games" aria-label="Mini-Games"><Gamepad2 size={16} /></button>
          <button onClick={() => setShowSpace(true)} title="Our Space" aria-label="Our Space"><CalendarHeart size={16} /></button>
          <button onClick={() => setShowGallery(true)} title="Media gallery" aria-label="Media gallery"><Images size={16} /></button>
          <button onClick={() => { setLockError(''); setIsLocked(true) }} title="Lock chat" aria-label="Lock chat"><Lock size={16} /></button>
          <button onClick={openProfileSettings} title="Account settings" aria-label="Account settings"><UserCog size={16} /></button>
          <button onClick={exportHistory} title="Export chat" aria-label="Export chat"><Upload size={16} /></button>
          <label title="Import chat" aria-label="Import chat"><History size={16} /><input type="file" accept="application/json" onChange={importHistory} /></label>
          <button onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} title="Theme" aria-label="Toggle theme">{theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}</button>
          <button onClick={() => setShowLogoutModal(true)} title="Log out" aria-label="Log out"><LogOut size={16} /></button>
        </div>
      </aside>

      <section
        className={`chat-panel${callActive ? ' call-active' : ''}`}
        onDragEnter={handleChatDragEnter}
        onDragOver={handleChatDragOver}
        onDragLeave={handleChatDragLeave}
        onDrop={handleChatDrop}
      >
        {isDraggingFiles && !callActive && (
          <div className="drop-overlay">
            <Paperclip size={28} />
            <strong>Drop files or folders to send</strong>
            <span>Any file type · End-to-end encrypted</span>
          </div>
        )}
        <header className="chat-header">
          <div>
            <div className="avatar small-avatar">{partnerInitial}</div>
            <div>
              <strong>{partnerDisplayName}</strong>
              <p>
                <span className={`online-dot${partnerMeta.online && !wsReconnecting ? '' : ' offline'}`} />
                {wsReconnecting
                  ? 'Reconnecting…'
                  : partnerTyping
                    ? 'typing…'
                    : !partnerMeta.online
                      ? `Offline${formatLastSeen(partnerMeta.lastSeenAt, partnerMeta.timezone) ? ` · ${formatLastSeen(partnerMeta.lastSeenAt, partnerMeta.timezone)}` : ''}${disappearingMs > 0 ? ` · ${formatDisappearingLabel(disappearingMs)}` : ''}`
                      : `${moods[partner]?.emoji && moods[partner]?.emoji !== '🟢' ? `${moods[partner].emoji} ` : ''}${moods[partner]?.label && moods[partner]?.label !== 'Available' ? moods[partner].label : 'Online'}${disappearingMs > 0 ? ` · ${formatDisappearingLabel(disappearingMs)}` : ''}`}
              </p>
            </div>
          </div>
          <div className="header-actions">
            <button aria-label="Search messages" title="Search (Ctrl+K)" className={showSearch ? 'active' : ''} onClick={() => { setShowSearch(v => !v); setSearchQuery('') }}><Search size={17} /></button>
            <button className="desktop-only-action schedule-trigger-btn" aria-label="Call history" title="Call history" onClick={openCallLogsModal}><PhoneCall size={17} />{unseenMissedCallCount > 0 && <span className="missed-call-badge">{unseenMissedCallCount}</span>}</button>
            <button aria-label="Start audio call" title="Audio call" onClick={() => startCall('audio')}><Phone size={17} /></button>
            <button aria-label="Start video call" title="Video call" onClick={() => startCall('video')}><Video size={17} /></button>
            <button className={`mobile-more-button${showMobileMenu ? ' active' : ''}`} aria-label="More options" title="More options" aria-expanded={showMobileMenu} onClick={() => setShowMobileMenu(v => !v)}><MoreVertical size={18} /></button>
          </div>
        </header>

        {wsReconnecting && !callActive && (
          <div className="reconnect-pill">Reconnecting to server… queued messages will send automatically</div>
        )}

        {pinnedMessage && !callActive && (
          <div className="pinned-bar">
            <button type="button" className="pinned-jump" onClick={() => jumpToMessage(pinnedMessage.id)}>
              <Pin size={13} />
              <strong>{profiles[pinnedMessage.sender] || pinnedMessage.sender}:</strong>
              <span>{pinnedMessage.isMedia ? `📎 ${pinnedMessage.preview}` : pinnedMessage.preview}</span>
            </button>
            <button type="button" className="pinned-close" aria-label="Unpin message" onClick={() => { setPinnedMessage(null); if (signalingRef.current?.readyState === WebSocket.OPEN) signalingRef.current.send(JSON.stringify({ type: 'message_pin', pinnedMessage: null })) }}><X size={14} /></button>
          </div>
        )}

        {showSearch && !callActive && (
          <div className="search-bar">
            <Search size={15} />
            <input
              autoFocus
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              onKeyDown={e => { if (e.key === 'Escape') { setShowSearch(false); setSearchQuery('') } }}
              placeholder="Search messages or file names…"
              aria-label="Search messages"
            />
            {searchQuery && <span className="search-count">{visibleMessages.length}</span>}
            <button aria-label="Close search" onClick={() => { setShowSearch(false); setSearchQuery('') }}><X size={15} /></button>
          </div>
        )}

        {callActive && (
          <section className={`call-stage${callQualityPrefs.fitMode === 'cover' ? ' fit-cover' : ''}`} ref={callStageRef}>
            <div className="call-topbar">
              <div>
                <span className={`connection-dot ${callStatus === 'Connected' ? 'connected' : ''}`} />
                <strong>{callStatus}</strong>
                {callQualityPrefs.audioMode !== 'natural' && (
                  <span className="call-pill nc-pill" title="Noise cancellation & voice clarity DSP active">
                    {callQualityPrefs.audioMode === 'studio' ? 'STUDIO' : 'NC PRO'}
                  </span>
                )}
              </div>
              <div className="call-meta">
                {callMode === 'video' && (callStats.recvResolution || callStats.resolution) && (
                  <span className="call-pill hd-pill" title={`Sending ${callStats.resolution || '—'} · Receiving ${callStats.recvResolution || '—'}${callStats.codec ? ` · ${callStats.codec}` : ''}`}>
                    {(() => {
                      const res = callStats.recvResolution || callStats.resolution
                      const h = Number(res.split('×')[1] || 0)
                      const label = h >= 2000 ? '4K' : h >= 1400 ? '2K' : h >= 1000 ? '1080p' : h >= 700 ? '720p' : h >= 450 ? '480p' : res
                      return `${label}${callStats.fps ? ` · ${callStats.fps}fps` : ''}`
                    })()}
                  </span>
                )}
                {callStatus === 'Connected' && <span>{Math.floor(callSeconds / 60).toString().padStart(2, '0')}:{(callSeconds % 60).toString().padStart(2, '0')}</span>}
                <button type="button" className="stats-toggle-btn" title="Toggle call stats" onClick={() => setShowCallStats(v => !v)}>
                  <Wifi size={13} /> {connectionQuality}
                </button>
              </div>
            </div>

            <div className="call-video-area" onDoubleClick={toggleFullscreen}>
              <video
                ref={remoteVideo}
                className={[
                  'remote-video',
                  callQualityPrefs.vividVideo ? 'vivid-video' : '',
                  callQualityPrefs.mirrorRemote ? 'mirrored-video' : '',
                ].filter(Boolean).join(' ')}
                autoPlay
                playsInline
                muted={remoteMuted}
                onLoadedMetadata={() => setRemoteVideoReady(true)}
              />
              {!remoteVideoReady && remoteStream && <div className="video-loading">Waiting for remote video…</div>}
              {(!remoteStream || callMode === 'audio') && (
                <div className="remote-placeholder"><div className={`placeholder-avatar${remoteSpeaking ? ' speaking-ring' : ''}`}>{partnerInitial}</div><strong>{partnerDisplayName}</strong><span>{callMode === 'audio' ? 'HD audio call connected' : 'Waiting for camera'}</span></div>
              )}
              {networkNotice && <div className="network-banner">{networkNotice}</div>}
              {partnerMicMuted && (
                <div className="partner-muted-badge" role="status" aria-live="polite">
                  <MicOff size={14} /> {partnerDisplayName} is muted
                </div>
              )}
              {showCallStats && <CallStatsOverlay stats={callStats} onClose={() => setShowCallStats(false)} />}
              {poorNetworkVideoPrompt && callMode === 'video' && (
                <div className="poor-net-pill">
                  <span>Slow connection</span>
                  <button type="button" onClick={() => { updateCallQualityPref({ videoPreset: 'smooth' }); setPoorNetworkVideoPrompt(false) }}>
                    Smooth 480p
                  </button>
                  <button type="button" onClick={() => { streamRef.current?.getVideoTracks().forEach(t => { t.enabled = false }); setCameraEnabled(false); setCallMode('audio'); setPoorNetworkVideoPrompt(false) }}>
                    Audio only
                  </button>
                </div>
              )}

              {recording && user.role === 'Administrator' && (
                <div className="recording-badge"><span /> REC {recordingMode === 'remote' ? `(${partnerDisplayName})` : recordingMode === 'local' ? '(You)' : ''} {Math.floor(recordingDuration / 60).toString().padStart(2, '0')}:{(recordingDuration % 60).toString().padStart(2, '0')}</div>
              )}
              {partnerRecording && !recording && (
                <div className="recording-badge"><span /> {partnerDisplayName} is recording</div>
              )}
              {showRecordMenu && user.role === 'Administrator' && !recording && (
                <div className="record-mode-backdrop" onClick={() => setShowRecordMenu(false)}>
                  <div className="record-mode-card" role="menu" aria-label="Choose recording mode" onClick={e => e.stopPropagation()}>
                    <strong>Choose what to record</strong>
                    <button type="button" onClick={() => startRecording('remote')}>
                      <Video size={16} />
                      <div>
                        <span>Record {partnerDisplayName} only</span>
                        <small>Full HD video + {partnerDisplayName}&apos;s audio</small>
                      </div>
                    </button>
                    <button type="button" onClick={() => startRecording('local')}>
                      <Video size={16} />
                      <div>
                        <span>Record your video only</span>
                        <small>Full HD camera + your mic audio</small>
                      </div>
                    </button>
                    <button type="button" onClick={() => startRecording('both')}>
                      <Video size={16} />
                      <div>
                        <span>Record both (PiP)</span>
                        <small>Full call video + both audio tracks</small>
                      </div>
                    </button>
                    <button type="button" className="record-cancel-btn" onClick={() => setShowRecordMenu(false)}>Cancel</button>
                  </div>
                </div>
              )}

              <div
                ref={localPreviewRef}
                className="local-preview draggable-pip"
                style={pipPos ? { left: pipPos.x, top: pipPos.y, right: 'auto', bottom: 'auto' } : undefined}
                onPointerDown={handlePipPointerDown}
                onPointerMove={handlePipPointerMove}
                onPointerUp={handlePipPointerUp}
                onPointerCancel={handlePipPointerUp}
                title="Drag to move preview"
              >
                {localStream && (cameraEnabled || screenSharing) && callMode === 'video' ? (
                  <video
                    ref={localVideo}
                    autoPlay
                    muted
                    playsInline
                    className={[
                      audioPrefs.privacyBlur ? 'privacy-blur-video' : '',
                      callQualityPrefs.mirrorSelf && !screenSharing ? 'mirrored-video' : '',
                      callQualityPrefs.vividVideo ? 'vivid-video' : '',
                    ].filter(Boolean).join(' ') || undefined}
                  />
                ) : (
                  <div className="local-placeholder"><div className={`placeholder-avatar small-placeholder${localSpeaking ? ' speaking-ring' : ''}`}>{myInitial}</div><span>Camera off</span></div>
                )}
                <div className="local-name">{myDisplayName}</div>
              </div>

              {callChatOpen && (
                <CallChatDrawer
                  messages={orderedMessages.map(m => ({ id: m.id, sender: m.sender, text: m.text, time: m.time, isMedia: Boolean(m.fileMeta), deleted: m.deleted }))}
                  myId={user.username}
                  partnerName={partnerDisplayName}
                  draft={draft}
                  onDraftChange={handleDraftChange}
                  onSend={sendMessage}
                  onClose={() => setCallChatOpen(false)}
                />
              )}
            </div>

            {showCallMore && (
              <div className="call-more-backdrop" onClick={() => setShowCallMore(false)}>
                <div className="call-more-sheet" role="menu" aria-label="More call options" onClick={e => e.stopPropagation()}>
                  <div className="call-more-handle" />
                  <div className="call-more-grid">
                    {callMode === 'video' && (
                      <button
                        type="button"
                        className={callQualityPrefs.mirrorSelf && callQualityPrefs.mirrorRemote ? 'active' : ''}
                        onClick={() => {
                          const next = !(callQualityPrefs.mirrorSelf && callQualityPrefs.mirrorRemote)
                          updateCallQualityPref({ mirrorSelf: next, mirrorRemote: next })
                        }}
                      >
                        <FlipHorizontal2 size={20} />
                        <span>Mirror {callQualityPrefs.mirrorSelf && callQualityPrefs.mirrorRemote ? 'On' : 'Off'}</span>
                      </button>
                    )}
                    {callMode === 'video' && cameraDevices.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          const next = cameraDevices.find(device => device.deviceId !== selectedCamera) ?? cameraDevices[0]
                          if (next) switchCamera(next.deviceId)
                          setShowCallMore(false)
                        }}
                      >
                        <SwitchCamera size={20} />
                        <span>Flip Cam</span>
                      </button>
                    )}
                    {callMode === 'video' && (
                      <button
                        type="button"
                        className={callQualityPrefs.fitMode === 'cover' ? 'active' : ''}
                        onClick={() => updateCallQualityPref({ fitMode: callQualityPrefs.fitMode === 'cover' ? 'contain' : 'cover' })}
                      >
                        <Scan size={20} />
                        <span>{callQualityPrefs.fitMode === 'cover' ? 'Fit View' : 'Fill View'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className={callChatOpen ? 'active' : ''}
                      onClick={() => { setShowCallMore(false); setCallChatOpen(v => !v) }}
                    >
                      <MessageSquare size={20} />
                      <span>Chat{callUnreadCount > 0 && !callChatOpen ? ` (${callUnreadCount})` : ''}</span>
                    </button>
                    {callMode === 'video' && (
                      <button
                        type="button"
                        className={screenSharing ? 'active' : ''}
                        onClick={() => { setShowCallMore(false); toggleScreenShare() }}
                      >
                        <ScreenShare size={20} />
                        <span>{screenSharing ? 'Stop Share' : 'Share'}</span>
                      </button>
                    )}
                    {callMode === 'video' && (
                      <button type="button" onClick={() => { setShowCallMore(false); toggleManualPip() }}>
                        <PictureInPicture2 size={20} />
                        <span>PiP</span>
                      </button>
                    )}
                    <button type="button" onClick={() => { setShowCallMore(false); toggleFullscreen() }}>
                      <Maximize2 size={20} />
                      <span>Full Screen</span>
                    </button>
                    <button
                      type="button"
                      className={showDeviceSettings ? 'active' : ''}
                      onClick={() => { setShowCallMore(false); setShowDeviceSettings(value => !value) }}
                    >
                      <Settings2 size={20} />
                      <span>Settings</span>
                    </button>
                    {user.role === 'Administrator' && callMode === 'video' && (
                      <button
                        type="button"
                        className={recording ? 'danger' : ''}
                        onClick={() => { setShowCallMore(false); recording ? stopRecording() : setShowRecordMenu(true) }}
                      >
                        <span className="rec-dot-label">{recording ? 'STOP' : 'REC'}</span>
                        <span>{recording ? 'Stop Rec' : 'Record'}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            <div className="call-controls">
              <button aria-label={micEnabled ? 'Mute microphone' : 'Unmute microphone'} title={micEnabled ? 'Mute mic' : 'Unmute mic'} className={micEnabled ? '' : 'off'} onClick={toggleMic}>{micEnabled ? <Mic size={20} /> : <MicOff size={20} />}</button>
              <button aria-label={remoteMuted ? 'Unmute call audio' : 'Mute call audio'} title={remoteMuted ? 'Unmute speaker' : 'Mute speaker'} className={remoteMuted ? 'off' : ''} onClick={toggleSpeakerMute}>{remoteMuted ? <VolumeX size={20} /> : <Volume2 size={20} />}</button>
              {callMode === 'audio' && <button aria-label="Switch to video call" title="Upgrade to video" onClick={upgradeCallToVideo}><Video size={20} /></button>}
              {callMode === 'video' && <button aria-label={cameraEnabled ? 'Turn camera off' : 'Turn camera on'} title={cameraEnabled ? 'Turn camera off' : 'Turn camera on'} className={cameraEnabled ? '' : 'off'} onClick={toggleCamera}>{cameraEnabled ? <Video size={20} /> : <VideoOff size={20} />}</button>}
              {callMode === 'video' && <button className={`desktop-call-only${callQualityPrefs.mirrorSelf && callQualityPrefs.mirrorRemote ? ' active' : ''}`} aria-label="Mirror video" title={callQualityPrefs.mirrorSelf || callQualityPrefs.mirrorRemote ? 'Turn off mirror' : 'Mirror video (left = left)'} onClick={() => { const next = !(callQualityPrefs.mirrorSelf && callQualityPrefs.mirrorRemote); updateCallQualityPref({ mirrorSelf: next, mirrorRemote: next }) }}><FlipHorizontal2 size={18} /></button>}
              <button
                type="button"
                aria-label="More call options"
                title="More options"
                className={`mobile-call-more-btn${showCallMore ? ' active' : ''}`}
                onClick={() => setShowCallMore(v => !v)}
              >
                <MoreVertical size={20} />
                {callUnreadCount > 0 && !callChatOpen && <span className="unread-dot">{callUnreadCount}</span>}
              </button>
              <button aria-label="End call" title="End call" className="end-call" onClick={() => endCall()}><PhoneOff size={20} /></button>
              {callMode === 'video' && cameraDevices.length > 1 && <button className="desktop-call-only" aria-label="Switch camera" title="Switch camera" onClick={() => { const next = cameraDevices.find(device => device.deviceId !== selectedCamera) ?? cameraDevices[0]; if (next) switchCamera(next.deviceId) }}><SwitchCamera size={18} /></button>}
              {callMode === 'video' && <button className={`desktop-call-only${callQualityPrefs.fitMode === 'cover' ? ' active' : ''}`} aria-label={callQualityPrefs.fitMode === 'cover' ? 'Fit full video' : 'Fill screen'} title={callQualityPrefs.fitMode === 'cover' ? 'Fit full video' : 'Fill screen'} onClick={() => updateCallQualityPref({ fitMode: callQualityPrefs.fitMode === 'cover' ? 'contain' : 'cover' })}><Scan size={18} /></button>}
              {callMode === 'video' && <button className={`desktop-call-only${screenSharing ? ' active' : ''}`} aria-label={screenSharing ? 'Stop screen sharing' : 'Share screen'} title={screenSharing ? 'Stop screen sharing' : 'Share screen'} onClick={toggleScreenShare}><ScreenShare size={19} /></button>}
              <button aria-label="Toggle in-call chat" title="In-call chat" className={`desktop-call-only pip-chat-btn${callChatOpen ? ' active' : ''}`} onClick={() => setCallChatOpen(v => !v)}>
                <MessageSquare size={18} />
                {callUnreadCount > 0 && !callChatOpen && <span className="unread-dot">{callUnreadCount}</span>}
              </button>
              {callMode === 'video' && <button className="desktop-call-only" aria-label="Picture in Picture" title="Picture in Picture" onClick={toggleManualPip}><PictureInPicture2 size={18} /></button>}
              <button className="desktop-call-only" aria-label="Enter full screen" title="Full screen" onClick={toggleFullscreen}><Maximize2 size={18} /></button>
              <button aria-label="Device settings" title="Device settings" className={`desktop-call-only${showDeviceSettings ? ' active' : ''}`} onClick={() => setShowDeviceSettings(value => !value)}><Settings2 size={18} /></button>
              {user.role === 'Administrator' && callMode === 'video' && <button aria-label={recording ? 'Stop recording' : 'Start recording'} title={recording ? 'Stop recording' : 'Choose what to record'} className={`desktop-call-only${recording ? ' recording' : ''}`} onClick={() => recording ? stopRecording() : setShowRecordMenu(v => !v)}>{recording ? 'STOP' : 'REC'}</button>}
            </div>
          </section>
        )}

        {incomingCall && (
          <div className="incoming-call" role="dialog" aria-label="Incoming call">
            <div className="incoming-avatar">{partnerInitial}</div>
            <div className="incoming-copy"><strong>{partnerDisplayName}</strong><p>Incoming {callMode} call</p></div>
            <div className="incoming-actions">
              <button className="mute-ring" aria-label={ringtoneMuted ? 'Unmute ringtone' : 'Mute ringtone'} title={ringtoneMuted ? 'Unmute ringtone' : 'Mute ringtone'} onClick={() => setRingtoneMuted(v => !v)}>{ringtoneMuted ? <VolumeX size={17} /> : <Volume2 size={17} />}</button>
              <button className="decline-call" aria-label="Reject call" title="Reject call" onClick={() => { const cid = pendingOfferRef.current?.callId ?? activeCallIdRef.current ?? undefined; if (signalingRef.current?.readyState === WebSocket.OPEN) signalingRef.current.send(JSON.stringify({ type: 'call_reject', to: partner, callId: cid })); pendingOfferRef.current = null; activeCallIdRef.current = null; pendingIceRef.current = []; setIncomingCall(false); setCallStatus('Call ended') }}><PhoneOff size={18} /></button>
              <button className="accept-call" aria-label="Accept call" title="Accept call" onClick={() => { const cid = pendingOfferRef.current?.callId ?? activeCallIdRef.current ?? undefined; setIncomingCall(false); setCallStatus('Connecting…'); if (signalingRef.current?.readyState === WebSocket.OPEN) signalingRef.current.send(JSON.stringify({ type: 'call_accept', to: partner, callId: cid })); startCall(pendingOfferRef.current?.mode ?? callMode) }}><Phone size={18} /></button>
            </div>
          </div>
        )}

        <div className="messages" ref={messagesRef} onScroll={handleMessageScroll} onClick={e => { if (e.target === e.currentTarget) { setActiveMessageId(null); setReactionPickerId(null) } }}>
          <div className="encryption-divider">
            <LockKeyhole size={12} /> {driveEnabled ? 'End-to-end encrypted · Synced with Google Drive' : 'Messages are encrypted on this device'}
            {disappearingMs > 0 && <span className="ttl-chip"><Clock size={11} /> {formatDisappearingLabel(disappearingMs)}</span>}
            {safetyCode && (
              <button
                type="button"
                className="safety-code-chip"
                onClick={() => setShowSafetyCode(v => !v)}
                aria-expanded={showSafetyCode}
                title="Verify end-to-end encryption safety code with your partner"
              >
                {showSafetyCode ? `Code: ${safetyCode}` : 'Verify E2E'}
              </button>
            )}
            {unreadableCount > 0 && (
              <button
                type="button"
                className="unreadable-toggle-chip"
                onClick={() => setHideUnreadable(v => !v)}
                title={hideUnreadable ? 'Show undecryptable placeholder messages' : 'Temporarily hide undecryptable placeholder messages (nothing is deleted)'}
              >
                {hideUnreadable ? `Show ${unreadableCount} hidden` : `Hide ${unreadableCount} unreadable`}
              </button>
            )}
          </div>
          {deliveryError && <div className="auth-error message-error">{deliveryError}</div>}
          {hiddenCount > 0 && (
            <button type="button" className="load-earlier-btn" onClick={() => setVisibleLimit(v => v + 50)}>
              Load earlier messages ({hiddenCount} more)
            </button>
          )}
          {renderedMessages.map((message, idx) => {
            const mediaUrl = mediaUrls[message.id]
            const fileMeta = message.fileMeta
            const previewKind = fileMeta ? inferPreviewKind(fileMeta.mimeType, fileMeta.name) : 'file'
            const isTransferring = Boolean(message.transferDirection)
            const isMine = message.sender === user.username
            const reactionEntries = Object.entries(message.reactions ?? {}).filter(([, list]) => list.length > 0)
            const dayLabel = dateLabelFor(message.sentAt)
            const prevDayLabel = idx > 0 ? dateLabelFor(renderedMessages[idx - 1].sentAt) : ''
            const showDateSep = Boolean(dayLabel && dayLabel !== prevDayLabel)
            const firstUrl = !fileMeta && !message.deleted && !parsePollMessage(message.text) ? extractFirstUrl(message.text) : null
            const parsedPoll = !fileMeta && !message.deleted ? parsePollMessage(message.text) : null
            const isUnreadStart = firstUnreadId === message.id
            return (
              <div key={message.id} className="msg-group-wrap">
                {showDateSep && <div className="date-separator"><span>{dayLabel}</span></div>}
                {isUnreadStart && <div className="unread-divider"><span>New messages</span></div>}
              <div
                id={`msg-${message.id}`}
                className={`message-row ${isMine ? 'sent' : 'received'}${activeMessageId === message.id ? ' actions-open' : ''}${message.text === 'Encrypted message' && !fileMeta && !message.deleted ? ' is-unreadable' : ''}`}
                onClick={e => {
                  if (message.deleted) return
                  const target = e.target as HTMLElement
                  if (target.closest('button, a, video, audio, input')) return
                  setActiveMessageId(prev => prev === message.id ? null : message.id)
                }}
                onTouchStart={e => {
                  if (message.deleted) return
                  const t = e.touches[0]
                  if (t) swipeStartRef.current = { id: message.id, x: t.clientX, y: t.clientY }
                }}
                onTouchEnd={e => {
                  const start = swipeStartRef.current
                  swipeStartRef.current = null
                  if (!start || start.id !== message.id || message.deleted) return
                  const t = e.changedTouches[0]
                  if (!t) return
                  const dx = t.clientX - start.x
                  const dy = Math.abs(t.clientY - start.y)
                  if (dx > 56 && dy < 40) {
                    setEditingMessageId(null)
                    setReplyTarget({ id: message.id, sender: message.sender, preview: fileMeta ? fileMeta.name : message.text.slice(0, 80), isMedia: Boolean(fileMeta) })
                  }
                }}
              >
                {!isMine && <div className="message-avatar">{((profiles[normalizeDisplaySender(message.sender) as AccountId] || normalizeDisplaySender(message.sender))[0] || '?').toUpperCase()}</div>}
                <div className="message-content">
                  <div className="bubble-wrap">
                    {!message.deleted && (
                      <div className="message-actions">
                        <button type="button" title="React" aria-label="Add reaction" onClick={() => setReactionPickerId(v => v === message.id ? null : message.id)}><SmilePlus size={13} /></button>
                        <button type="button" title="Reply" aria-label="Reply to message" onClick={() => { setEditingMessageId(null); setReplyTarget({ id: message.id, sender: message.sender, preview: fileMeta ? fileMeta.name : message.text.slice(0, 80), isMedia: Boolean(fileMeta) }) }}><CornerUpLeft size={13} /></button>
                        <button type="button" title={message.starred ? 'Unstar' : 'Star'} aria-label="Star message" className={message.starred ? 'starred-active' : undefined} onClick={() => toggleStarMessage(message)}><Star size={13} fill={message.starred ? 'currentColor' : 'none'} /></button>
                        {!fileMeta && <button type="button" title={copiedId === message.id ? 'Copied!' : 'Copy'} aria-label="Copy message" onClick={() => copyMessageText(message)}><Copy size={13} /></button>}
                        <button type="button" title={pinnedMessage?.id === message.id ? 'Unpin' : 'Pin'} aria-label="Pin message" onClick={() => togglePinMessage(message)}><Pin size={13} /></button>
                        {isMine && !fileMeta && <button type="button" title="Edit" aria-label="Edit message" onClick={() => startEditMessage(message)}><Pencil size={13} /></button>}
                        {isMine && <button type="button" title="Delete" aria-label="Delete message" onClick={() => deleteOwnMessage(message)}><Trash2 size={13} /></button>}
                      </div>
                    )}
                    {reactionPickerId === message.id && (
                      <div className="reaction-popover">
                        {QUICK_REACTIONS.map(em => (
                          <button key={em} type="button" onClick={() => toggleReaction(message.id, em)}>{em}</button>
                        ))}
                      </div>
                    )}
                    <div className="bubble">
                      {message.deleted ? (
                        <em className="deleted-text">Message deleted</em>
                      ) : (
                        <>
                          {message.replyTo && (
                            <button type="button" className="reply-quote" onClick={() => jumpToMessage(message.replyTo!.id)}>
                              <strong>{profiles[message.replyTo.sender] || message.replyTo.sender}</strong>
                              <span>{message.replyTo.isMedia ? `📎 ${message.replyTo.preview}` : message.replyTo.preview}</span>
                            </button>
                          )}
                          {fileMeta ? (
                            <div className="media-bubble">
                              {mediaUrl && !isTransferring && previewKind === 'image' && (
                                <button type="button" className="media-preview-btn" onClick={() => openLightboxForId(message.id)} title="View full screen">
                                  <img className="media-image" src={mediaUrl} alt={fileMeta.name} loading="lazy" decoding="async" />
                                </button>
                              )}
                              {mediaUrl && !isTransferring && previewKind === 'video' && (
                                <video className="media-video" src={mediaUrl} controls playsInline onDoubleClick={() => openLightboxForId(message.id)} />
                              )}
                              {mediaUrl && !isTransferring && previewKind === 'audio' && (
                                <audio className="media-audio" src={mediaUrl} controls />
                              )}
                              <div className="file-card">
                                <div className="file-card-icon">
                                  {fileMeta.isFolder ? <FolderArchive size={19} /> : <FileIcon size={19} />}
                                </div>
                                <div className="file-card-info">
                                  <strong title={fileMeta.name}>{fileMeta.name}</strong>
                                  <span>
                                    {formatBytes(fileMeta.size)}
                                    {fileMeta.isFolder && fileMeta.fileCount ? ` · ${fileMeta.fileCount} file${fileMeta.fileCount === 1 ? '' : 's'}` : ''}
                                    {isTransferring ? ` · ${message.transferDirection === 'sending' ? 'Sending' : 'Receiving'} ${message.transferProgress ?? 0}%` : ''}
                                  </span>
                                </div>
                                {isTransferring ? (
                                  <button className="file-action-button" aria-label="Cancel transfer" title="Cancel" onClick={() => cancelTransfer(message.id)}><X size={16} /></button>
                                ) : mediaUrl ? (
                                  <a className="file-action-button" href={mediaUrl} download={fileMeta.name} aria-label={`Download ${fileMeta.name}`} title="Download"><Download size={16} /></a>
                                ) : (driveEnabled || message.driveStored) ? (
                                  <button className="file-action-button" aria-label={`Load ${fileMeta.name} from Drive`} title="Load from Google Drive" onClick={() => loadDriveMedia(message)}><Download size={16} /></button>
                                ) : null}
                              </div>
                              {isTransferring && (
                                <div className="transfer-progress">
                                  <div className="transfer-progress-bar" style={{ width: `${message.transferProgress ?? 0}%` }} />
                                </div>
                              )}
                            </div>
                          ) : parsedPoll ? (
                            <PollBubbleCard poll={parsedPoll} myId={user.username} onVote={optIdx => handlePollVote(message.id, optIdx)} />
                          ) : message.text === 'Encrypted message' && !fileMeta ? (
                            <span className="unreadable-msg"><Lock size={12} /> Encrypted message</span>
                          ) : (
                            <>
                              <FormattedText text={message.text} />
                              {firstUrl && <LinkPreviewCard url={firstUrl} />}
                            </>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                  {reactionEntries.length > 0 && !message.deleted && (
                    <div className="reaction-chips">
                      {reactionEntries.map(([em, list]) => (
                        <button
                          key={em}
                          type="button"
                          className={`reaction-chip${list.includes(user.username) ? ' mine' : ''}`}
                          onClick={() => toggleReaction(message.id, em)}
                        >
                          {em} {list.length > 1 ? list.length : ''}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="message-meta">
                    {message.editedAt && !message.deleted && <span className="edited-tag">edited</span>}
                    {message.expiresAt && !message.deleted && <Clock size={10} />}
                    {formatConsistentTime(message.sentAt, message.time)}
                    {isMine && !message.deleted && (
                      <>
                        {message.status === 'failed' ? (
                          <span className="receipt-failed">Failed</span>
                        ) : message.status === 'pending' || message.status === 'sending' ? (
                          <><Clock size={11} className="receipt-sending" /> <span>{message.status === 'pending' ? 'Queued' : 'Sending'}</span></>
                        ) : message.status === 'sent' ? (
                          <><Check size={13} className="receipt-sent" /> <span>Sent</span></>
                        ) : (message.status === 'read' || message.readAt) ? (
                          <><CheckCheck size={13} className="receipt-read" /> <span>Read</span></>
                        ) : (
                          <><CheckCheck size={13} className="receipt-delivered" /> <span>Delivered</span></>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>
              </div>
            )
          })}
          {partnerTyping && <div className="typing-indicator"><span>{partnerDisplayName} is typing…</span></div>}
          <div ref={endRef} />
        </div>

        {!shouldFollowMessages && !callActive && (
          <button
            type="button"
            className="jump-bottom-btn"
            aria-label="Jump to latest messages"
            onClick={() => {
              endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
              setScrollUnread(0)
            }}
          >
            <ArrowDown size={16} />
            {scrollUnread > 0 && <span className="unread-dot">{scrollUnread}</span>}
          </button>
        )}

        {(replyTarget || editingMessageId) && !callActive && (
          <div className="composer-banner">
            <div>
              <strong>{editingMessageId ? 'Editing message' : `Replying to ${profiles[replyTarget!.sender] || replyTarget!.sender}`}</strong>
              {!editingMessageId && <span>{replyTarget!.isMedia ? `📎 ${replyTarget!.preview}` : replyTarget!.preview}</span>}
            </div>
            <button type="button" aria-label="Cancel" onClick={() => { setReplyTarget(null); setEditingMessageId(null); if (editingMessageId) setDraft('') }}><X size={15} /></button>
          </div>
        )}

        <footer className="composer">
          {showEmoji && (
            <div className="emoji-picker fav-picker">
              <div className="emoji-tabs three-tabs">
                <button type="button" className={emojiTab === 'emoji' ? 'active' : ''} onClick={() => setEmojiTab('emoji')}>Emoji</button>
                <button type="button" className={emojiTab === 'fav' ? 'active' : ''} onClick={() => setEmojiTab('fav')}>Saved</button>
                <button type="button" className={emojiTab === 'sticker' ? 'active' : ''} onClick={() => setEmojiTab('sticker')}>Stickers</button>
              </div>
              {emojiTab === 'emoji' ? (
                <div className="emoji-grid">
                  {['😀','😂','🥰','😍','😎','🤍','💜','🔥','✨','👍','🎉','🚀','🔒','😭','🥺','❤️','😘','🤗'].map(emoji => (
                    <button key={emoji} type="button" onClick={() => { handleDraftChange(draft + emoji); setShowEmoji(false) }}>{emoji}</button>
                  ))}
                </div>
              ) : emojiTab === 'fav' ? (
                <div className="fav-list">
                  {favorites.map(fav => (
                    <div key={fav} className="fav-row">
                      <button type="button" className="fav-insert" onClick={() => { handleDraftChange(draft ? `${draft} ${fav}` : fav); setShowEmoji(false) }}>{fav}</button>
                      <button type="button" className="fav-del" aria-label="Remove favorite" onClick={() => { const next = favorites.filter(x => x !== fav); setFavorites(next); saveFavorites(next) }}><X size={12} /></button>
                    </div>
                  ))}
                  <form className="fav-add" onSubmit={e => {
                    e.preventDefault()
                    const v = favInput.trim()
                    if (!v || favorites.includes(v)) return
                    const next = [...favorites, v]
                    setFavorites(next)
                    saveFavorites(next)
                    setFavInput('')
                  }}>
                    <input value={favInput} onChange={e => setFavInput(e.target.value)} placeholder="Save phrase…" maxLength={40} />
                    <button type="submit" aria-label="Save favorite"><Plus size={13} /></button>
                  </form>
                </div>
              ) : null}
              {emojiTab === 'sticker' && (
                <div className="sticker-picker-body">
                  <input
                    className="sticker-search-input"
                    value={stickerSearch}
                    onChange={e => setStickerSearch(e.target.value)}
                    placeholder="Search stickers…"
                    aria-label="Search stickers"
                  />
                  <div className="sticker-pack-tabs">
                    {(['penguins', 'hearts', 'cozy', 'mine'] as const).map(pk => (
                      <button key={pk} type="button" className={stickerPack === pk ? 'active' : ''} onClick={() => setStickerPack(pk)}>
                        {pk === 'mine' ? 'Mine' : pk[0].toUpperCase() + pk.slice(1)}
                      </button>
                    ))}
                  </div>
                  {stickerPack === 'mine' ? (
                    stickers.length === 0 ? (
                      <p className="empty-recordings">Draw a doodle or open any photo and tap <Sparkles size={11} className="inline-icon" /> to save it.</p>
                    ) : (
                      <div className="sticker-grid">
                        {stickers
                          .filter(st => !stickerSearch.trim() || st.name.toLowerCase().includes(stickerSearch.trim().toLowerCase()))
                          .map(st => (
                            <div key={st.id} className="sticker-tile">
                              <button
                                type="button"
                                className="sticker-send-btn"
                                title={`Send ${st.name}`}
                                onClick={async () => {
                                  setShowEmoji(false)
                                  const blob = dataUrlToBlob(st.dataUrl)
                                  await sendBlobTransfer(blob, { name: `sticker_${st.id.slice(0, 6)}.webp`, mimeType: blob.type || 'image/webp' })
                                }}
                              >
                                <img src={st.dataUrl} alt={st.name} loading="lazy" />
                              </button>
                              <button
                                type="button"
                                className="sticker-del-btn"
                                aria-label="Delete sticker"
                                onClick={() => { const next = stickers.filter(x => x.id !== st.id); setStickers(next); saveStickers(next) }}
                              >
                                <X size={10} />
                              </button>
                            </div>
                          ))}
                      </div>
                    )
                  ) : (
                    <div className="sticker-grid">
                      {CURATED_STICKERS
                        .filter(cs => cs.pack === stickerPack && (!stickerSearch.trim() || cs.name.toLowerCase().includes(stickerSearch.trim().toLowerCase())))
                        .map(cs => (
                          <div key={cs.id} className="sticker-tile">
                            <button
                              type="button"
                              className="sticker-send-btn"
                              title={cs.name}
                              onClick={async () => {
                                setShowEmoji(false)
                                const res = await fetch(cs.dataUrl)
                                const blob = await res.blob()
                                await sendBlobTransfer(blob, { name: `${cs.id}.svg`, mimeType: 'image/svg+xml' })
                              }}
                            >
                              <img src={cs.dataUrl} alt={cs.name} />
                            </button>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
          {showMediaMenu && (
            <div className="media-menu" role="menu" aria-label="Send media options">
              <button type="button" role="menuitem" onClick={() => { setShowMediaMenu(false); setShowCameraModal(true) }}>
                <div className="media-menu-icon"><Camera size={18} /></div>
                <div><strong>Camera</strong><span>Take photo or record video</span></div>
              </button>
              <button type="button" role="menuitem" onClick={() => fileInputRef.current?.click()}>
                <div className="media-menu-icon"><FileUp size={18} /></div>
                <div><strong>Send files / media</strong><span>Photos, videos, audio, any file</span></div>
              </button>
              <button type="button" role="menuitem" onClick={() => folderInputRef.current?.click()}>
                <div className="media-menu-icon"><FolderUp size={18} /></div>
                <div><strong>Send folder</strong><span>Any folder (packed as .zip)</span></div>
              </button>
              <button type="button" role="menuitem" onClick={() => { setShowMediaMenu(false); setShowDoodle(true) }}>
                <div className="media-menu-icon"><Brush size={18} /></div>
                <div><strong>Draw a doodle</strong><span>Live co-draw or send as image</span></div>
              </button>
              <button type="button" role="menuitem" onClick={() => { setShowMediaMenu(false); setShowPollModal(true) }}>
                <div className="media-menu-icon"><BarChart3 size={18} /></div>
                <div><strong>Create a poll</strong><span>Quick decision with live votes</span></div>
              </button>
              <button type="button" role="menuitem" onClick={() => { setShowMediaMenu(false); setScheduledError(''); setShowScheduled(true); refreshScheduledList() }}>
                <div className="media-menu-icon"><Clock size={18} /></div>
                <div><strong>Schedule message</strong><span>Any date, HH:MM:SS, no limit</span></div>
              </button>
            </div>
          )}
          <input ref={fileInputRef} className="hidden-file-input" type="file" multiple onChange={handleFileInputChange} />
          <input ref={folderInputRef} className="hidden-file-input" type="file" multiple {...({ webkitdirectory: '', directory: '' } as any)} onChange={handleFolderInputChange} />
          <button aria-label="Choose emoji" title="Choose emoji" className="emoji-button" onClick={() => { setShowMediaMenu(false); setShowEmoji(value => !value) }}>☺</button>
          <button aria-label="Send media, file, or folder" title="Send media, file, or folder" className={`attach-button${showMediaMenu ? ' active' : ''}`} onClick={() => { setShowEmoji(false); setShowMediaMenu(value => !value) }}><Paperclip size={18} /></button>
          <textarea
            ref={composerRef}
            value={draft}
            onChange={e => handleDraftChange(e.target.value)}
            onPaste={e => {
              const items = Array.from(e.clipboardData?.items || [])
              const imgFiles = items.filter(it => it.type.startsWith('image/')).map(it => it.getAsFile()).filter((f): f is File => Boolean(f))
              if (imgFiles.length > 0) {
                e.preventDefault()
                setMultiCaption('')
                setPendingFiles(imgFiles)
              }
            }}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                sendMessage()
                if (composerRef.current) composerRef.current.style.height = '42px'
              }
            }}
            placeholder={editingMessageId ? 'Edit your message…' : 'Write a secure message…'}
            rows={1}
          />
          <button
            type="button"
            aria-label="Schedule message"
            title="Schedule message (date & HH:MM:SS)"
            className="attach-button schedule-trigger-btn"
            onClick={() => { setShowEmoji(false); setShowMediaMenu(false); setScheduledError(''); setShowScheduled(true); refreshScheduledList() }}
          >
            <Clock size={17} />
            {scheduledItems.length > 0 && <span className="schedule-count-badge">{scheduledItems.length}</span>}
          </button>
          <button aria-label="Send message" title="Send message" className="send-button" onClick={() => { sendMessage(); if (composerRef.current) composerRef.current.style.height = '42px' }} disabled={!draft.trim()}><ArrowUp size={18} /></button>
        </footer>
      </section>

      {showMobileMenu && (
        <div className="mobile-menu-backdrop" role="dialog" aria-modal="true" aria-label="More actions" onClick={e => { if (e.target === e.currentTarget) setShowMobileMenu(false) }}>
          <div className="mobile-menu-sheet">
            <div className="settings-header">
              <div className="mobile-sheet-title">
                <div className="avatar small-avatar">{myInitial}</div>
                <div>
                  <strong>{myDisplayName}</strong>
                  <p><span className="online-dot" /> PengiVerse Menu</p>
                </div>
              </div>
              <button className="close-button" aria-label="Close menu" onClick={() => setShowMobileMenu(false)}><X size={18} /></button>
            </div>
            <div className="mobile-menu-grid">
              <button type="button" onClick={() => { setShowMobileMenu(false); openCallLogsModal() }}><PhoneCall size={19} /><span>Call History{unseenMissedCallCount > 0 ? ` (${unseenMissedCallCount})` : ''}</span></button>
              <button type="button" onClick={() => { setShowMobileMenu(false); setShowWatch(true) }}><Tv size={19} /><span>Watch Together</span></button>
              <button type="button" onClick={() => { setShowMobileMenu(false); setShowGames(true) }}><Gamepad2 size={19} /><span>Mini-Games</span></button>
              <button type="button" onClick={() => { setShowMobileMenu(false); setShowSpace(true) }}><CalendarHeart size={19} /><span>Our Space</span></button>
              <button type="button" onClick={() => { setShowMobileMenu(false); setShowGallery(true) }}><Images size={19} /><span>Media Gallery</span></button>
              <button type="button" onClick={() => { setShowMobileMenu(false); setShowDoodle(true) }}><Brush size={19} /><span>Doodle Pad</span></button>
              <button type="button" onClick={() => { setShowMobileMenu(false); openProfileSettings() }}><UserCog size={19} /><span>Settings</span></button>
              <button type="button" onClick={() => { setShowMobileMenu(false); setLockError(''); setIsLocked(true) }}><Lock size={19} /><span>Lock Chat</span></button>
              <button type="button" onClick={() => { setShowMobileMenu(false); setTheme(theme === 'dark' ? 'light' : 'dark') }}>{theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}<span>{theme === 'dark' ? 'Light Mode' : 'Dark Mode'}</span></button>
              <button type="button" onClick={() => { setShowMobileMenu(false); setShowMoodPicker(true) }}><SmilePlus size={19} /><span>Mood: {moods[user.username]?.emoji || '🟢'}</span></button>
              <button type="button" onClick={() => { setShowMobileMenu(false); setShowPollModal(true) }}><BarChart3 size={19} /><span>Create Poll</span></button>
              <button type="button" onClick={() => { setShowMobileMenu(false); setShowChangelog(true); setUnseenChangelog(false); markChangelogSeen() }}><Sparkles size={19} /><span>What&apos;s New{unseenChangelog ? ' ●' : ''}</span></button>
              <button type="button" onClick={() => { setShowMobileMenu(false); exportHistory() }}><Upload size={19} /><span>Export Chat</span></button>
              <label className="mobile-menu-label"><History size={19} /><span>Import Chat</span><input type="file" accept="application/json" style={{ display: 'none' }} onChange={e => { setShowMobileMenu(false); importHistory(e) }} /></label>
              <button type="button" className="danger-item" onClick={() => { setShowMobileMenu(false); setShowLogoutModal(true) }}><LogOut size={19} /><span>Log Out</span></button>
            </div>
            {user.role === 'Administrator' && recordings.length > 0 && (
              <div className="mobile-recordings-list">
                <div className="section-title"><span>Recordings</span><span>{recordings.length}</span></div>
                {recordings.map(recordingItem => (
                  <a key={recordingItem.url} href={recordingItem.url} download={recordingItem.name}><Download size={15} /> {recordingItem.name}</a>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {showProfileSettings && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Account settings" onClick={e => { if (e.target === e.currentTarget) setShowProfileSettings(false) }}>
          <div className="profile-settings-panel">
            <div className="settings-header">
              <h2>Account Settings</h2>
              <button className="close-button" aria-label="Close account settings" title="Close account settings" onClick={() => setShowProfileSettings(false)}><X size={18} /></button>
            </div>
            <div className="settings-content">
              <p className="profile-storage-note">
                {profilePersistence === 'drive'
                  ? 'Changes are saved encrypted to Google Drive and persist across restarts.'
                  : 'Google Drive is not yet connected: changes apply immediately and persist locally until the server restarts.'}
              </p>
              {profileError && <p className="auth-error profile-feedback">{profileError}</p>}
              {profileSuccess && <p className="profile-success profile-feedback">{profileSuccess}</p>}

              <form className="profile-form" onSubmit={saveDisplayName}>
                <div className="setting-group">
                  <label htmlFor="profile-display-name">Display name (also usable at login)</label>
                  <input
                    id="profile-display-name"
                    value={profileDisplayName}
                    onChange={e => setProfileDisplayName(e.target.value)}
                    placeholder={user.username}
                    maxLength={32}
                    disabled={profileBusy}
                  />
                </div>
                <button className="primary-button compact-button" type="submit" disabled={profileBusy}>
                  {profileBusy ? 'Saving…' : 'Save name'}
                </button>
              </form>

              <div className="profile-divider" />

              <form className="profile-form" onSubmit={e => saveLoginEmail(e, false)}>
                <div className="setting-group">
                  <label htmlFor="profile-login-email">Login email for Email OTP</label>
                  <input
                    id="profile-login-email"
                    type="email"
                    autoComplete="email"
                    value={profileEmail}
                    onChange={e => setProfileEmail(e.target.value)}
                    placeholder="you@gmail.com"
                    disabled={profileBusy || profileEmailLocked}
                  />
                  {profileEmailLocked ? (
                    <span className="otp-info-note"><LockKeyhole size={11} className="inline-icon" /> Locked to your authorized email by server policy. No other email can sign in.</span>
                  ) : profileEmailSource === 'env' ? (
                    <span className="otp-info-note">Using default from Render env var. Saving here overrides it.</span>
                  ) : null}
                  {emailOtpEnabled === false && (
                    <span className="otp-info-note">Server Gmail sender not configured yet (set <code>GMAIL_REFRESH_TOKEN</code> on Render).</span>
                  )}
                </div>
                {!profileEmailLocked && (
                  <>
                    <div className="setting-group">
                      <label htmlFor="profile-email-password">Current password (required to change email)</label>
                      <input
                        id="profile-email-password"
                        type="password"
                        autoComplete="current-password"
                        value={profileEmailPassword}
                        onChange={e => setProfileEmailPassword(e.target.value)}
                        placeholder="Confirm with current password"
                        disabled={profileBusy}
                      />
                    </div>
                    <div className="pin-row">
                      <button className="primary-button compact-button" type="submit" disabled={profileBusy} style={{ flex: 1 }}>
                        {profileBusy ? 'Saving…' : 'Save email'}
                      </button>
                      {profileEmailSource === 'profile' && (
                        <button
                          type="button"
                          className="secondary-button"
                          disabled={profileBusy}
                          onClick={e => saveLoginEmail(e, true)}
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </>
                )}
              </form>

              <div className="profile-divider" />

              <form className="profile-form" onSubmit={saveNewPassword}>
                <div className="setting-group">
                  <label htmlFor="profile-current-password">Current password</label>
                  <input
                    id="profile-current-password"
                    type="password"
                    autoComplete="current-password"
                    value={currentPasswordInput}
                    onChange={e => setCurrentPasswordInput(e.target.value)}
                    placeholder="Enter current password"
                    disabled={profileBusy}
                  />
                </div>
                <div className="setting-group">
                  <label htmlFor="profile-new-password">New password</label>
                  <input
                    id="profile-new-password"
                    type="password"
                    autoComplete="new-password"
                    value={newPasswordInput}
                    onChange={e => setNewPasswordInput(e.target.value)}
                    placeholder="At least 6 characters"
                    disabled={profileBusy}
                  />
                </div>
                <div className="setting-group">
                  <label htmlFor="profile-confirm-password">Confirm new password</label>
                  <input
                    id="profile-confirm-password"
                    type="password"
                    autoComplete="new-password"
                    value={confirmPasswordInput}
                    onChange={e => setConfirmPasswordInput(e.target.value)}
                    placeholder="Re-enter new password"
                    disabled={profileBusy}
                  />
                </div>
                <button className="primary-button compact-button" type="submit" disabled={profileBusy}>
                  {profileBusy ? 'Updating…' : 'Update password'}
                </button>
              </form>

              <div className="profile-divider" />

              <div className="profile-form">
                <div className="setting-group">
                  <label>Accent color</label>
                  <div className="swatch-row">
                    {ACCENT_PRESETS.map(preset => (
                      <button
                        key={preset.id}
                        type="button"
                        className={`accent-swatch${preferences.accent === preset.id ? ' active' : ''}`}
                        style={{ background: preset.color }}
                        title={preset.label}
                        aria-label={`Accent ${preset.label}`}
                        onClick={() => updatePreference({ accent: preset.id as AccentId })}
                      />
                    ))}
                  </div>
                </div>
                <div className="setting-group">
                  <label htmlFor="pref-wallpaper">Chat wallpaper</label>
                  <select
                    id="pref-wallpaper"
                    value={preferences.wallpaper}
                    onChange={e => updatePreference({ wallpaper: e.target.value as WallpaperId })}
                  >
                    {WALLPAPER_PRESETS.map(wp => (
                      <option key={wp.id} value={wp.id}>{wp.label}</option>
                    ))}
                  </select>
                  <div className="pin-row">
                    <label className="secondary-button" style={{ flex: 1, cursor: 'pointer' }}>
                      <Upload size={14} /> Upload custom wallpaper
                      <input type="file" accept="image/*" style={{ display: 'none' }} onChange={handleCustomWallpaperUpload} />
                    </label>
                    {customWallpaper && (
                      <button type="button" className="secondary-button" onClick={clearCustomWallpaper}>Reset</button>
                    )}
                  </div>
                </div>
                <div className="setting-group">
                  <label htmlFor="pref-theme-mode">Appearance</label>
                  <select id="pref-theme-mode" value={displayPrefs.themeMode} onChange={e => updateDisplayPref({ themeMode: e.target.value as DisplayPrefs['themeMode'] })}>
                    <option value="dark">Dark (default)</option>
                    <option value="light">Light</option>
                    <option value="system">Follow system</option>
                  </select>
                </div>
                <div className="account-actions-row">
                  <div className="setting-group">
                    <label htmlFor="pref-font-size">Font size</label>
                    <select id="pref-font-size" value={displayPrefs.fontSize} onChange={e => updateDisplayPref({ fontSize: e.target.value as DisplayPrefs['fontSize'] })}>
                      <option value="small">Small</option>
                      <option value="default">Default</option>
                      <option value="large">Large</option>
                    </select>
                  </div>
                  <div className="setting-group">
                    <label htmlFor="pref-density">Bubble density</label>
                    <select id="pref-density" value={displayPrefs.density} onChange={e => updateDisplayPref({ density: e.target.value as DisplayPrefs['density'] })}>
                      <option value="cozy">Cozy</option>
                      <option value="compact">Compact</option>
                    </select>
                  </div>
                </div>
                <div className="setting-group">
                  <label htmlFor="pref-disappearing">Disappearing messages (shared)</label>
                  <select
                    id="pref-disappearing"
                    value={String(disappearingMs)}
                    onChange={e => updateDisappearingMode(Number(e.target.value))}
                  >
                    {DISAPPEARING_OPTIONS.map(opt => (
                      <option key={opt.ms} value={String(opt.ms)}>{opt.label}</option>
                    ))}
                  </select>
                </div>
                <div className="setting-group">
                  <label htmlFor="pref-idle-lock">Auto-lock after idle</label>
                  <select
                    id="pref-idle-lock"
                    value={String(lockSettings.idleMinutes)}
                    onChange={e => {
                      const idleMinutes = Number(e.target.value) as 0 | 1 | 5 | 15
                      const next = { ...lockSettings, idleMinutes }
                      setLockSettings(next)
                      saveLockSettings(next)
                    }}
                  >
                    <option value="0">Off</option>
                    <option value="1">1 minute</option>
                    <option value="5">5 minutes</option>
                    <option value="15">15 minutes</option>
                  </select>
                </div>
                <div className="setting-group">
                  <label htmlFor="pref-pin">App lock PIN (this device, 4–6 digits)</label>
                  <div className="pin-row">
                    <input
                      id="pref-pin"
                      type="password"
                      inputMode="numeric"
                      maxLength={6}
                      value={pinDraft}
                      onChange={e => setPinDraft(e.target.value.replace(/\D/g, ''))}
                      placeholder={lockSettings.pinHash ? 'PIN set — enter new to replace' : 'Optional PIN'}
                    />
                    <button type="button" className="secondary-button" onClick={handleSavePin}>Set PIN</button>
                    {lockSettings.pinHash && <button type="button" className="secondary-button" onClick={handleClearPin}>Clear</button>}
                  </div>
                </div>
                <div className="setting-group">
                  <label htmlFor="pref-vault-passphrase">Zero-knowledge vault passphrase (optional · memory only)</label>
                  <div className="pin-row">
                    <input
                      id="pref-vault-passphrase"
                      type="password"
                      value={vaultPassphraseDraft}
                      onChange={e => setVaultPassphraseDraft(e.target.value)}
                      placeholder={vaultPassphraseActive ? 'Active — enter new to replace' : 'Server-blind passphrase'}
                    />
                    <button type="button" className="secondary-button" onClick={saveCustomVaultPassphrase}>Set</button>
                    {vaultPassphraseActive && <button type="button" className="secondary-button" onClick={clearCustomVaultPassphrase}>Off</button>}
                  </div>
                </div>
                <div className="setting-group">
                  <label htmlFor="pref-ringtone">Incoming call ringtone</label>
                  <div className="pin-row">
                    <select
                      id="pref-ringtone"
                      value={ringtoneStyle}
                      onChange={e => {
                        const s = e.target.value as RingtoneStyle
                        setRingtoneStyle(s)
                        saveRingtoneStyle(s)
                      }}
                    >
                      {RINGTONE_OPTIONS.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
                    </select>
                    <button type="button" className="secondary-button" onClick={() => startRingtone(ringtoneStyle, false)}>Preview</button>
                  </div>
                </div>
                <div className="setting-group">
                  <label>Notifications &amp; Push</label>
                  <button
                    type="button"
                    className="secondary-button notif-button"
                    onClick={async () => {
                      if (sessionTokenRef.current && apiBaseRef.current) {
                        const res = await subscribeWebPush(apiBaseRef.current, sessionTokenRef.current)
                        setPushStatus(res)
                        setNotifState(typeof Notification === 'undefined' ? 'unsupported' : Notification.permission)
                      } else {
                        const perm = await requestNotificationPermission()
                        setNotifState(perm)
                      }
                    }}
                  >
                    {pushStatus === 'subscribed' ? <><Bell size={15} /> Background Web Push enabled</> : notifState === 'granted' ? <><Bell size={15} /> Browser alerts enabled</> : notifState === 'denied' ? <><BellOff size={15} /> Blocked in browser settings</> : notifState === 'unsupported' ? 'Not supported in this browser' : <><Bell size={15} /> Enable alerts &amp; Web Push</>}
                  </button>
                  <label className="check-row" style={{ marginTop: 6 }}>
                    <input
                      type="checkbox"
                      checked={msgChimeEnabled}
                      onChange={e => {
                        setMsgChimeEnabled(e.target.checked)
                        saveMessageChimeEnabled(e.target.checked)
                      }}
                    />
                    Play subtle chime for background messages
                  </label>
                </div>
                <div className="setting-group">
                  <label>Active Devices ({activeSessions.length || 1})</label>
                  <div className="active-devices-list">
                    {activeSessions.length === 0 ? (
                      <div className="active-device-row">
                        <span>{detectDeviceLabel()}</span>
                        <span className="date-badge">This device</span>
                      </div>
                    ) : activeSessions.map(sess => (
                      <div key={sess.id} className="active-device-row">
                        <div>
                          <strong>{sess.deviceLabel}</strong>
                          <small>Connected {new Date(sess.connectedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small>
                        </div>
                        {sess.id === currentSocketId && <span className="date-badge">This device</span>}
                      </div>
                    ))}
                  </div>
                </div>
                <div className="profile-divider" />
                <div className="account-actions-row">
                  <button type="button" className="secondary-button" onClick={handleRevokeOtherDevices}>
                    <LogOut size={14} /> Log out other devices
                  </button>
                  <button type="button" className="secondary-button" onClick={handleDownloadFullBackup}>
                    <Download size={14} /> Full backup
                  </button>
                </div>
                <button type="button" className="secondary-button" onClick={handleClearLocalCache} style={{ width: '100%' }}>
                  <Trash2 size={14} /> Clear local cache on this device
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showWatch && (
        <WatchTogetherModal
          state={watchState}
          playlist={space.playlist || []}
          reactions={watchReactions}
          driveEnabled={driveEnabled}
          driveVideos={watchDriveVideos}
          driveLoading={watchDriveLoading}
          driveUploadPct={watchDriveUploadPct}
          driveError={watchDriveError}
          resolveWatchUrl={resolveWatchUrl}
          onRefreshDriveVideos={refreshWatchVideos}
          onUploadDriveVideo={uploadWatchVideo}
          onDeleteDriveVideo={deleteWatchVideo}
          onAddTrack={handleAddPlaylistTrack}
          onRemoveTrack={handleRemovePlaylistTrack}
          onReact={handleWatchReact}
          onSync={handleWatchSync}
          onClose={() => setShowWatch(false)}
        />
      )}

      {showDoodle && (
        <DoodlePadModal
          incomingStroke={incomingStroke}
          onLiveStroke={handleLiveStroke}
          onSend={sendDoodleBlob}
          onSaveSticker={blob => saveBlobAsSticker(blob, 'Doodle sticker')}
          onClose={() => setShowDoodle(false)}
        />
      )}

      {showGames && (
        <MiniGamesModal
          myId={user.username}
          myName={myDisplayName}
          partnerName={partnerDisplayName}
          allScores={space.scores || DEFAULT_GAME_SCORES}
          game={gameState}
          c4={c4State}
          rps={rpsState}
          memory={memoryState}
          promptIdx={promptIdx}
          onMove={handleGameMove}
          onReset={handleGameReset}
          onC4Drop={handleC4Drop}
          onC4Reset={handleC4Reset}
          onRpsPick={handleRpsPick}
          onRpsReset={handleRpsReset}
          onMemoryFlip={handleMemoryFlip}
          onMemoryReset={handleMemoryReset}
          onNextPrompt={handleNextPrompt}
          onSendPrompt={sendPromptToChat}
          onClose={() => setShowGames(false)}
        />
      )}

      {showSpace && (
        <SpaceDrawer
          space={space}
          persisted={profilePersistence}
          saving={spaceSaving}
          starredItems={starredSummaries}
          memories={memorySummaries}
          senderName={id => profiles[id] || id}
          onSave={saveSharedSpace}
          onJumpToMessage={jumpToMessage}
          onForwardStarred={txt => setDraft(txt)}
          onUnstar={id => {
            const target = messages.find(m => m.id === id)
            if (target) toggleStarMessage(target)
          }}
          onOpenMemory={openLightboxForId}
          onAnswerDailyQuestion={txt => setDraft(txt)}
          onClose={() => setShowSpace(false)}
        />
      )}

      {showPollModal && (
        <PollCreateModal onCreate={handleCreatePoll} onClose={() => setShowPollModal(false)} />
      )}

      {showScheduled && (
        <ScheduledMessagesModal
          initialDraft={draft}
          items={scheduledItems}
          driveEnabled={driveEnabled}
          busy={scheduledBusy}
          error={scheduledError}
          onSchedule={handleScheduleMessage}
          onUpdate={handleUpdateScheduled}
          onSendNow={handleSendScheduledNow}
          onDelete={handleDeleteScheduled}
          onClose={() => setShowScheduled(false)}
        />
      )}

      {showChangelog && (
        <ChangelogModal onClose={() => setShowChangelog(false)} />
      )}

      {showMoodPicker && (
        <MoodPickerModal
          current={moods[user.username] || { emoji: '🟢', label: 'Available' }}
          onSave={saveMood}
          onClose={() => setShowMoodPicker(false)}
        />
      )}

      {pendingFiles.length > 0 && (
        <MultiSendModal
          files={pendingFiles}
          compressImages={compressImages}
          caption={multiCaption}
          onToggleCompress={setCompressImages}
          onCaptionChange={setMultiCaption}
          onRemove={idx => setPendingFiles(prev => prev.filter((_, i) => i !== idx))}
          onSend={handleSendPendingFiles}
          onClose={() => { setPendingFiles([]); setMultiCaption('') }}
        />
      )}

      {lightboxIndex !== null && lightboxItems.length > 0 && (
        <LightboxModal
          items={lightboxItems}
          index={lightboxIndex}
          onChangeIndex={setLightboxIndex}
          onSaveSticker={async item => {
            try {
              const r = await fetch(item.url)
              const b = await r.blob()
              await saveBlobAsSticker(b, item.name)
            } catch { /* ignore */ }
          }}
          onClose={() => setLightboxIndex(null)}
        />
      )}

      {showGallery && (
        <MediaGalleryDrawer
          items={galleryItems}
          mediaUrls={mediaUrls}
          driveEnabled={driveEnabled}
          quota={driveQuota}
          senderName={id => profiles[id] || id}
          onLoadDrive={id => {
            const target = messages.find(m => m.id === id)
            if (target) loadDriveMedia(target)
          }}
          onDeleteMedia={deleteMediaFromDrive}
          onClose={() => setShowGallery(false)}
        />
      )}

      {isLocked && (
        <LockOverlay
          hasPin={Boolean(lockSettings.pinHash)}
          error={lockError}
          onUnlock={handleUnlock}
        />
      )}

      {showCallLogs && (
        <CallLogModal
          logs={callLogs}
          myId={user.username}
          partnerName={partnerDisplayName}
          loading={callLogsLoading}
          error={callLogsError}
          onRefresh={refreshCallLogs}
          onCallBack={mode => startCall(mode)}
          onDelete={deleteCallLogEntry}
          onClearAll={clearAllCallLogs}
          onClose={() => setShowCallLogs(false)}
        />
      )}

      {showCameraModal && (
        <CameraCaptureModal
          onCapture={file => {
            setShowCameraModal(false)
            setMultiCaption('')
            setPendingFiles([file])
          }}
          onClose={() => setShowCameraModal(false)}
        />
      )}

      {showLogoutModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Log out" onClick={e => { if (e.target === e.currentTarget) setShowLogoutModal(false) }}>
          <div className="gallery-panel logout-modal-panel">
            <div className="settings-header">
              <h2><LogOut size={17} className="inline-icon" /> Log out</h2>
              <button type="button" className="close-button" aria-label="Close log out dialog" onClick={() => setShowLogoutModal(false)}><X size={18} /></button>
            </div>
            <div className="settings-content logout-modal-body">
              <p className="logout-modal-desc">Choose where you want to sign out of <strong>{myDisplayName}</strong>.</p>
              <button type="button" className="primary-button logout-choice-btn" onClick={() => handleLogout(false)}>
                <LogOut size={16} /> Log out from this device
              </button>
              <button type="button" className="danger-button logout-choice-btn" onClick={() => handleLogout(true)}>
                <LogOut size={16} /> Log out from all devices
              </button>
              <span className="logout-modal-note">Logging out from all devices signs out your PC, phone, and every browser tab immediately.</span>
              <button type="button" className="secondary-button" onClick={() => setShowLogoutModal(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {showDeviceSettings && (
        <div className="device-settings-panel">
          <div className="settings-header">
            <h2>Device Settings</h2>
            <button className="close-button" aria-label="Close device settings" title="Close device settings" onClick={() => setShowDeviceSettings(false)}><X size={18} /></button>
          </div>
          <div className="settings-content">
            <div className="setting-group">
              <label>Camera</label>
              <select aria-label="Camera device" title="Camera device" value={selectedCamera} onChange={e => setSelectedCamera(e.target.value)}>
                <option value="">Default camera</option>
                {cameraDevices.map(device => <option key={device.deviceId} value={device.deviceId}>{device.label}</option>)}
              </select>
            </div>
            <div className="setting-group">
              <label>Microphone</label>
              <select aria-label="Microphone device" title="Microphone device" value={selectedMicrophone} onChange={e => setSelectedMicrophone(e.target.value)}>
                <option value="">Default microphone</option>
                {microphoneDevices.map(device => <option key={device.deviceId} value={device.deviceId}>{device.label}</option>)}
              </select>
            </div>
            <div className="setting-group">
              <label>Speaker</label>
              <select aria-label="Speaker device" title="Speaker device" value={selectedSpeaker} onChange={e => setSelectedSpeaker(e.target.value)}>
                <option value="">Default speaker</option>
                {speakerDevices.map(device => <option key={device.deviceId} value={device.deviceId}>{device.label}</option>)}
              </select>
            </div>
            <div className="setting-group">
              <label>Video Quality</label>
              <select
                aria-label="Video quality preset"
                value={callQualityPrefs.videoPreset}
                onChange={e => updateCallQualityPref({ videoPreset: e.target.value as VideoQualityPreset })}
              >
                <option value="auto">Smart Smooth — Auto-adaptive (Recommended, zero lag)</option>
                <option value="smooth">Ultra Smooth (480p · 24fps, best for mobile / TURN)</option>
                <option value="720p">Crisp HD (720p · 30fps)</option>
                <option value="1080p">Full HD (1080p · 30fps, fast Wi-Fi)</option>
                <option value="max">Max HD (1080p · 30fps · 4 Mbps, fast Wi-Fi)</option>
              </select>
            </div>
            <div className="setting-group">
              <label>Audio Engine</label>
              <select
                aria-label="Audio mode preset"
                value={callQualityPrefs.audioMode}
                onChange={e => updateCallQualityPref({ audioMode: e.target.value as AudioModePreset })}
              >
                <option value="voice_pro">Voice Pro — Noise Cancel + Clarity EQ</option>
                <option value="studio">Studio Clear — Wideband Stereo (128 kbps)</option>
                <option value="natural">Natural — Raw Microphone</option>
              </select>
              {callActive && (
                <div className="mic-meter-wrap" aria-label="Live microphone input level">
                  <div className="mic-meter-fill" style={{ width: `${Math.round(liveMicLevel * 100)}%` }} />
                </div>
              )}
            </div>
            <div className="setting-group">
              <label>Noise Cancellation &amp; Voice DSP</label>
              <label className="check-row"><input type="checkbox" checked={audioPrefs.echoCancellation} onChange={e => updateAudioPref({ echoCancellation: e.target.checked })} /> Echo cancellation</label>
              <label className="check-row"><input type="checkbox" checked={audioPrefs.noiseSuppression} onChange={e => updateAudioPref({ noiseSuppression: e.target.checked })} /> Noise suppression</label>
              <label className="check-row"><input type="checkbox" checked={callQualityPrefs.autoGainControl} onChange={e => updateCallQualityPref({ autoGainControl: e.target.checked })} /> Auto gain control</label>
              <label className="check-row"><input type="checkbox" checked={callQualityPrefs.highPassFilter} onChange={e => updateCallQualityPref({ highPassFilter: e.target.checked })} /> Hum &amp; wind cut (85 Hz filter)</label>
              <label className="check-row"><input type="checkbox" checked={callQualityPrefs.noiseGate} onChange={e => updateCallQualityPref({ noiseGate: e.target.checked })} /> Smart adaptive noise gate</label>
              <label className="check-row"><input type="checkbox" checked={callQualityPrefs.voiceClarityEq} onChange={e => updateCallQualityPref({ voiceClarityEq: e.target.checked })} /> Voice clarity EQ</label>
              <label className="check-row"><input type="checkbox" checked={callQualityPrefs.compressor} onChange={e => updateCallQualityPref({ compressor: e.target.checked })} /> Auto-level voice compressor</label>
            </div>
            <div className="setting-group">
              <label>Video Look</label>
              <label className="check-row"><input type="checkbox" checked={callQualityPrefs.mirrorSelf} onChange={e => updateCallQualityPref({ mirrorSelf: e.target.checked })} /> Mirror my camera preview (left = left)</label>
              <label className="check-row"><input type="checkbox" checked={callQualityPrefs.mirrorRemote} onChange={e => updateCallQualityPref({ mirrorRemote: e.target.checked })} /> Mirror partner video (left = left)</label>
              <label className="check-row"><input type="checkbox" checked={callQualityPrefs.vividVideo} onChange={e => updateCallQualityPref({ vividVideo: e.target.checked })} /> Vivid contrast &amp; color boost</label>
              <label className="check-row"><input type="checkbox" checked={audioPrefs.privacyBlur} onChange={e => updateAudioPref({ privacyBlur: e.target.checked })} /> Soft privacy blur (my video)</label>
            </div>
            <button className="primary-button" onClick={async () => {
              setShowDeviceSettings(false)
              if (selectedCamera) await switchCamera(selectedCamera)
              if (selectedMicrophone) await switchMicrophone(selectedMicrophone)
              if (selectedSpeaker) await switchSpeaker(selectedSpeaker)
            }}>Apply</button>
          </div>
        </div>
      )}
    </main>
  )
}

export default App

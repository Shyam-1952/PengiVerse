export type AccentId = 'indigo' | 'rose' | 'emerald' | 'ocean' | 'amber' | 'slate'
export type WallpaperId = 'clean' | 'aurora' | 'dusk' | 'grid' | 'custom'
export type ReactionMap = Record<string, string[]>

export type ReplyRef = {
  id: string
  sender: 'Admin' | 'Penguin'
  preview: string
  isMedia?: boolean
}

export type UserPreferences = {
  accent: AccentId
  wallpaper: WallpaperId
}

export type LockSettings = {
  enabled: boolean
  idleMinutes: 0 | 1 | 5 | 15
  pinHash: string
}

export const QUICK_REACTIONS = ['❤️', '😂', '👍', '🔥', '😮', '😢']

export const ACCENT_PRESETS: { id: AccentId; label: string; color: string; strong: string }[] = [
  { id: 'indigo', label: 'Indigo', color: '#7c72f2', strong: '#6258c9' },
  { id: 'rose', label: 'Rose', color: '#e15b7f', strong: '#be3d62' },
  { id: 'emerald', label: 'Emerald', color: '#39b885', strong: '#259166' },
  { id: 'ocean', label: 'Ocean', color: '#3b9be8', strong: '#2375bd' },
  { id: 'amber', label: 'Amber', color: '#e09a36', strong: '#b9751b' },
  { id: 'slate', label: 'Slate', color: '#7b87a8', strong: '#596480' },
]

export const WALLPAPER_PRESETS: { id: WallpaperId; label: string }[] = [
  { id: 'aurora', label: 'Aurora' },
  { id: 'dusk', label: 'Dusk' },
  { id: 'grid', label: 'Subtle Grid' },
  { id: 'clean', label: 'Minimal' },
  { id: 'custom', label: 'Custom Image' },
]

export type UserMood = {
  emoji: string
  label: string
  updatedAt?: number
}

export const MOOD_PRESETS: { emoji: string; label: string }[] = [
  { emoji: '🟢', label: 'Available' },
  { emoji: '☕', label: 'Working' },
  { emoji: '😴', label: 'Sleepy' },
  { emoji: '🎬', label: 'Free tonight' },
  { emoji: '💬', label: 'Miss you' },
  { emoji: '🍜', label: 'Hungry' },
  { emoji: '🎧', label: 'Vibing' },
]

export type StickerItem = {
  id: string
  name: string
  dataUrl: string
  createdAt: number
}

export type AudioPrefs = {
  echoCancellation: boolean
  noiseSuppression: boolean
  privacyBlur: boolean
}

const CUSTOM_WALLPAPER_KEY = 'pengiverse-custom-wallpaper'
const STICKERS_KEY = 'pengiverse-stickers'
const AUDIO_PREFS_KEY = 'pengiverse-audio-prefs'

export function loadCustomWallpaper(): string {
  try { return localStorage.getItem(CUSTOM_WALLPAPER_KEY) || '' } catch { return '' }
}

export function saveCustomWallpaper(dataUrl: string) {
  try {
    if (dataUrl) localStorage.setItem(CUSTOM_WALLPAPER_KEY, dataUrl)
    else localStorage.removeItem(CUSTOM_WALLPAPER_KEY)
  } catch { /* quota */ }
}

export function loadStickers(): StickerItem[] {
  try {
    const raw = localStorage.getItem(STICKERS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed)
      ? parsed.filter((s): s is StickerItem => Boolean(s && typeof s.id === 'string' && typeof s.dataUrl === 'string')).slice(0, 24)
      : []
  } catch { return [] }
}

export function saveStickers(list: StickerItem[]) {
  try { localStorage.setItem(STICKERS_KEY, JSON.stringify(list.slice(0, 24))) } catch { /* quota */ }
}

export function loadAudioPrefs(): AudioPrefs {
  try {
    const raw = localStorage.getItem(AUDIO_PREFS_KEY)
    if (!raw) return { echoCancellation: true, noiseSuppression: true, privacyBlur: false }
    const parsed = JSON.parse(raw) as Partial<AudioPrefs>
    return {
      echoCancellation: parsed.echoCancellation !== false,
      noiseSuppression: parsed.noiseSuppression !== false,
      privacyBlur: Boolean(parsed.privacyBlur),
    }
  } catch {
    return { echoCancellation: true, noiseSuppression: true, privacyBlur: false }
  }
}

export function saveAudioPrefs(prefs: AudioPrefs) {
  try { localStorage.setItem(AUDIO_PREFS_KEY, JSON.stringify(prefs)) } catch { /* ignore */ }
}

export async function compressImageToBlob(
  file: Blob,
  options: { maxDim?: number; quality?: number; mimeType?: string } = {},
): Promise<Blob> {
  const maxDim = options.maxDim ?? 1600
  const quality = options.quality ?? 0.78
  const mimeType = options.mimeType ?? 'image/jpeg'
  if (typeof createImageBitmap !== 'function') return file
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height, 1))
  const w = Math.max(1, Math.round(bitmap.width * scale))
  const h = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    bitmap.close()
    return file
  }
  ctx.drawImage(bitmap, 0, 0, w, h)
  bitmap.close()
  return await new Promise<Blob>(resolve => {
    canvas.toBlob(b => resolve(b || file), mimeType, quality)
  })
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const [header, b64] = dataUrl.split(',')
  const mime = header?.match(/data:([^;]+)/)?.[1] || 'image/webp'
  const bin = atob(b64 || '')
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i)
  return new Blob([out], { type: mime })
}

export const DISAPPEARING_OPTIONS: { ms: number; label: string }[] = [
  { ms: 0, label: 'Off' },
  { ms: 24 * 60 * 60 * 1000, label: '24 hours' },
  { ms: 7 * 24 * 60 * 60 * 1000, label: '7 days' },
]

const PREFS_STORAGE_KEY = 'pengiverse-prefs'
const LOCK_STORAGE_KEY = 'pengiverse-lock'

export function loadLocalPreferences(): UserPreferences {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY)
    if (!raw) return { accent: 'indigo', wallpaper: 'aurora' }
    const parsed = JSON.parse(raw) as Partial<UserPreferences>
    const accent = ACCENT_PRESETS.some(p => p.id === parsed.accent) ? parsed.accent! : 'indigo'
    const wallpaper = WALLPAPER_PRESETS.some(p => p.id === parsed.wallpaper) ? parsed.wallpaper! : 'aurora'
    return { accent, wallpaper }
  } catch {
    return { accent: 'indigo', wallpaper: 'aurora' }
  }
}

export function saveLocalPreferences(prefs: UserPreferences) {
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs))
  } catch { /* storage unavailable */ }
}

export function loadLockSettings(): LockSettings {
  try {
    const raw = localStorage.getItem(LOCK_STORAGE_KEY)
    if (!raw) return { enabled: false, idleMinutes: 0, pinHash: '' }
    const parsed = JSON.parse(raw) as Partial<LockSettings>
    const idleMinutes = ([0, 1, 5, 15].includes(Number(parsed.idleMinutes)) ? Number(parsed.idleMinutes) : 0) as 0 | 1 | 5 | 15
    return {
      enabled: Boolean(parsed.enabled),
      idleMinutes,
      pinHash: typeof parsed.pinHash === 'string' ? parsed.pinHash : '',
    }
  } catch {
    return { enabled: false, idleMinutes: 0, pinHash: '' }
  }
}

export function saveLockSettings(settings: LockSettings) {
  try {
    localStorage.setItem(LOCK_STORAGE_KEY, JSON.stringify(settings))
  } catch { /* storage unavailable */ }
}

export async function hashPin(pin: string): Promise<string> {
  const bytes = new TextEncoder().encode(`pengiverse-pin-v1:${pin}`)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('')
}

export function applyThemePreferences(prefs: UserPreferences) {
  const preset = ACCENT_PRESETS.find(p => p.id === prefs.accent) ?? ACCENT_PRESETS[0]
  const root = document.documentElement
  root.style.setProperty('--fuv-accent', preset.color)
  root.style.setProperty('--fuv-accent-strong', preset.strong)
  root.style.setProperty('--accent', preset.color)
  root.style.setProperty('--lc-accent', preset.color)
  root.dataset.wallpaper = prefs.wallpaper
  const customBg = prefs.wallpaper === 'custom' ? loadCustomWallpaper() : ''
  if (customBg) {
    root.style.setProperty('--custom-wallpaper-url', `url("${customBg}")`)
  } else {
    root.style.removeProperty('--custom-wallpaper-url')
  }
}

export function formatDisappearingLabel(ms: number): string {
  if (ms === 24 * 60 * 60 * 1000) return '24h'
  if (ms === 7 * 24 * 60 * 60 * 1000) return '7d'
  return ''
}

export function notifyUser(title: string, body: string, tag = 'pengiverse') {
  if (typeof Notification === 'undefined') return
  if (Notification.permission !== 'granted') return
  if (document.visibilityState === 'visible' && document.hasFocus()) return
  try {
    const n = new Notification(title, {
      body: body.slice(0, 120),
      icon: `${import.meta.env.BASE_URL}pengiverse-192.png`,
      tag,
    })
    n.onclick = () => {
      window.focus()
      n.close()
    }
  } catch { /* notifications blocked */ }
}

export async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof Notification === 'undefined') return 'unsupported'
  if (Notification.permission === 'granted' || Notification.permission === 'denied') {
    return Notification.permission
  }
  try {
    return await Notification.requestPermission()
  } catch {
    return 'denied'
  }
}

export type RingtoneStyle = 'chime' | 'marimba' | 'bell' | 'pulse' | 'silent'

export const RINGTONE_OPTIONS: { id: RingtoneStyle; label: string }[] = [
  { id: 'chime', label: 'Warm Chime' },
  { id: 'marimba', label: 'Marimba' },
  { id: 'bell', label: 'Soft Bell' },
  { id: 'pulse', label: 'Gentle Pulse' },
  { id: 'silent', label: 'Silent (vibrate only)' },
]

const RINGTONE_KEY = 'pengiverse-ringtone'
const FAVORITES_KEY = 'pengiverse-favorites'

export const DEFAULT_FAVORITES = ['Miss you ❤️', 'On my way!', 'Call me?', 'Goodnight ✨', 'Good morning ☀️', 'Love you 💜']

export function loadRingtoneStyle(): RingtoneStyle {
  try {
    const raw = localStorage.getItem(RINGTONE_KEY)
    if (RINGTONE_OPTIONS.some(o => o.id === raw)) return raw as RingtoneStyle
    return 'chime'
  } catch {
    return 'chime'
  }
}

export function saveRingtoneStyle(style: RingtoneStyle) {
  try { localStorage.setItem(RINGTONE_KEY, style) } catch { /* ignore */ }
}

export function loadFavorites(): string[] {
  try {
    const raw = localStorage.getItem(FAVORITES_KEY)
    if (!raw) return DEFAULT_FAVORITES
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 30) : DEFAULT_FAVORITES
  } catch {
    return DEFAULT_FAVORITES
  }
}

export function saveFavorites(list: string[]) {
  try { localStorage.setItem(FAVORITES_KEY, JSON.stringify(list.slice(0, 30))) } catch { /* ignore */ }
}

/**
 * Plays a gentle synthesized incoming-call ringtone using Web Audio API (no external MP3 needed).
 * Returns a stop() function.
 */
export function startRingtone(style: RingtoneStyle = 'chime', loop = true): () => void {
  let stopped = false
  let timer: number | null = null
  let ctx: AudioContext | null = null

  const vibrate = () => {
    try { navigator.vibrate?.([220, 120, 220]) } catch { /* unsupported */ }
  }

  const playPattern = () => {
    if (stopped) return
    vibrate()
    if (style === 'silent') return
    try {
      if (!ctx) ctx = new (window.AudioContext || (window as any).webkitAudioContext)()
      if (ctx.state === 'suspended') ctx.resume().catch(() => undefined)
      const now = ctx.currentTime
      const playTone = (freq: number, startOffset: number, duration: number, type: OscillatorType = 'sine', peak = 0.11) => {
        if (!ctx) return
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        osc.type = type
        osc.frequency.setValueAtTime(freq, now + startOffset)
        gain.gain.setValueAtTime(0.0001, now + startOffset)
        gain.gain.exponentialRampToValueAtTime(peak, now + startOffset + 0.025)
        gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration)
        osc.connect(gain)
        gain.connect(ctx.destination)
        osc.start(now + startOffset)
        osc.stop(now + startOffset + duration + 0.03)
      }
      if (style === 'marimba') {
        playTone(440, 0, 0.18, 'triangle', 0.13)
        playTone(554.37, 0.13, 0.18, 'triangle', 0.12)
        playTone(659.25, 0.26, 0.22, 'triangle', 0.11)
        playTone(880, 0.4, 0.35, 'triangle', 0.09)
      } else if (style === 'bell') {
        playTone(880, 0, 0.65, 'sine', 0.09)
        playTone(1318.5, 0.02, 0.55, 'sine', 0.04)
      } else if (style === 'pulse') {
        playTone(392, 0, 0.22, 'sine', 0.1)
        playTone(493.88, 0.28, 0.28, 'sine', 0.1)
      } else {
        playTone(523.25, 0, 0.28)
        playTone(659.25, 0.18, 0.34)
        playTone(783.99, 0.36, 0.42)
      }
    } catch { /* autoplay blocked until interaction */ }
  }

  playPattern()
  if (loop) timer = window.setInterval(playPattern, 2600)

  return () => {
    stopped = true
    if (timer !== null) window.clearInterval(timer)
    if (ctx) {
      ctx.close().catch(() => undefined)
      ctx = null
    }
    try { navigator.vibrate?.(0) } catch { /* ignore */ }
  }
}

export function isExpiredMessage(expiresAt?: number, now = Date.now()): boolean {
  return typeof expiresAt === 'number' && expiresAt > 0 && expiresAt <= now
}

export type PinnedMessageRef = {
  id: string
  sender: 'Admin' | 'Penguin'
  preview: string
  isMedia?: boolean
  pinnedAt: number
}

const VAULT_PASSPHRASE_KEY = 'pengiverse-vault-passphrase'

export function loadVaultPassphrase(): string {
  try {
    return localStorage.getItem(VAULT_PASSPHRASE_KEY) || ''
  } catch {
    return ''
  }
}

export function saveVaultPassphrase(passphrase: string) {
  try {
    if (passphrase) localStorage.setItem(VAULT_PASSPHRASE_KEY, passphrase)
    else localStorage.removeItem(VAULT_PASSPHRASE_KEY)
  } catch { /* storage unavailable */ }
}

export async function deriveVaultPassphraseKey(passphrase: string): Promise<CryptoKey> {
  const mat = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: new TextEncoder().encode('pengiverse-zk-vault-v1'), iterations: 150000, hash: 'SHA-256' },
    mat,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = atob(base64)
  const out = new Uint8Array(rawData.length)
  for (let i = 0; i < rawData.length; i += 1) out[i] = rawData.charCodeAt(i)
  return out
}

export async function subscribeWebPush(apiBase: string, token: string): Promise<'subscribed' | 'unavailable' | 'denied'> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return 'unavailable'
  const perm = await requestNotificationPermission()
  if (perm !== 'granted') return 'denied'
  try {
    const keyRes = await fetch(`${apiBase}/api/push/public-key`, { headers: { Authorization: `Bearer ${token}` } })
    if (!keyRes.ok) return 'unavailable'
    const keyData = await keyRes.json() as { enabled?: boolean; publicKey?: string }
    if (!keyData.enabled || !keyData.publicKey) return 'unavailable'
    const reg = await navigator.serviceWorker.ready
    let sub = await reg.pushManager.getSubscription()
    if (!sub) {
      const appKey = urlBase64ToUint8Array(keyData.publicKey)
      const buf = new Uint8Array(appKey.byteLength)
      buf.set(appKey)
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: buf })
    }
    const saveRes = await fetch(`${apiBase}/api/push/subscribe`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(sub.toJSON()),
    })
    return saveRes.ok ? 'subscribed' : 'unavailable'
  } catch {
    return 'unavailable'
  }
}

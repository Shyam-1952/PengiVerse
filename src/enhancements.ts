export type AccentId = 'indigo' | 'rose' | 'emerald' | 'ocean' | 'amber' | 'slate'
export type WallpaperId = 'clean' | 'aurora' | 'dusk' | 'grid' | 'custom'
export type ReactionMap = Record<string, string[]>

export type ReplyRef = {
  id: string
  sender: 'Shyam' | 'Penguin'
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
  sender: 'Shyam' | 'Penguin'
  preview: string
  isMedia?: boolean
  pinnedAt: number
}

const VAULT_PASSPHRASE_KEY = 'pengiverse-vault-passphrase'
let vaultPassphraseMemory = ''

function purgeLegacyVaultPassphraseStorage() {
  try {
    localStorage.removeItem(VAULT_PASSPHRASE_KEY)
  } catch { /* storage unavailable */ }
}

export function loadVaultPassphrase(): string {
  // Never persist raw vault passphrases in Web Storage; scrub any legacy copy on disk.
  purgeLegacyVaultPassphraseStorage()
  return vaultPassphraseMemory
}

export function saveVaultPassphrase(passphrase: string) {
  purgeLegacyVaultPassphraseStorage()
  vaultPassphraseMemory = passphrase || ''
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

/* === Display prefs, Theme mode (Dark default), Daily Questions, Curated Stickers, Last Seen, Confetti, Changelog === */
export type FontSizePref = 'small' | 'default' | 'large'
export type DensityPref = 'cozy' | 'compact'
export type ThemeModePref = 'dark' | 'light' | 'system'

export type DisplayPrefs = {
  fontSize: FontSizePref
  density: DensityPref
  themeMode: ThemeModePref
}

const DISPLAY_PREFS_KEY = 'pengiverse-display-prefs'
const CHANGELOG_SEEN_KEY = 'pengiverse-changelog-seen'
export const CHANGELOG_VERSION = '2026.12.22-v7'

export const CHANGELOG_ITEMS: { badge: string; title: string; detail: string }[] = [
  { badge: 'Together', title: 'Live Co-Drawing & Watch Reactions', detail: 'Toggle Live mode on Doodle Pad to draw together in real time, add songs to a shared Watch Together queue, and send floating reactions.' },
  { badge: 'Chat', title: 'Polls, Swipe-to-Reply & Auto-Grow Box', detail: 'Create encrypted in-chat polls, swipe right on mobile messages to reply, paste screenshots straight from clipboard, and see an unread divider.' },
  { badge: 'Fun', title: 'Trivia, Daily Question & Sticker Packs', detail: 'Play Couple Trivia in Mini-Games, answer a Daily Question in Our Space, and search Penguin/Heart/Cozy sticker packs.' },
  { badge: 'Calls', title: 'Live Call Stats & Audio Fallback', detail: 'View real-time RTT, bitrate, packet loss, and resolution during calls, with a one-tap switch to audio on weak networks.' },
  { badge: 'Look', title: 'Last Seen, Confetti & Font/Density', detail: 'See partner local time & last seen when offline, celebrate Today! milestones with confetti, and tune font size, bubble spacing, or system theme.' },
]

export function hasSeenChangelog(): boolean {
  try { return localStorage.getItem(CHANGELOG_SEEN_KEY) === CHANGELOG_VERSION } catch { return true }
}

export function markChangelogSeen() {
  try { localStorage.setItem(CHANGELOG_SEEN_KEY, CHANGELOG_VERSION) } catch { /* ignore */ }
}

export function loadDisplayPrefs(): DisplayPrefs {
  try {
    const raw = localStorage.getItem(DISPLAY_PREFS_KEY)
    if (!raw) return { fontSize: 'default', density: 'cozy', themeMode: 'dark' }
    const p = JSON.parse(raw) as Partial<DisplayPrefs>
    return {
      fontSize: p.fontSize === 'small' || p.fontSize === 'large' ? p.fontSize : 'default',
      density: p.density === 'compact' ? 'compact' : 'cozy',
      themeMode: p.themeMode === 'light' || p.themeMode === 'system' ? p.themeMode : 'dark',
    }
  } catch {
    return { fontSize: 'default', density: 'cozy', themeMode: 'dark' }
  }
}

export function saveDisplayPrefs(prefs: DisplayPrefs) {
  try { localStorage.setItem(DISPLAY_PREFS_KEY, JSON.stringify(prefs)) } catch { /* ignore */ }
}

export function applyDisplayPrefs(prefs: DisplayPrefs) {
  const root = document.documentElement
  root.dataset.fontSize = prefs.fontSize
  root.dataset.density = prefs.density
}

export function resolveEffectiveTheme(mode: ThemeModePref): 'dark' | 'light' {
  if (mode === 'light') return 'light'
  if (mode === 'system' && typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
  }
  return 'dark'
}

export const DAILY_QUESTIONS = [
  'What is one small thing today that made you think of me?',
  'If we had a completely free Sunday tomorrow, how should we spend it?',
  'What is a food you are secretly craving right now?',
  'Which song best matches your mood today?',
  'What is a favorite memory of us from the last few months?',
  'If we could teleport anywhere for dinner tonight, where are we going?',
  'What is one thing you are looking forward to most this week?',
  'What cozy movie should we rewatch soon?',
  'Tell me one compliment you have not said out loud yet today.',
  'What is one tiny habit of mine you actually find cute?',
]

export function getDailyQuestion(now = new Date()): string {
  const dayIndex = Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86_400_000)
  return DAILY_QUESTIONS[Math.abs(dayIndex) % DAILY_QUESTIONS.length]
}

export function formatLastSeen(lastSeenAt?: number, timezone?: string): string {
  const parts: string[] = []
  if (lastSeenAt && lastSeenAt > 0) {
    const mins = Math.max(0, Math.round((Date.now() - lastSeenAt) / 60000))
    if (mins < 1) parts.push('Last seen just now')
    else if (mins < 60) parts.push(`Last seen ${mins}m ago`)
    else if (mins < 1440) parts.push(`Last seen ${Math.round(mins / 60)}h ago`)
    else parts.push(`Last seen ${Math.round(mins / 1440)}d ago`)
  }
  if (timezone) {
    try {
      const localTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', timeZone: timezone })
      parts.push(localTime)
    } catch { /* invalid tz */ }
  }
  return parts.join(' · ')
}

export function triggerConfetti() {
  if (typeof document === 'undefined') return
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
  const colors = ['#7c72f2', '#ff6b8b', '#39b885', '#f5b041', '#3b9be8', '#ffffff']
  const host = document.createElement('div')
  host.className = 'confetti-host'
  for (let i = 0; i < 36; i += 1) {
    const piece = document.createElement('span')
    piece.className = 'confetti-piece'
    piece.style.left = `${Math.random() * 100}%`
    piece.style.background = colors[i % colors.length]
    piece.style.animationDelay = `${Math.random() * 0.35}s`
    piece.style.setProperty('--drift', `${(Math.random() - 0.5) * 160}px`)
    host.appendChild(piece)
  }
  document.body.appendChild(host)
  window.setTimeout(() => host.remove(), 2200)
}

function makeEmojiStickerUrl(emoji: string, bg: string, label: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160"><rect width="160" height="160" rx="34" fill="${bg}"/><text x="80" y="92" font-size="76" text-anchor="middle">${emoji}</text><text x="80" y="138" font-family="sans-serif" font-weight="700" font-size="18" fill="#ffffff" text-anchor="middle">${label}</text></svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

export type CuratedSticker = { id: string; pack: 'penguins' | 'hearts' | 'cozy'; name: string; dataUrl: string }

const MSG_CHIME_KEY = 'pengiverse-msg-chime'

export function loadMessageChimeEnabled(): boolean {
  try { return localStorage.getItem(MSG_CHIME_KEY) !== 'off' } catch { return true }
}

export function saveMessageChimeEnabled(enabled: boolean) {
  try { localStorage.setItem(MSG_CHIME_KEY, enabled ? 'on' : 'off') } catch { /* ignore */ }
}

export function playMessageChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    if (ctx.state === 'suspended') ctx.resume().catch(() => undefined)
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(660, now)
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.08)
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.exponentialRampToValueAtTime(0.06, now + 0.018)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.24)
    window.setTimeout(() => { ctx.close().catch(() => undefined) }, 350)
  } catch { /* autoplay blocked */ }
}

export function detectDeviceLabel(): string {
  try {
    const ua = navigator.userAgent || ''
    const isPhone = /iPhone|Android.*Mobile|Windows Phone/i.test(ua)
    const isTablet = /iPad|Android(?!.*Mobile)|Tablet/i.test(ua)
    const os = isPhone ? 'Phone'
      : isTablet ? 'Tablet'
        : /Mac OS X|Macintosh/i.test(ua) ? 'Mac'
          : /Windows/i.test(ua) ? 'Windows'
            : /Linux/i.test(ua) ? 'Linux'
              : 'Device'
    const browser = /Edg\//i.test(ua) ? 'Edge'
      : /Chrome\//i.test(ua) && !/Chromium/i.test(ua) ? 'Chrome'
        : /Firefox\//i.test(ua) ? 'Firefox'
          : /Safari\//i.test(ua) && !/Chrome\//i.test(ua) ? 'Safari'
            : 'Browser'
    return `${os} · ${browser}`
  } catch {
    return 'Browser device'
  }
}

export const CURATED_STICKERS: CuratedSticker[] = [
  { id: 'pg-hi', pack: 'penguins', name: 'penguin hi wave', dataUrl: makeEmojiStickerUrl('🐧', '#5b6ef5', 'HI!') },
  { id: 'pg-hug', pack: 'penguins', name: 'penguin hug cozy', dataUrl: makeEmojiStickerUrl('🫂', '#6e5ce6', 'HUG!') },
  { id: 'pg-ice', pack: 'penguins', name: 'penguin cold ice', dataUrl: makeEmojiStickerUrl('🧊', '#2d8bd8', 'CHILL') },
  { id: 'ht-love', pack: 'hearts', name: 'heart love purple', dataUrl: makeEmojiStickerUrl('💜', '#7c5ce0', 'LOVE') },
  { id: 'ht-miss', pack: 'hearts', name: 'heart miss you red', dataUrl: makeEmojiStickerUrl('❤️', '#d94f6c', 'MISS U') },
  { id: 'ht-kiss', pack: 'hearts', name: 'kiss blush heart', dataUrl: makeEmojiStickerUrl('😘', '#e15b8c', 'KISS') },
  { id: 'cz-coffee', pack: 'cozy', name: 'cozy coffee morning', dataUrl: makeEmojiStickerUrl('☕', '#a66b38', 'COFFEE') },
  { id: 'cz-movie', pack: 'cozy', name: 'cozy movie night', dataUrl: makeEmojiStickerUrl('🎬', '#4b4e9e', 'MOVIE?') },
  { id: 'cz-gn', pack: 'cozy', name: 'cozy goodnight moon', dataUrl: makeEmojiStickerUrl('🌙', '#2e3366', 'GOODNIGHT') },
]

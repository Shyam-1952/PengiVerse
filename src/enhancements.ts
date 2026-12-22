export type AccentId = 'indigo' | 'rose' | 'emerald' | 'ocean' | 'amber' | 'slate'
export type WallpaperId = 'clean' | 'aurora' | 'dusk' | 'grid'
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
]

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

/**
 * Plays a gentle synthesized incoming-call ringtone using Web Audio API (no external MP3 needed).
 * Returns a stop() function.
 */
export function startRingtone(): () => void {
  let stopped = false
  let timer: number | null = null
  let ctx: AudioContext | null = null

  const playChime = () => {
    if (stopped) return
    try {
      if (!ctx) ctx = new (window.AudioContext || (window as any).webkitAudioContext)()
      if (ctx.state === 'suspended') ctx.resume().catch(() => undefined)
      const now = ctx.currentTime
      const playTone = (freq: number, startOffset: number, duration: number) => {
        if (!ctx) return
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        osc.type = 'sine'
        osc.frequency.setValueAtTime(freq, now + startOffset)
        gain.gain.setValueAtTime(0.0001, now + startOffset)
        gain.gain.exponentialRampToValueAtTime(0.11, now + startOffset + 0.03)
        gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration)
        osc.connect(gain)
        gain.connect(ctx.destination)
        osc.start(now + startOffset)
        osc.stop(now + startOffset + duration + 0.02)
      }
      playTone(523.25, 0, 0.28) // C5
      playTone(659.25, 0.18, 0.34) // E5
      playTone(783.99, 0.36, 0.42) // G5
    } catch { /* autoplay blocked until interaction */ }
  }

  playChime()
  timer = window.setInterval(playChime, 2600)

  return () => {
    stopped = true
    if (timer !== null) window.clearInterval(timer)
    if (ctx) {
      ctx.close().catch(() => undefined)
      ctx = null
    }
  }
}

export function isExpiredMessage(expiresAt?: number, now = Date.now()): boolean {
  return typeof expiresAt === 'number' && expiresAt > 0 && expiresAt <= now
}

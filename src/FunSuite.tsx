import { useEffect, useRef, useState } from 'react'
import { ExternalLink, Gamepad2, HardDrive, Pause, Play, Plus, RefreshCw, Send, Shuffle, SkipBack, SkipForward, Sparkles, Trash2, Tv, Undo2, Upload, X } from 'lucide-react'
import { triggerConfetti } from './enhancements'
import { formatBytes } from './media'
import type { AllGameScores, PlaylistItem } from './SpaceDrawer'

const URL_REGEX = /(https?:\/\/[^\s<>]+)/i

export function extractFirstUrl(text: string): string | null {
  const m = text.match(URL_REGEX)
  if (!m) return null
  try {
    const parsed = new URL(m[1])
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return parsed.toString()
    return null
  } catch {
    return null
  }
}

export function extractYouTubeId(urlStr: string): string | null {
  try {
    const u = new URL(urlStr)
    const host = u.hostname.replace(/^www\./, '').toLowerCase()
    if (host === 'youtu.be') return u.pathname.slice(1).split('/')[0] || null
    if (host === 'youtube.com' || host === 'm.youtube.com') {
      if (u.pathname === '/watch') return u.searchParams.get('v')
      const m = u.pathname.match(/^\/(embed|shorts|live)\/([^/?]+)/)
      if (m) return m[2]
    }
    return null
  } catch {
    return null
  }
}

export function dateLabelFor(timestamp?: number): string {
  if (!timestamp) return ''
  const d = new Date(timestamp)
  if (Number.isNaN(d.getTime())) return ''
  const now = new Date()
  const dayStart = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diffDays = Math.round((dayStart(now) - dayStart(d)) / 86_400_000)
  if (diffDays === 0) return 'Today'
  if (diffDays === 1) return 'Yesterday'
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' })
}

export function LinkPreviewCard({ url }: { url: string }) {
  let host = url
  try { host = new URL(url).hostname.replace(/^www\./, '') } catch { /* ignore */ }
  const ytId = extractYouTubeId(url)
  return (
    <a className="link-preview-card" href={url} target="_blank" rel="noopener noreferrer">
      {ytId && (
        <img
          className="link-preview-thumb"
          src={`https://img.youtube.com/vi/${encodeURIComponent(ytId)}/hqdefault.jpg`}
          alt="YouTube preview"
          loading="lazy"
          onError={e => { e.currentTarget.style.display = 'none' }}
        />
      )}
      <div className="link-preview-meta">
        <strong>{ytId ? 'YouTube Video' : host}</strong>
        <span>{host} <ExternalLink size={11} /></span>
      </div>
    </a>
  )
}

export type WatchSyncState = {
  url: string
  playing: boolean
  time: number
  seq: number
}

declare global {
  interface Window {
    YT?: any
    onYouTubeIframeAPIReady?: () => void
  }
}

function loadYouTubeIframeApi(): Promise<any> {
  if (window.YT?.Player) return Promise.resolve(window.YT)
  return new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-yt-api]')
    if (!existing) {
      const s = document.createElement('script')
      s.src = 'https://www.youtube.com/iframe_api'
      s.async = true
      s.dataset.ytApi = '1'
      s.onerror = () => reject(new Error('YouTube API blocked'))
      document.head.appendChild(s)
    }
    const prev = window.onYouTubeIframeAPIReady
    window.onYouTubeIframeAPIReady = () => {
      prev?.()
      if (window.YT?.Player) resolve(window.YT)
      else reject(new Error('YouTube API missing'))
    }
    window.setTimeout(() => {
      if (window.YT?.Player) resolve(window.YT)
      else reject(new Error('YouTube API timeout'))
    }, 6000)
  })
}

export type WatchReaction = { id: string; emoji: string }
export type WatchDriveVideo = { id: string; name: string; mimeType: string; size: number; modifiedTime?: string; streamToken?: string }
const WATCH_REACTIONS = ['😂', '❤️', '😮', '🔥', '👏']

export function WatchTogetherModal({
  state,
  playlist,
  reactions,
  driveEnabled = false,
  driveVideos = [],
  driveLoading = false,
  driveUploadPct = null,
  driveError = '',
  resolveWatchUrl,
  onRefreshDriveVideos,
  onUploadDriveVideo,
  onDeleteDriveVideo,
  onAddTrack,
  onRemoveTrack,
  onReact,
  onSync,
  onClose,
}: {
  state: WatchSyncState
  playlist: PlaylistItem[]
  reactions: WatchReaction[]
  driveEnabled?: boolean
  driveVideos?: WatchDriveVideo[]
  driveLoading?: boolean
  driveUploadPct?: number | null
  driveError?: string
  resolveWatchUrl?: (url: string) => string
  onRefreshDriveVideos?: () => void
  onUploadDriveVideo?: (file: File) => void
  onDeleteDriveVideo?: (id: string) => void
  onAddTrack: (title: string, url: string) => void
  onRemoveTrack: (id: string) => void
  onReact: (emoji: string) => void
  onSync: (action: 'load' | 'play' | 'pause' | 'seek', payload: { url?: string; time?: number }) => void
  onClose: () => void
}) {
  const isDriveUrl = (url: string) => url.startsWith('watch_drive:')
  const [urlInput, setUrlInput] = useState(isDriveUrl(state.url) ? '' : state.url)
  const [trackTitle, setTrackTitle] = useState('')
  const [ytApiFallback, setYtApiFallback] = useState(false)
  const videoRef = useRef<HTMLVideoElement>(null)
  const ytHostRef = useRef<HTMLDivElement>(null)
  const ytPlayerRef = useRef<any>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const suppressRef = useRef(false)
  const activeIsDrive = isDriveUrl(state.url)
  const activeDriveId = activeIsDrive ? state.url.slice('watch_drive:'.length) : ''
  const activeDriveVideo = activeDriveId ? driveVideos.find(v => v.id === activeDriveId) : undefined
  const resolvedUrl = state.url && resolveWatchUrl ? resolveWatchUrl(state.url) : state.url
  const ytId = !activeIsDrive && state.url ? extractYouTubeId(state.url) : null

  const playIndex = (idx: number) => {
    if (!playlist.length) return
    const safe = ((idx % playlist.length) + playlist.length) % playlist.length
    setYtApiFallback(false)
    onSync('load', { url: playlist[safe].url, time: 0 })
  }
  const currentIdx = playlist.findIndex(p => p.url === state.url)

  useEffect(() => {
    setUrlInput(isDriveUrl(state.url) ? '' : state.url)
  }, [state.url])

  // YouTube IFrame API live sync
  useEffect(() => {
    if (!ytId || ytApiFallback || !ytHostRef.current) return
    let cancelled = false
    loadYouTubeIframeApi()
      .then(YT => {
        if (cancelled || !ytHostRef.current) return
        ytPlayerRef.current?.destroy?.()
        ytPlayerRef.current = new YT.Player(ytHostRef.current, {
          videoId: ytId,
          playerVars: { rel: 0, modestbranding: 1, playsinline: 1 },
          events: {
            onStateChange: (ev: any) => {
              if (suppressRef.current) return
              const t = ytPlayerRef.current?.getCurrentTime?.() || 0
              if (ev.data === YT.PlayerState.PLAYING) onSync('play', { time: t })
              else if (ev.data === YT.PlayerState.PAUSED) onSync('pause', { time: t })
            },
          },
        })
      })
      .catch(() => {
        if (!cancelled) setYtApiFallback(true)
      })
    return () => {
      cancelled = true
      ytPlayerRef.current?.destroy?.()
      ytPlayerRef.current = null
    }
  }, [ytId, ytApiFallback])

  // Apply remote sync state to YouTube player
  useEffect(() => {
    if (!ytId || !ytPlayerRef.current?.getCurrentTime) return
    suppressRef.current = true
    try {
      const cur = ytPlayerRef.current.getCurrentTime() || 0
      if (Math.abs(cur - (state.time || 0)) > 1.8) {
        ytPlayerRef.current.seekTo?.(state.time || 0, true)
      }
      if (state.playing) ytPlayerRef.current.playVideo?.()
      else ytPlayerRef.current.pauseVideo?.()
    } catch { /* ignore player init race */ }
    window.setTimeout(() => { suppressRef.current = false }, 350)
  }, [state.seq, state.playing, state.time, ytId])

  // Apply remote sync state to direct video/audio
  useEffect(() => {
    const el = videoRef.current
    if (!el || ytId) return
    suppressRef.current = true
    if (Math.abs((el.currentTime || 0) - (state.time || 0)) > 1.5) {
      el.currentTime = state.time || 0
    }
    if (state.playing) el.play().catch(() => undefined)
    else el.pause()
    window.setTimeout(() => { suppressRef.current = false }, 250)
  }, [state.seq, state.playing, state.time, ytId])

  const loadUrl = (e: React.FormEvent) => {
    e.preventDefault()
    const clean = urlInput.trim()
    if (!clean) return
    if (!/^https?:\/\//i.test(clean) && !/^watch_drive:[A-Za-z0-9_-]+$/.test(clean)) return
    setYtApiFallback(false)
    onSync('load', { url: clean, time: 0 })
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Watch Together" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="gallery-panel watch-panel">
        <div className="settings-header">
          <h2><Tv size={17} className="inline-icon" /> Watch / Listen Together</h2>
          <button className="close-button" aria-label="Close Watch Together" onClick={onClose}><X size={18} /></button>
        </div>
        <div className="settings-content">
          <form className="watch-url-form" onSubmit={loadUrl}>
            <input
              value={urlInput}
              onChange={e => setUrlInput(e.target.value)}
              placeholder="Paste YouTube, MP4, WebM, or MP3 URL…"
              aria-label="Media URL"
            />
            <button type="submit" className="secondary-button">Load</button>
          </form>
          {!state.url ? (
            <p className="empty-recordings">Paste a YouTube or direct video/audio link, or pick an original-quality video from Google Drive below.</p>
          ) : ytId ? (
            <div className="watch-media-wrap">
              <div className="watch-frame-wrap">
                {ytApiFallback ? (
                  <iframe
                    title="Watch Together YouTube"
                    src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(ytId)}?rel=0&modestbranding=1`}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
                ) : (
                  <div ref={ytHostRef} className="yt-player-host" />
                )}
                <div className="watch-float-layer" aria-hidden="true">
                  {reactions.map(r => <span key={r.id} className="watch-float-emoji">{r.emoji}</span>)}
                </div>
              </div>
              {!ytApiFallback && (
                <div className="watch-controls">
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => onSync(state.playing ? 'pause' : 'play', { time: ytPlayerRef.current?.getCurrentTime?.() || 0 })}
                  >
                    {state.playing ? <><Pause size={14} /> Pause for both</> : <><Play size={14} /> Play for both</>}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="watch-media-wrap">
              {activeIsDrive && (
                <div className="watch-active-badge">
                  <HardDrive size={13} />
                  <span>{activeDriveVideo ? `${activeDriveVideo.name} · ${formatBytes(activeDriveVideo.size)} (Original quality)` : 'Streaming original quality from Google Drive'}</span>
                </div>
              )}
              <div className="watch-frame-wrap">
                <video
                  ref={videoRef}
                  src={resolvedUrl}
                  controls
                  playsInline
                  preload="metadata"
                  style={{ width: '100%', height: '100%' }}
                  onPlay={() => { if (!suppressRef.current) onSync('play', { time: videoRef.current?.currentTime || 0 }) }}
                  onPause={() => { if (!suppressRef.current) onSync('pause', { time: videoRef.current?.currentTime || 0 }) }}
                  onSeeked={() => { if (!suppressRef.current) onSync('seek', { time: videoRef.current?.currentTime || 0 }) }}
                />
                <div className="watch-float-layer" aria-hidden="true">
                  {reactions.map(r => <span key={r.id} className="watch-float-emoji">{r.emoji}</span>)}
                </div>
              </div>
              <div className="watch-controls">
                <button type="button" className="secondary-button" onClick={() => onSync(state.playing ? 'pause' : 'play', { time: videoRef.current?.currentTime || 0 })}>
                  {state.playing ? <><Pause size={14} /> Pause for both</> : <><Play size={14} /> Play for both</>}
                </button>
              </div>
            </div>
          )}

          {state.url && (
            <div className="watch-react-bar">
              {WATCH_REACTIONS.map(em => (
                <button key={em} type="button" className="watch-react-btn" onClick={() => onReact(em)} aria-label={`React ${em}`}>{em}</button>
              ))}
              {playlist.length > 0 && (
                <>
                  <button type="button" className="secondary-button" title="Previous" onClick={() => playIndex(currentIdx - 1)}><SkipBack size={13} /></button>
                  <button type="button" className="secondary-button" title="Next" onClick={() => playIndex(currentIdx + 1)}><SkipForward size={13} /></button>
                  <button type="button" className="secondary-button" title="Shuffle" onClick={() => playIndex(Math.floor(Math.random() * playlist.length))}><Shuffle size={13} /></button>
                </>
              )}
            </div>
          )}

          <div className="profile-divider" />
          <div className="watch-drive-section">
            <div className="watch-drive-header">
              <div>
                <strong><HardDrive size={14} className="inline-icon" /> Google Drive · PengiVerse/Watch_Together</strong>
                <span className="watch-drive-note">Original unmodified quality · no compression or re-encoding</span>
              </div>
              {driveEnabled && (
                <div className="watch-drive-actions">
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => onRefreshDriveVideos?.()}
                    disabled={driveLoading || driveUploadPct !== null}
                    title="Refresh Watch_Together folder"
                    aria-label="Refresh Drive videos"
                  >
                    <RefreshCw size={13} className={driveLoading ? 'spin' : ''} />
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={driveUploadPct !== null}
                  >
                    <Upload size={13} /> Upload video
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="video/*,audio/*,.mkv,.mov,.avi,.webm,.mp4,.m4v"
                    style={{ display: 'none' }}
                    onChange={e => {
                      const file = e.target.files?.[0]
                      e.target.value = ''
                      if (file) onUploadDriveVideo?.(file)
                    }}
                  />
                </div>
              )}
            </div>
            {!driveEnabled ? (
              <p className="watch-drive-note">Connect Google Drive on the server to store and stream Watch Together videos.</p>
            ) : (
              <>
                {driveUploadPct !== null && (
                  <div className="watch-drive-progress" role="status" aria-live="polite">
                    <div className="watch-drive-progress-track">
                      <div className="watch-drive-progress-fill" style={{ width: `${Math.min(100, Math.max(2, driveUploadPct))}%` }} />
                    </div>
                    <span>{driveUploadPct >= 100 ? 'Saving original file to Google Drive…' : `Uploading original video… ${driveUploadPct}%`}</span>
                  </div>
                )}
                {driveError && <p className="watch-drive-error">{driveError}</p>}
                {driveLoading && driveVideos.length === 0 ? (
                  <p className="watch-drive-note">Loading PengiVerse/Watch_Together…</p>
                ) : driveVideos.length === 0 ? (
                  <p className="watch-drive-note">No videos yet. Upload a video here to watch it together in original quality (uses Google Drive <code>drive.file</code> scope, so only videos uploaded through PengiVerse appear here).</p>
                ) : (
                  <div className="watch-drive-list">
                    {driveVideos.map(video => {
                      const videoUrl = `watch_drive:${video.id}`
                      const isActive = state.url === videoUrl
                      return (
                        <div key={video.id} className={`watch-drive-row${isActive ? ' active' : ''}`}>
                          <div className="watch-drive-meta">
                            <span className="watch-drive-name" title={video.name}>{video.name}</span>
                            <span className="watch-drive-sub">{formatBytes(video.size)}{video.mimeType ? ` · ${video.mimeType}` : ''}</span>
                          </div>
                          <div className="watch-drive-row-btns">
                            <button
                              type="button"
                              className="secondary-button"
                              onClick={() => {
                                setYtApiFallback(false)
                                onSync('load', { url: videoUrl, time: 0 })
                              }}
                            >
                              <Play size={12} /> {isActive ? 'Playing' : 'Play'}
                            </button>
                            <button
                              type="button"
                              className="date-del"
                              aria-label={`Delete ${video.name}`}
                              title="Delete from Watch_Together"
                              onClick={() => {
                                if (window.confirm(`Delete "${video.name}" from PengiVerse/Watch_Together?`)) {
                                  onDeleteDriveVideo?.(video.id)
                                }
                              }}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </>
            )}
          </div>

          <div className="profile-divider" />
          <div className="setting-group">
            <label>Shared Playlist / Queue ({playlist.length})</label>
            <div className="pin-row">
              <input value={trackTitle} onChange={e => setTrackTitle(e.target.value)} placeholder="Song / video title" maxLength={60} />
              <button
                type="button"
                className="secondary-button"
                disabled={!(activeIsDrive || (urlInput.trim() && /^https?:\/\//i.test(urlInput.trim())))}
                onClick={() => {
                  const targetUrl = activeIsDrive ? state.url : urlInput.trim()
                  const fallbackTitle = activeDriveVideo?.name || 'Saved track'
                  onAddTrack(trackTitle.trim() || fallbackTitle, targetUrl)
                  setTrackTitle('')
                }}
              >
                <Plus size={13} /> Save
              </button>
            </div>
            {playlist.length > 0 && (
              <div className="playlist-list">
                {playlist.map((track, idx) => (
                  <div key={track.id} className={`playlist-row${track.url === state.url ? ' active' : ''}`}>
                    <button type="button" className="playlist-play" onClick={() => playIndex(idx)}>
                      <Play size={12} /> <span>{track.title}</span>
                    </button>
                    <button type="button" className="date-del" aria-label={`Remove ${track.title}`} onClick={() => onRemoveTrack(track.id)}>
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

const DOODLE_COLORS = ['#ffffff', '#ff6b8b', '#7c72f2', '#39b885', '#3b9be8', '#f5b041', '#111218']

export type LiveStrokeEvent = {
  action: 'seg' | 'clear'
  x0?: number
  y0?: number
  x1?: number
  y1?: number
  color?: string
  size?: number
  seq: number
}

export function DoodlePadModal({
  incomingStroke,
  onLiveStroke,
  onSend,
  onSaveSticker,
  onClose,
}: {
  incomingStroke?: LiveStrokeEvent | null
  onLiveStroke?: (ev: Omit<LiveStrokeEvent, 'seq'>) => void
  onSend: (blob: Blob) => void
  onSaveSticker?: (blob: Blob) => void
  onClose: () => void
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [color, setColor] = useState('#ff6b8b')
  const [size, setSize] = useState(5)
  const [liveMode, setLiveMode] = useState(true)
  const drawingRef = useRef(false)
  const lastPtRef = useRef<{ x: number; y: number } | null>(null)
  const historyRef = useRef<ImageData[]>([])

  useEffect(() => {
    const c = canvasRef.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return
    ctx.fillStyle = '#14151e'
    ctx.fillRect(0, 0, c.width, c.height)
  }, [])

  // Render incoming partner live strokes
  useEffect(() => {
    if (!incomingStroke || !liveMode) return
    const c = canvasRef.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return
    if (incomingStroke.action === 'clear') {
      ctx.fillStyle = '#14151e'
      ctx.fillRect(0, 0, c.width, c.height)
      return
    }
    if (incomingStroke.action === 'seg' && typeof incomingStroke.x0 === 'number' && typeof incomingStroke.y0 === 'number' && typeof incomingStroke.x1 === 'number' && typeof incomingStroke.y1 === 'number') {
      ctx.beginPath()
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.strokeStyle = incomingStroke.color || '#ffffff'
      ctx.lineWidth = incomingStroke.size || 5
      ctx.moveTo(incomingStroke.x0 * c.width, incomingStroke.y0 * c.height)
      ctx.lineTo(incomingStroke.x1 * c.width, incomingStroke.y1 * c.height)
      ctx.stroke()
    }
  }, [incomingStroke?.seq, liveMode])

  const getPt = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current!
    const rect = c.getBoundingClientRect()
    return {
      x: ((e.clientX - rect.left) / rect.width) * c.width,
      y: ((e.clientY - rect.top) / rect.height) * c.height,
    }
  }

  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return
    historyRef.current.push(ctx.getImageData(0, 0, c.width, c.height))
    if (historyRef.current.length > 20) historyRef.current.shift()
    drawingRef.current = true
    const pt = getPt(e)
    lastPtRef.current = pt
    ctx.beginPath()
    ctx.moveTo(pt.x, pt.y)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = color
    ctx.lineWidth = size
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return
    const c = canvasRef.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return
    const pt = getPt(e)
    const prev = lastPtRef.current || pt
    ctx.lineTo(pt.x, pt.y)
    ctx.stroke()
    if (liveMode && onLiveStroke) {
      onLiveStroke({
        action: 'seg',
        x0: prev.x / c.width,
        y0: prev.y / c.height,
        x1: pt.x / c.width,
        y1: pt.y / c.height,
        color,
        size,
      })
    }
    lastPtRef.current = pt
  }

  const up = () => {
    drawingRef.current = false
    lastPtRef.current = null
  }

  const undo = () => {
    const c = canvasRef.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx || !historyRef.current.length) return
    ctx.putImageData(historyRef.current.pop()!, 0, 0)
  }

  const clear = () => {
    const c = canvasRef.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return
    historyRef.current.push(ctx.getImageData(0, 0, c.width, c.height))
    ctx.fillStyle = '#14151e'
    ctx.fillRect(0, 0, c.width, c.height)
    if (liveMode && onLiveStroke) onLiveStroke({ action: 'clear' })
  }

  const send = () => {
    canvasRef.current?.toBlob(blob => {
      if (blob) {
        onSend(blob)
        onClose()
      }
    }, 'image/png')
  }

  const saveSticker = () => {
    if (!onSaveSticker) return
    canvasRef.current?.toBlob(blob => {
      if (blob) onSaveSticker(blob)
    }, 'image/png')
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Doodle pad" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="gallery-panel doodle-panel">
        <div className="settings-header">
          <h2>Draw a Doodle</h2>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <button type="button" className={`secondary-button${liveMode ? ' active-live' : ''}`} style={{ height: 30, fontSize: 11.5 }} onClick={() => setLiveMode(v => !v)}>
              {liveMode ? '● Live Sync' : 'Local only'}
            </button>
            <button className="close-button" aria-label="Close doodle pad" onClick={onClose}><X size={18} /></button>
          </div>
        </div>
        <div className="settings-content">
          <canvas
            ref={canvasRef}
            className="doodle-canvas"
            width={640}
            height={400}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
          />
          <div className="doodle-toolbar">
            <div className="swatch-row">
              {DOODLE_COLORS.map(c => (
                <button key={c} type="button" className={`accent-swatch${color === c ? ' active' : ''}`} style={{ background: c }} aria-label={`Color ${c}`} onClick={() => setColor(c)} />
              ))}
            </div>
            <input type="range" min={2} max={18} value={size} onChange={e => setSize(Number(e.target.value))} aria-label="Brush size" />
            <div className="doodle-btns">
              <button type="button" className="secondary-button" onClick={undo} title="Undo"><Undo2 size={14} /></button>
              <button type="button" className="secondary-button" onClick={clear} title="Clear"><Trash2 size={14} /></button>
              {onSaveSticker && <button type="button" className="secondary-button" onClick={saveSticker} title="Save as sticker"><Sparkles size={14} /></button>}
              <button type="button" className="primary-button compact-button" onClick={send}><Send size={14} /> Send</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export const TRIVIA_QUESTIONS = [
  'Who usually texts "good morning" first?',
  'Who takes longer to pick a movie to watch?',
  'What is my #1 comfort food when I am tired?',
  'Who is more likely to get lost even with Google Maps?',
  'Which one of us is the bigger night owl?',
  'What color do I wear the most?',
  'Who gets hangry faster?',
  'What is our favorite thing to laugh about together?',
]

export const WOULD_YOU_RATHER_PROMPTS = [
  'Would you rather take a spontaneous midnight drive or stay in watching movies?',
  'Would you rather relive our favorite day together or skip ahead to our next trip?',
  'Would you rather cook a chaotic meal together or order all our favorites?',
  'Would you rather have a beach cabin for a week or a cozy mountain chalet?',
  'Would you rather always know what the other is craving or always pick the perfect movie?',
  'Would you rather wake up early for sunrise coffee or stay up late stargazing?',
  'Would you rather trade phones for an hour or read each other’s oldest texts?',
  'What is one tiny moment with me that still makes you smile randomly?',
  'Pick one song that instantly reminds you of us.',
  'Name 3 things on your bucket list for us this year!',
]

export type GameState = {
  board: ('X' | 'O' | '')[]
  turn: 'Shyam' | 'Penguin'
  scores: { Shyam: number; Penguin: number }
}

export type Connect4State = {
  board: ('R' | 'Y' | '')[] // 6 rows * 7 cols = 42
  turn: 'Shyam' | 'Penguin'
}

export type RpsChoice = 'rock' | 'paper' | 'scissors' | ''
export type RpsState = {
  choices: { Shyam: RpsChoice; Penguin: RpsChoice }
  roundWinner: 'Shyam' | 'Penguin' | 'draw' | null
}

export const MEMORY_EMOJIS = ['🐧', '💜', '🌙', '☕', '🎬', '🎧', '🍓', '✨']
export type MemoryGameState = {
  deck: string[] // 16 cards
  flipped: number[]
  matched: number[]
  turn: 'Shyam' | 'Penguin'
  pairs: { Shyam: number; Penguin: number }
}

export function createShuffledMemoryDeck(): string[] {
  const arr = [...MEMORY_EMOJIS, ...MEMORY_EMOJIS]
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

export function getWinner(board: ('X' | 'O' | '')[]): 'X' | 'O' | 'draw' | null {
  const lines = [
    [0, 1, 2], [3, 4, 5], [6, 7, 8],
    [0, 3, 6], [1, 4, 7], [2, 5, 8],
    [0, 4, 8], [2, 4, 6],
  ]
  for (const [a, b, c] of lines) {
    if (board[a] && board[a] === board[b] && board[a] === board[c]) return board[a]
  }
  return board.every(Boolean) ? 'draw' : null
}

export function getConnect4Winner(board: ('R' | 'Y' | '')[]): 'R' | 'Y' | 'draw' | null {
  const rows = 6
  const cols = 7
  const at = (r: number, c: number) => (r >= 0 && r < rows && c >= 0 && c < cols ? board[r * cols + c] : '')
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const v = at(r, c)
      if (!v) continue
      const dirs = [[0, 1], [1, 0], [1, 1], [1, -1]]
      for (const [dr, dc] of dirs) {
        if (at(r + dr, c + dc) === v && at(r + 2 * dr, c + 2 * dc) === v && at(r + 3 * dr, c + 3 * dc) === v) return v
      }
    }
  }
  return board.every(Boolean) ? 'draw' : null
}

export function getRpsWinner(a: RpsChoice, b: RpsChoice): 'Shyam' | 'Penguin' | 'draw' | null {
  if (!a || !b) return null
  if (a === b) return 'draw'
  if ((a === 'rock' && b === 'scissors') || (a === 'paper' && b === 'rock') || (a === 'scissors' && b === 'paper')) return 'Shyam'
  return 'Penguin'
}

export function MiniGamesModal({
  myId,
  partnerName,
  myName,
  allScores,
  game,
  c4,
  rps,
  memory,
  promptIdx,
  onMove,
  onReset,
  onC4Drop,
  onC4Reset,
  onRpsPick,
  onRpsReset,
  onMemoryFlip,
  onMemoryReset,
  onNextPrompt,
  onSendPrompt,
  onClose,
}: {
  myId: 'Shyam' | 'Penguin'
  partnerName: string
  myName: string
  allScores: AllGameScores
  game: GameState
  c4: Connect4State
  rps: RpsState
  memory: MemoryGameState
  promptIdx: number
  onMove: (index: number) => void
  onReset: () => void
  onC4Drop: (col: number) => void
  onC4Reset: () => void
  onRpsPick: (choice: Exclude<RpsChoice, ''>) => void
  onRpsReset: () => void
  onMemoryFlip: (index: number) => void
  onMemoryReset: () => void
  onNextPrompt: () => void
  onSendPrompt: (text: string) => void
  onClose: () => void
}) {
  const [tab, setTab] = useState<'ttt' | 'c4' | 'rps' | 'memory' | 'trivia' | 'prompts'>('ttt')
  const [triviaIdx, setTriviaIdx] = useState(0)
  const winner = getWinner(game.board)
  const myMark = myId === 'Shyam' ? 'X' : 'O'
  const canPlay = !winner && game.turn === myId
  const c4Winner = getConnect4Winner(c4.board)
  const canC4 = !c4Winner && c4.turn === myId
  const myRps = rps.choices[myId]
  const partnerId = myId === 'Shyam' ? 'Penguin' : 'Shyam'
  const partnerRps = rps.choices[partnerId]
  const memDone = memory.matched.length === memory.deck.length
  const prompt = WOULD_YOU_RATHER_PROMPTS[promptIdx % WOULD_YOU_RATHER_PROMPTS.length]
  const nameOf = (id: 'Shyam' | 'Penguin') => id === myId ? myName : partnerName

  useEffect(() => {
    if ((winner && winner !== 'draw') || (c4Winner && c4Winner !== 'draw') || (rps.roundWinner && rps.roundWinner !== 'draw')) {
      triggerConfetti()
    }
  }, [winner, c4Winner, rps.roundWinner])

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Mini Games" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="gallery-panel games-panel">
        <div className="settings-header">
          <h2><Gamepad2 size={17} className="inline-icon" /> Mini-Games &amp; Prompts</h2>
          <button className="close-button" aria-label="Close Mini Games" onClick={onClose}><X size={18} /></button>
        </div>
        <div className="gallery-tabs">
          <button type="button" className={tab === 'ttt' ? 'active' : ''} onClick={() => setTab('ttt')}>TTT</button>
          <button type="button" className={tab === 'c4' ? 'active' : ''} onClick={() => setTab('c4')}>Connect 4</button>
          <button type="button" className={tab === 'rps' ? 'active' : ''} onClick={() => setTab('rps')}>RPS</button>
          <button type="button" className={tab === 'memory' ? 'active' : ''} onClick={() => setTab('memory')}>Memory</button>
          <button type="button" className={tab === 'trivia' ? 'active' : ''} onClick={() => setTab('trivia')}>Trivia</button>
          <button type="button" className={tab === 'prompts' ? 'active' : ''} onClick={() => setTab('prompts')}>Prompts</button>
        </div>

        <div className="settings-content">
          {tab === 'ttt' && (
            <>
              <div className="game-scoreboard">
                <span><strong>{nameOf('Shyam')} (X):</strong> {allScores.ttt.Shyam}</span>
                <span><strong>{nameOf('Penguin')} (O):</strong> {allScores.ttt.Penguin}</span>
              </div>
              <p className="profile-storage-note">
                {winner === 'draw' ? "It's a draw!" : winner ? `${winner === myMark ? myName : partnerName} wins!` : canPlay ? `Your turn (${myMark})` : `Waiting for ${partnerName}…`}
              </p>
              <div className="ttt-grid">
                {game.board.map((cell, i) => (
                  <button
                    key={i}
                    type="button"
                    className={`ttt-cell${cell ? ` filled ${cell}` : ''}`}
                    disabled={!canPlay || Boolean(cell)}
                    onClick={() => onMove(i)}
                  >
                    {cell}
                  </button>
                ))}
              </div>
              <button type="button" className="secondary-button" onClick={onReset}><RefreshCw size={14} /> New round</button>
            </>
          )}

          {tab === 'c4' && (
            <>
              <div className="game-scoreboard">
                <span><strong>{nameOf('Shyam')} (🔴):</strong> {allScores.c4.Shyam}</span>
                <span><strong>{nameOf('Penguin')} (🟡):</strong> {allScores.c4.Penguin}</span>
              </div>
              <p className="profile-storage-note">
                {c4Winner === 'draw' ? "It's a draw!" : c4Winner ? `${nameOf(c4Winner === 'R' ? 'Shyam' : 'Penguin')} wins!` : canC4 ? 'Tap a column to drop' : `Waiting for ${partnerName}…`}
              </p>
              <div className="c4-grid">
                {Array.from({ length: 6 }).map((_, r) =>
                  Array.from({ length: 7 }).map((__, c) => {
                    const val = c4.board[r * 7 + c]
                    return (
                      <button
                        key={`${r}-${c}`}
                        type="button"
                        className={`c4-cell${val ? ` ${val}` : ''}`}
                        disabled={!canC4 || Boolean(c4.board[c])}
                        onClick={() => onC4Drop(c)}
                        aria-label={`Column ${c + 1}`}
                      />
                    )
                  }),
                )}
              </div>
              <button type="button" className="secondary-button" onClick={onC4Reset}><RefreshCw size={14} /> New round</button>
            </>
          )}

          {tab === 'rps' && (
            <>
              <div className="game-scoreboard">
                <span><strong>{nameOf('Shyam')}:</strong> {allScores.rps.Shyam}</span>
                <span><strong>{nameOf('Penguin')}:</strong> {allScores.rps.Penguin}</span>
              </div>
              <p className="profile-storage-note">
                {rps.roundWinner === 'draw'
                  ? 'Tie! Both picked the same.'
                  : rps.roundWinner
                    ? `${nameOf(rps.roundWinner)} wins this round!`
                    : myRps
                      ? `You picked ${myRps}. Waiting for ${partnerName}…`
                      : partnerRps
                        ? `${partnerName} is ready! Make your pick.`
                        : 'Pick one — hidden until both choose!'}
              </p>
              <div className="rps-row">
                {([['rock', '🪨', 'Rock'], ['paper', '📄', 'Paper'], ['scissors', '✂️', 'Scissors']] as const).map(([key, icon, lbl]) => (
                  <button
                    key={key}
                    type="button"
                    className={`rps-btn${myRps === key ? ' active' : ''}`}
                    disabled={Boolean(rps.roundWinner)}
                    onClick={() => onRpsPick(key)}
                  >
                    <span>{icon}</span>
                    <small>{lbl}</small>
                  </button>
                ))}
              </div>
              {rps.roundWinner && (
                <div className="game-scoreboard">
                  <span>{nameOf('Shyam')}: {rps.choices.Shyam || '—'}</span>
                  <span>{nameOf('Penguin')}: {rps.choices.Penguin || '—'}</span>
                </div>
              )}
              <button type="button" className="secondary-button" onClick={onRpsReset}><RefreshCw size={14} /> Next round</button>
            </>
          )}

          {tab === 'memory' && (
            <>
              <div className="game-scoreboard">
                <span><strong>{nameOf('Shyam')}:</strong> {memory.pairs.Shyam} (W: {allScores.memory.Shyam})</span>
                <span><strong>{nameOf('Penguin')}:</strong> {memory.pairs.Penguin} (W: {allScores.memory.Penguin})</span>
              </div>
              <p className="profile-storage-note">
                {memDone
                  ? memory.pairs.Shyam === memory.pairs.Penguin
                    ? "It's a tie!"
                    : `${nameOf(memory.pairs.Shyam > memory.pairs.Penguin ? 'Shyam' : 'Penguin')} wins!`
                  : memory.turn === myId ? 'Your turn — flip two cards' : `Waiting for ${partnerName}…`}
              </p>
              <div className="memory-grid">
                {memory.deck.map((emoji, i) => {
                  const revealed = memory.flipped.includes(i) || memory.matched.includes(i)
                  return (
                    <button
                      key={i}
                      type="button"
                      className={`memory-card-btn${revealed ? ' revealed' : ''}${memory.matched.includes(i) ? ' matched' : ''}`}
                      disabled={memory.turn !== myId || revealed || memory.flipped.length >= 2}
                      onClick={() => onMemoryFlip(i)}
                    >
                      {revealed ? emoji : '?'}
                    </button>
                  )
                })}
              </div>
              <button type="button" className="secondary-button" onClick={onMemoryReset}><RefreshCw size={14} /> Shuffle new board</button>
            </>
          )}

          {tab === 'trivia' && (
            <div className="prompt-card">
              <label>Couple Trivia</label>
              <p>{TRIVIA_QUESTIONS[triviaIdx % TRIVIA_QUESTIONS.length]}</p>
              <div className="prompt-actions">
                <button type="button" className="secondary-button" onClick={() => setTriviaIdx(i => (i + 1) % TRIVIA_QUESTIONS.length)}><Shuffle size={14} /> Next question</button>
                <button type="button" className="primary-button compact-button" onClick={() => { onSendPrompt(`🎯 Trivia: ${TRIVIA_QUESTIONS[triviaIdx % TRIVIA_QUESTIONS.length]}`); onClose() }}><Send size={14} /> Ask in chat</button>
              </div>
            </div>
          )}

          {tab === 'prompts' && (
            <div className="prompt-card">
              <label>Conversation Prompt</label>
              <p>{prompt}</p>
              <div className="prompt-actions">
                <button type="button" className="secondary-button" onClick={onNextPrompt}><Shuffle size={14} /> Shuffle</button>
                <button type="button" className="primary-button compact-button" onClick={() => { onSendPrompt(prompt); onClose() }}><Send size={14} /> Send to chat</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

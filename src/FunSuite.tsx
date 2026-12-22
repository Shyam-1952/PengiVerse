import { useEffect, useRef, useState } from 'react'
import { ExternalLink, Gamepad2, Pause, Play, RefreshCw, Send, Shuffle, Trash2, Tv, Undo2, X } from 'lucide-react'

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

export function WatchTogetherModal({
  state,
  onSync,
  onClose,
}: {
  state: WatchSyncState
  onSync: (action: 'load' | 'play' | 'pause' | 'seek', payload: { url?: string; time?: number }) => void
  onClose: () => void
}) {
  const [urlInput, setUrlInput] = useState(state.url)
  const videoRef = useRef<HTMLVideoElement>(null)
  const ytId = state.url ? extractYouTubeId(state.url) : null

  useEffect(() => {
    setUrlInput(state.url)
  }, [state.url])

  useEffect(() => {
    const el = videoRef.current
    if (!el || ytId) return
    if (Math.abs((el.currentTime || 0) - (state.time || 0)) > 1.5) {
      el.currentTime = state.time || 0
    }
    if (state.playing) el.play().catch(() => undefined)
    else el.pause()
  }, [state.seq, state.playing, state.time, ytId])

  const loadUrl = (e: React.FormEvent) => {
    e.preventDefault()
    const clean = urlInput.trim()
    if (!clean) return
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
            <p className="empty-recordings">Paste a YouTube or direct video/audio link to sync play/pause with your partner.</p>
          ) : ytId ? (
            <div className="watch-frame-wrap">
              <iframe
                title="Watch Together YouTube"
                src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(ytId)}?rel=0&modestbranding=1`}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            </div>
          ) : (
            <div className="watch-media-wrap">
              <video
                ref={videoRef}
                src={state.url}
                controls
                playsInline
                onPlay={() => onSync('play', { time: videoRef.current?.currentTime || 0 })}
                onPause={() => onSync('pause', { time: videoRef.current?.currentTime || 0 })}
                onSeeked={() => onSync('seek', { time: videoRef.current?.currentTime || 0 })}
              />
              <div className="watch-controls">
                <button type="button" className="secondary-button" onClick={() => onSync(state.playing ? 'pause' : 'play', { time: videoRef.current?.currentTime || 0 })}>
                  {state.playing ? <><Pause size={14} /> Pause for both</> : <><Play size={14} /> Play for both</>}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

const DOODLE_COLORS = ['#ffffff', '#ff6b8b', '#7c72f2', '#39b885', '#3b9be8', '#f5b041', '#111218']

export function DoodlePadModal({
  onSend,
  onClose,
}: {
  onSend: (blob: Blob) => void
  onClose: () => void
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [color, setColor] = useState('#ff6b8b')
  const [size, setSize] = useState(5)
  const drawingRef = useRef(false)
  const historyRef = useRef<ImageData[]>([])

  useEffect(() => {
    const c = canvasRef.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return
    ctx.fillStyle = '#14151e'
    ctx.fillRect(0, 0, c.width, c.height)
  }, [])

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
    const ctx = canvasRef.current?.getContext('2d')
    if (!ctx) return
    const pt = getPt(e)
    ctx.lineTo(pt.x, pt.y)
    ctx.stroke()
  }

  const up = () => { drawingRef.current = false }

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
  }

  const send = () => {
    canvasRef.current?.toBlob(blob => {
      if (blob) {
        onSend(blob)
        onClose()
      }
    }, 'image/png')
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Doodle pad" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="gallery-panel doodle-panel">
        <div className="settings-header">
          <h2>Draw a Doodle</h2>
          <button className="close-button" aria-label="Close doodle pad" onClick={onClose}><X size={18} /></button>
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
              <button type="button" className="primary-button compact-button" onClick={send}><Send size={14} /> Send</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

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
  turn: 'Admin' | 'Penguin'
  scores: { Admin: number; Penguin: number }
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

export function MiniGamesModal({
  myId,
  partnerName,
  myName,
  game,
  promptIdx,
  onMove,
  onReset,
  onNextPrompt,
  onSendPrompt,
  onClose,
}: {
  myId: 'Admin' | 'Penguin'
  partnerName: string
  myName: string
  game: GameState
  promptIdx: number
  onMove: (index: number) => void
  onReset: () => void
  onNextPrompt: () => void
  onSendPrompt: (text: string) => void
  onClose: () => void
}) {
  const winner = getWinner(game.board)
  const myMark = myId === 'Admin' ? 'X' : 'O'
  const canPlay = !winner && game.turn === myId
  const prompt = WOULD_YOU_RATHER_PROMPTS[promptIdx % WOULD_YOU_RATHER_PROMPTS.length]

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Mini Games" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="gallery-panel games-panel">
        <div className="settings-header">
          <h2><Gamepad2 size={17} className="inline-icon" /> Mini-Games &amp; Prompts</h2>
          <button className="close-button" aria-label="Close Mini Games" onClick={onClose}><X size={18} /></button>
        </div>
        <div className="settings-content">
          <div className="game-scoreboard">
            <span><strong>{myId === 'Admin' ? myName : partnerName} (X):</strong> {game.scores.Admin}</span>
            <span><strong>{myId === 'Penguin' ? myName : partnerName} (O):</strong> {game.scores.Penguin}</span>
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

          <div className="profile-divider" />

          <div className="prompt-card">
            <label>Conversation Prompt</label>
            <p>{prompt}</p>
            <div className="prompt-actions">
              <button type="button" className="secondary-button" onClick={onNextPrompt}><Shuffle size={14} /> Shuffle</button>
              <button type="button" className="primary-button compact-button" onClick={() => { onSendPrompt(prompt); onClose() }}><Send size={14} /> Send to chat</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

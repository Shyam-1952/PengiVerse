import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Download, FileIcon, Send, Sparkles, X, ZoomIn, ZoomOut } from 'lucide-react'
import { MOOD_PRESETS, type UserMood } from './enhancements'
import { formatBytes } from './media'

/**
 * Lightweight safe Markdown renderer for chat bubbles.
 * Supports **bold**, *italic*, `code`, > quote lines, and clickable http(s) URLs.
 */
function renderInline(line: string, keyPrefix: string): React.ReactNode[] {
  const tokens: React.ReactNode[] = []
  const pattern = /(\*\*[^*\n]+\*\*|\*[^*\n]+\*|`[^`\n]+`|https?:\/\/[^\s<>]+)/g
  let last = 0
  let match: RegExpExecArray | null
  let idx = 0
  while ((match = pattern.exec(line)) !== null) {
    if (match.index > last) tokens.push(line.slice(last, match.index))
    const seg = match[0]
    if (seg.startsWith('**') && seg.endsWith('**')) {
      tokens.push(<strong key={`${keyPrefix}-b-${idx}`}>{seg.slice(2, -2)}</strong>)
    } else if (seg.startsWith('*') && seg.endsWith('*')) {
      tokens.push(<em key={`${keyPrefix}-i-${idx}`}>{seg.slice(1, -1)}</em>)
    } else if (seg.startsWith('`') && seg.endsWith('`')) {
      tokens.push(<code key={`${keyPrefix}-c-${idx}`} className="inline-code">{seg.slice(1, -1)}</code>)
    } else {
      tokens.push(
        <a key={`${keyPrefix}-a-${idx}`} className="msg-link" href={seg} target="_blank" rel="noopener noreferrer">
          {seg}
        </a>,
      )
    }
    last = match.index + seg.length
    idx += 1
  }
  if (last < line.length) tokens.push(line.slice(last))
  return tokens
}

export function FormattedText({ text }: { text: string }) {
  const lines = text.split('\n')
  return (
    <span className="formatted-text">
      {lines.map((line, i) => {
        if (line.startsWith('> ')) {
          return (
            <span key={i} className="md-quote">
              {renderInline(line.slice(2), `q${i}`)}
            </span>
          )
        }
        return (
          <span key={i}>
            {renderInline(line, `l${i}`)}
            {i < lines.length - 1 && '\n'}
          </span>
        )
      })}
    </span>
  )
}

export type LightboxItem = {
  id: string
  url: string
  name: string
  kind: 'image' | 'video'
  sender: string
  time: string
}

export function LightboxModal({
  items,
  index,
  onChangeIndex,
  onSaveSticker,
  onClose,
}: {
  items: LightboxItem[]
  index: number
  onChangeIndex: (next: number) => void
  onSaveSticker?: (item: LightboxItem) => void
  onClose: () => void
}) {
  const [zoom, setZoom] = useState(1)
  const touchStartX = useRef<number | null>(null)
  const item = items[index]

  useEffect(() => {
    setZoom(1)
  }, [index])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowLeft' && index > 0) onChangeIndex(index - 1)
      if (e.key === 'ArrowRight' && index < items.length - 1) onChangeIndex(index + 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [index, items.length, onChangeIndex, onClose])

  if (!item) return null

  return (
    <div
      className="lightbox-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Media viewer"
      onClick={e => { if (e.target === e.currentTarget) onClose() }}
      onTouchStart={e => { touchStartX.current = e.touches[0]?.clientX ?? null }}
      onTouchEnd={e => {
        if (touchStartX.current === null || zoom > 1) return
        const endX = e.changedTouches[0]?.clientX ?? touchStartX.current
        const delta = endX - touchStartX.current
        touchStartX.current = null
        if (delta > 60 && index > 0) onChangeIndex(index - 1)
        else if (delta < -60 && index < items.length - 1) onChangeIndex(index + 1)
      }}
    >
      <div className="lightbox-topbar">
        <div className="lightbox-meta">
          <strong>{item.name}</strong>
          <span>{item.sender} · {item.time} ({index + 1}/{items.length})</span>
        </div>
        <div className="lightbox-actions">
          {item.kind === 'image' && (
            <button
              type="button"
              className="close-button"
              aria-label={zoom > 1 ? 'Zoom out' : 'Zoom in'}
              title={zoom > 1 ? 'Reset zoom' : 'Zoom in'}
              onClick={() => setZoom(z => z > 1 ? 1 : 2)}
            >
              {zoom > 1 ? <ZoomOut size={17} /> : <ZoomIn size={17} />}
            </button>
          )}
          {item.kind === 'image' && onSaveSticker && (
            <button
              type="button"
              className="close-button"
              aria-label="Save as sticker"
              title="Save as sticker"
              onClick={() => onSaveSticker(item)}
            >
              <Sparkles size={16} />
            </button>
          )}
          <a className="close-button" href={item.url} download={item.name} aria-label="Download" title="Download">
            <Download size={16} />
          </a>
          <button type="button" className="close-button" aria-label="Close viewer" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
      </div>

      <div className="lightbox-stage">
        {index > 0 && (
          <button type="button" className="lightbox-nav prev" aria-label="Previous" onClick={() => onChangeIndex(index - 1)}>
            <ChevronLeft size={24} />
          </button>
        )}
        {item.kind === 'image' ? (
          <img
            src={item.url}
            alt={item.name}
            className="lightbox-media"
            style={{ transform: `scale(${zoom})`, cursor: zoom > 1 ? 'zoom-out' : 'zoom-in' }}
            onClick={() => setZoom(z => z > 1 ? 1 : 2)}
          />
        ) : (
          <video src={item.url} controls autoPlay playsInline className="lightbox-media" />
        )}
        {index < items.length - 1 && (
          <button type="button" className="lightbox-nav next" aria-label="Next" onClick={() => onChangeIndex(index + 1)}>
            <ChevronRight size={24} />
          </button>
        )}
      </div>
    </div>
  )
}

export function MultiSendModal({
  files,
  compressImages,
  caption,
  onToggleCompress,
  onCaptionChange,
  onRemove,
  onSend,
  onClose,
}: {
  files: File[]
  compressImages: boolean
  caption: string
  onToggleCompress: (val: boolean) => void
  onCaptionChange: (val: string) => void
  onRemove: (idx: number) => void
  onSend: () => void
  onClose: () => void
}) {
  const [previews, setPreviews] = useState<Record<number, string>>({})

  useEffect(() => {
    const next: Record<number, string> = {}
    const created: string[] = []
    files.forEach((f, i) => {
      if (f.type.startsWith('image/')) {
        const u = URL.createObjectURL(f)
        next[i] = u
        created.push(u)
      }
    })
    setPreviews(next)
    return () => { created.forEach(u => URL.revokeObjectURL(u)) }
  }, [files])

  const hasImages = files.some(f => f.type.startsWith('image/'))

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Send files" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="gallery-panel multisend-panel">
        <div className="settings-header">
          <h2>Send {files.length} {files.length === 1 ? 'item' : 'items'}</h2>
          <button type="button" className="close-button" aria-label="Cancel send" onClick={onClose}><X size={18} /></button>
        </div>
        <div className="settings-content">
          <div className="multisend-strip">
            {files.map((file, idx) => (
              <div key={`${file.name}-${idx}`} className="multisend-tile">
                {previews[idx] ? (
                  <img src={previews[idx]} alt={file.name} />
                ) : (
                  <div className="multisend-file-icon"><FileIcon size={22} /></div>
                )}
                <button type="button" className="multisend-remove" aria-label={`Remove ${file.name}`} onClick={() => onRemove(idx)}>
                  <X size={12} />
                </button>
                <span title={file.name}>{formatBytes(file.size)}</span>
              </div>
            ))}
          </div>

          {hasImages && (
            <div className="compress-toggle-row">
              <span>Photo quality:</span>
              <div className="emoji-tabs compact-tabs">
                <button type="button" className={compressImages ? 'active' : ''} onClick={() => onToggleCompress(true)}>Fast (compressed)</button>
                <button type="button" className={!compressImages ? 'active' : ''} onClick={() => onToggleCompress(false)}>Original</button>
              </div>
            </div>
          )}

          <div className="setting-group">
            <label htmlFor="multi-caption">Caption (optional)</label>
            <input
              id="multi-caption"
              value={caption}
              onChange={e => onCaptionChange(e.target.value)}
              placeholder="Add a caption to send with these files…"
              maxLength={400}
            />
          </div>

          <div className="prompt-actions">
            <button type="button" className="secondary-button" onClick={onClose}>Cancel</button>
            <button type="button" className="primary-button compact-button" disabled={files.length === 0} onClick={onSend}>
              <Send size={14} /> Send {files.length}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

export function MoodPickerModal({
  current,
  onSave,
  onClose,
}: {
  current: UserMood
  onSave: (mood: UserMood) => void
  onClose: () => void
}) {
  const [emoji, setEmoji] = useState(current.emoji || '🟢')
  const [label, setLabel] = useState(current.label || 'Available')

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Daily Check-In Mood" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="profile-settings-panel">
        <div className="settings-header">
          <h2>Set Mood / Status</h2>
          <button type="button" className="close-button" aria-label="Close mood picker" onClick={onClose}><X size={18} /></button>
        </div>
        <div className="settings-content">
          <div className="mood-preset-grid">
            {MOOD_PRESETS.map(p => (
              <button
                key={p.label}
                type="button"
                className={`mood-chip-btn${label === p.label && emoji === p.emoji ? ' active' : ''}`}
                onClick={() => { setEmoji(p.emoji); setLabel(p.label) }}
              >
                <span>{p.emoji}</span> {p.label}
              </button>
            ))}
          </div>
          <form
            className="date-add-form"
            onSubmit={e => {
              e.preventDefault()
              onSave({ emoji: emoji.trim() || '💬', label: label.trim() || 'Available', updatedAt: Date.now() })
              onClose()
            }}
          >
            <input className="date-emoji-input" value={emoji} onChange={e => setEmoji(e.target.value.slice(0, 4))} aria-label="Mood emoji" />
            <input value={label} onChange={e => setLabel(e.target.value)} placeholder="Custom status…" maxLength={28} aria-label="Mood status" />
            <button type="submit" className="primary-button compact-button">Update</button>
          </form>
        </div>
      </div>
    </div>
  )
}

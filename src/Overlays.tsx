import { useState } from 'react'
import { ArrowUp, Download, FileIcon, FolderArchive, HardDrive, LockKeyhole, Music, Trash2, X } from 'lucide-react'
import { formatBytes, inferPreviewKind, type FileMeta } from './media'

export type DriveQuota = {
  limit: number
  usage: number
  usageInDrive: number
}

export type GalleryMessageItem = {
  id: string
  sender: 'Admin' | 'Penguin'
  time: string
  sentAt?: number
  fileMeta: FileMeta
  driveStored?: boolean
}

export function MediaGalleryDrawer({
  items,
  mediaUrls,
  driveEnabled,
  quota,
  senderName,
  onLoadDrive,
  onDeleteMedia,
  onClose,
}: {
  items: GalleryMessageItem[]
  mediaUrls: Record<string, string>
  driveEnabled: boolean
  quota: DriveQuota | null
  senderName: (id: 'Admin' | 'Penguin') => string
  onLoadDrive: (id: string) => void
  onDeleteMedia: (id: string) => void
  onClose: () => void
}) {
  const [tab, setTab] = useState<'all' | 'media' | 'files'>('all')
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  const filtered = items
    .filter(item => {
      const kind = inferPreviewKind(item.fileMeta.mimeType, item.fileMeta.name)
      if (tab === 'media') return kind === 'image' || kind === 'video'
      if (tab === 'files') return kind === 'file' || kind === 'audio'
      return true
    })
    .slice()
    .sort((a, b) => (b.sentAt ?? 0) - (a.sentAt ?? 0))

  const pct = quota && quota.limit > 0 ? Math.min(100, Math.round((quota.usage / quota.limit) * 100)) : 0

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Media gallery" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="gallery-panel">
        <div className="settings-header">
          <h2>Media Gallery ({items.length})</h2>
          <button className="close-button" aria-label="Close media gallery" onClick={onClose}><X size={18} /></button>
        </div>
        {driveEnabled && quota && quota.limit > 0 && (
          <div className="quota-bar-wrap">
            <div className="quota-label">
              <span><HardDrive size={12} className="inline-icon" /> Drive Storage</span>
              <span>{formatBytes(quota.usage)} / {formatBytes(quota.limit)} ({pct}%)</span>
            </div>
            <div className="quota-track"><div className="quota-fill" style={{ width: `${pct}%` }} /></div>
          </div>
        )}
        <div className="gallery-tabs">
          <button type="button" className={tab === 'all' ? 'active' : ''} onClick={() => setTab('all')}>All</button>
          <button type="button" className={tab === 'media' ? 'active' : ''} onClick={() => setTab('media')}>Photos & Videos</button>
          <button type="button" className={tab === 'files' ? 'active' : ''} onClick={() => setTab('files')}>Files & Audio</button>
        </div>
        <div className="gallery-body">
          {filtered.length === 0 ? (
            <p className="empty-recordings">No shared items in this tab yet</p>
          ) : (
            <div className="gallery-grid">
              {filtered.map(item => {
                const url = mediaUrls[item.id]
                const kind = inferPreviewKind(item.fileMeta.mimeType, item.fileMeta.name)
                const isConfirming = confirmDeleteId === item.id
                return (
                  <div key={item.id} className="gallery-card">
                    <div className="gallery-thumb">
                      {url && kind === 'image' && <img src={url} alt={item.fileMeta.name} loading="lazy" decoding="async" />}
                      {url && kind === 'video' && <video src={url} muted playsInline preload="metadata" />}
                      {(!url || (kind !== 'image' && kind !== 'video')) && (
                        <div className="gallery-placeholder">
                          {kind === 'audio' ? <Music size={22} /> : item.fileMeta.isFolder ? <FolderArchive size={22} /> : <FileIcon size={22} />}
                        </div>
                      )}
                    </div>
                    <div className="gallery-meta">
                      <strong title={item.fileMeta.name}>{item.fileMeta.name}</strong>
                      <span>{senderName(item.sender)} · {formatBytes(item.fileMeta.size)}</span>
                    </div>
                    <div className="gallery-actions">
                      {url ? (
                        <a className="file-action-button gallery-btn" href={url} download={item.fileMeta.name} title="Download">
                          <Download size={14} />
                        </a>
                      ) : (driveEnabled || item.driveStored) ? (
                        <button type="button" className="file-action-button gallery-btn" onClick={() => onLoadDrive(item.id)} title="Load from Drive">
                          <Download size={14} />
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className={`file-action-button gallery-btn${isConfirming ? ' confirm-del' : ''}`}
                        title={isConfirming ? 'Confirm delete from Drive & chat' : 'Delete media'}
                        onClick={() => {
                          if (isConfirming) {
                            onDeleteMedia(item.id)
                            setConfirmDeleteId(null)
                          } else {
                            setConfirmDeleteId(item.id)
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
        </div>
      </div>
    </div>
  )
}

export function LockOverlay({
  hasPin,
  error,
  onUnlock,
}: {
  hasPin: boolean
  error: string
  onUnlock: (pin: string) => void
}) {
  const [pin, setPin] = useState('')
  return (
    <div className="lock-overlay" role="dialog" aria-modal="true" aria-label="App locked">
      <div className="lock-card">
        <div className="brand-mark small lock-icon"><LockKeyhole size={20} /></div>
        <h2>PengiVerse is locked</h2>
        <p>{hasPin ? 'Enter your PIN to reveal your private chat.' : 'Tap below to resume your session.'}</p>
        <form onSubmit={e => { e.preventDefault(); onUnlock(pin); setPin('') }}>
          {hasPin && (
            <input
              type="password"
              inputMode="numeric"
              autoFocus
              maxLength={8}
              value={pin}
              onChange={e => setPin(e.target.value)}
              placeholder="Enter PIN"
              aria-label="Unlock PIN"
            />
          )}
          {error && <p className="auth-error profile-feedback">{error}</p>}
          <button type="submit" className="primary-button compact-button">Unlock</button>
        </form>
      </div>
    </div>
  )
}

export type CallChatMessage = {
  id: string
  sender: 'Admin' | 'Penguin'
  text: string
  time: string
  isMedia?: boolean
  deleted?: boolean
}

export function CallChatDrawer({
  messages,
  myId,
  partnerName,
  draft,
  onDraftChange,
  onSend,
  onClose,
}: {
  messages: CallChatMessage[]
  myId: 'Admin' | 'Penguin'
  partnerName: string
  draft: string
  onDraftChange: (value: string) => void
  onSend: () => void
  onClose: () => void
}) {
  const recent = messages.slice(-40)
  return (
    <aside className="call-chat-drawer" aria-label="In-call chat">
      <div className="settings-header">
        <h2>Chat with {partnerName}</h2>
        <button className="close-button" aria-label="Close in-call chat" onClick={onClose}><X size={16} /></button>
      </div>
      <div className="call-chat-list">
        {recent.length === 0 ? (
          <p className="empty-recordings">Send a quick message without leaving the call.</p>
        ) : (
          recent.map(m => (
            <div key={m.id} className={`call-chat-item ${m.sender === myId ? 'sent' : 'received'}`}>
              <div className="call-chat-bubble">
                {m.deleted ? <em className="deleted-text">Message deleted</em> : m.isMedia ? `📎 ${m.text}` : m.text}
              </div>
              <span>{m.time}</span>
            </div>
          ))
        )}
      </div>
      <form className="call-chat-form" onSubmit={e => { e.preventDefault(); onSend() }}>
        <input
          value={draft}
          onChange={e => onDraftChange(e.target.value)}
          placeholder="Message…"
          aria-label="In-call message"
        />
        <button type="submit" disabled={!draft.trim()} aria-label="Send in-call message"><ArrowUp size={16} /></button>
      </form>
    </aside>
  )
}

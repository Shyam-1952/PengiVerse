import { useEffect, useState } from 'react'
import { CalendarClock, Clock, Pencil, Send, Trash2, X } from 'lucide-react'

export type ScheduledItemView = {
  id: string
  text: string
  sendAt: number
  createdAt?: number
}

function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0')
}

function toDateInputValue(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

function formatFullDateTime(ts: number): string {
  const d = new Date(ts)
  return `${pad2(d.getDate())}-${pad2(d.getMonth() + 1)}-${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
}

function formatCountdown(sendAt: number, now: number): string {
  const diffSec = Math.max(0, Math.ceil((sendAt - now) / 1000))
  if (diffSec === 0) return 'Sending…'
  const days = Math.floor(diffSec / 86400)
  const hrs = Math.floor((diffSec % 86400) / 3600)
  const mins = Math.floor((diffSec % 3600) / 60)
  const secs = diffSec % 60
  if (days > 0) return `in ${days}d ${pad2(hrs)}:${pad2(mins)}:${pad2(secs)}`
  return `in ${pad2(hrs)}:${pad2(mins)}:${pad2(secs)}`
}

export function ScheduledMessagesModal({
  initialDraft,
  items,
  driveEnabled,
  busy,
  error,
  onSchedule,
  onUpdate,
  onSendNow,
  onDelete,
  onClose,
}: {
  initialDraft: string
  items: ScheduledItemView[]
  driveEnabled: boolean
  busy: boolean
  error: string
  onSchedule: (text: string, sendAt: number) => Promise<boolean>
  onUpdate: (id: string, text: string, sendAt: number) => Promise<boolean>
  onSendNow: (id: string) => void
  onDelete: (id: string) => void
  onClose: () => void
}) {
  const initialDate = new Date(Date.now() + 60_000)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [text, setText] = useState(initialDraft)
  const [dateStr, setDateStr] = useState(toDateInputValue(initialDate))
  const [hour, setHour] = useState(initialDate.getHours())
  const [minute, setMinute] = useState(initialDate.getMinutes())
  const [second, setSecond] = useState(initialDate.getSeconds())
  const [localError, setLocalError] = useState('')
  const [now, setNow] = useState(Date.now())

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(t)
  }, [])

  const applyPreset = (target: Date) => {
    setDateStr(toDateInputValue(target))
    setHour(target.getHours())
    setMinute(target.getMinutes())
    setSecond(target.getSeconds())
    setLocalError('')
  }

  const startEdit = (item: ScheduledItemView) => {
    setEditingId(item.id)
    setText(item.text)
    applyPreset(new Date(item.sendAt))
  }

  const cancelEdit = () => {
    setEditingId(null)
    setText('')
    applyPreset(new Date(Date.now() + 60_000))
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const clean = text.trim()
    if (!clean) {
      setLocalError('Write a message to schedule.')
      return
    }
    const [y, m, d] = dateStr.split('-').map(Number)
    if (!y || !m || !d) {
      setLocalError('Pick a valid date.')
      return
    }
    const h = Math.max(0, Math.min(23, Math.floor(Number(hour) || 0)))
    const min = Math.max(0, Math.min(59, Math.floor(Number(minute) || 0)))
    const sec = Math.max(0, Math.min(59, Math.floor(Number(second) || 0)))
    const target = new Date(y, m - 1, d, h, min, sec, 0)
    if (Number.isNaN(target.getTime())) {
      setLocalError('Invalid date or time.')
      return
    }
    if (target.getTime() <= Date.now()) {
      setLocalError('Choose a future date and time (to the second).')
      return
    }
    setLocalError('')
    const ok = editingId
      ? await onUpdate(editingId, clean, target.getTime())
      : await onSchedule(clean, target.getTime())
    if (ok) {
      setEditingId(null)
      setText('')
      applyPreset(new Date(Date.now() + 60_000))
    }
  }

  const sorted = [...items].sort((a, b) => a.sendAt - b.sendAt)

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Scheduled messages"
      onClick={e => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="gallery-panel space-panel scheduled-panel">
        <div className="settings-header">
          <h2><CalendarClock size={17} className="inline-icon" /> Scheduled Messages ({items.length})</h2>
          <button type="button" className="close-button" aria-label="Close scheduled messages" onClick={onClose}><X size={18} /></button>
        </div>

        <div className="settings-content space-body">
          <p className="profile-storage-note">
            No limit · Exact second precision · Encrypted · {driveEnabled ? 'Synced to Google Drive & delivered even when your tab is closed' : 'Delivered by the server even when your tab is closed'}
          </p>

          <form className="scheduled-form" onSubmit={handleSubmit}>
            <div className="setting-group">
              <label htmlFor="sched-text">Message</label>
              <textarea
                id="sched-text"
                className="space-notes-area scheduled-textarea"
                rows={3}
                value={text}
                onChange={e => setText(e.target.value)}
                placeholder="Write a message to send automatically…"
                autoFocus
              />
            </div>

            <div className="scheduled-datetime-row">
              <div className="setting-group">
                <label htmlFor="sched-date">Date</label>
                <input id="sched-date" type="date" value={dateStr} onChange={e => setDateStr(e.target.value)} />
              </div>
              <div className="setting-group">
                <label>Time (24h · HH : MM : SS)</label>
                <div className="scheduled-hms-row">
                  <input
                    type="number"
                    min={0}
                    max={23}
                    value={hour}
                    onChange={e => setHour(Math.max(0, Math.min(23, Number(e.target.value) || 0)))}
                    aria-label="Hours"
                    title="Hours (0-23)"
                  />
                  <span>:</span>
                  <input
                    type="number"
                    min={0}
                    max={59}
                    value={minute}
                    onChange={e => setMinute(Math.max(0, Math.min(59, Number(e.target.value) || 0)))}
                    aria-label="Minutes"
                    title="Minutes (0-59)"
                  />
                  <span>:</span>
                  <input
                    type="number"
                    min={0}
                    max={59}
                    value={second}
                    onChange={e => setSecond(Math.max(0, Math.min(59, Number(e.target.value) || 0)))}
                    aria-label="Seconds"
                    title="Seconds (0-59)"
                  />
                </div>
              </div>
            </div>

            <div className="scheduled-presets">
              <button type="button" className="secondary-button" onClick={() => applyPreset(new Date(Date.now() + 10_000))}>+10s</button>
              <button type="button" className="secondary-button" onClick={() => applyPreset(new Date(Date.now() + 60_000))}>+1m</button>
              <button type="button" className="secondary-button" onClick={() => applyPreset(new Date(Date.now() + 5 * 60_000))}>+5m</button>
              <button type="button" className="secondary-button" onClick={() => applyPreset(new Date(Date.now() + 60 * 60_000))}>+1h</button>
              <button
                type="button"
                className="secondary-button"
                onClick={() => {
                  const t = new Date()
                  t.setDate(t.getDate() + 1)
                  t.setHours(9, 0, 0, 0)
                  applyPreset(t)
                }}
              >
                Tomorrow 09:00:00
              </button>
            </div>

            {(localError || error) && <p className="auth-error profile-feedback">{localError || error}</p>}

            <div className="scheduled-form-actions">
              {editingId && (
                <button type="button" className="secondary-button" onClick={cancelEdit}>
                  Cancel edit
                </button>
              )}
              <button type="submit" className="primary-button compact-button" disabled={busy || !text.trim()}>
                {editingId ? <><Pencil size={14} /> {busy ? 'Saving…' : 'Save changes'}</> : <><Clock size={14} /> {busy ? 'Scheduling…' : 'Schedule message'}</>}
              </button>
            </div>
          </form>

          <div className="profile-divider" />

          <div className="setting-group">
            <label>Pending Queue ({sorted.length})</label>
            {sorted.length === 0 ? (
              <p className="empty-recordings space-empty">No scheduled messages yet. Schedule as many as you want!</p>
            ) : (
              <div className="scheduled-list">
                {sorted.map(item => (
                  <div key={item.id} className={`scheduled-card${editingId === item.id ? ' editing' : ''}`}>
                    <div className="scheduled-card-copy">
                      <p>{item.text}</p>
                      <div className="scheduled-card-meta">
                        <span><Clock size={11} className="inline-icon" /> {formatFullDateTime(item.sendAt)}</span>
                        <span className="date-badge">{formatCountdown(item.sendAt, now)}</span>
                      </div>
                    </div>
                    <div className="scheduled-card-actions">
                      <button
                        type="button"
                        className="date-del"
                        title="Edit message or time"
                        aria-label="Edit scheduled message"
                        onClick={() => startEdit(item)}
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        type="button"
                        className="date-del"
                        title="Send now"
                        aria-label="Send scheduled message now"
                        onClick={() => { if (editingId === item.id) cancelEdit(); onSendNow(item.id) }}
                      >
                        <Send size={14} />
                      </button>
                      <button
                        type="button"
                        className="date-del"
                        title="Cancel & delete"
                        aria-label="Cancel scheduled message"
                        onClick={() => { if (editingId === item.id) cancelEdit(); onDelete(item.id) }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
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

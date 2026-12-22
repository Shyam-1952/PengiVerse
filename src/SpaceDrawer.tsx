import { useState } from 'react'
import { CalendarHeart, Plus, Trash2, X } from 'lucide-react'

export type SpecialDateItem = {
  id: string
  title: string
  date: string // YYYY-MM-DD
  emoji?: string
}

export type SharedSpace = {
  notes: string
  dates: SpecialDateItem[]
}

function countdownLabel(dateStr: string): string {
  const target = new Date(`${dateStr}T00:00:00`)
  if (Number.isNaN(target.getTime())) return dateStr
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const diffDays = Math.round((target.getTime() - today.getTime()) / 86_400_000)
  if (diffDays === 0) return 'Today!'
  if (diffDays === 1) return 'Tomorrow'
  if (diffDays === -1) return 'Yesterday'
  return diffDays > 0 ? `In ${diffDays} days` : `${Math.abs(diffDays)} days ago`
}

export function SpaceDrawer({
  space,
  persisted,
  saving,
  onSave,
  onClose,
}: {
  space: SharedSpace
  persisted: 'drive' | 'session'
  saving: boolean
  onSave: (next: SharedSpace) => void
  onClose: () => void
}) {
  const [notes, setNotes] = useState(space.notes)
  const [title, setTitle] = useState('')
  const [date, setDate] = useState('')
  const [emoji, setEmoji] = useState('💜')

  const addDate = (e: React.FormEvent) => {
    e.preventDefault()
    const cleanTitle = title.trim()
    if (!cleanTitle || !date) return
    const nextDates = [
      ...space.dates,
      { id: crypto.randomUUID(), title: cleanTitle, date, emoji: emoji || '✨' },
    ].sort((a, b) => a.date.localeCompare(b.date))
    onSave({ notes, dates: nextDates })
    setTitle('')
    setDate('')
  }

  const removeDate = (id: string) => {
    onSave({ notes, dates: space.dates.filter(d => d.id !== id) })
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Our Space" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="gallery-panel space-panel">
        <div className="settings-header">
          <h2><CalendarHeart size={17} className="inline-icon" /> Our Space</h2>
          <button className="close-button" aria-label="Close Our Space" onClick={onClose}><X size={18} /></button>
        </div>
        <div className="settings-content space-body">
          <p className="profile-storage-note">
            Shared between both of you · {persisted === 'drive' ? 'Synced to Google Drive' : 'Session cache until Drive is connected'}
          </p>

          <div className="setting-group">
            <label>Special Dates &amp; Countdowns</label>
            {space.dates.length === 0 ? (
              <p className="empty-recordings space-empty">Add an anniversary, birthday, or next meetup countdown.</p>
            ) : (
              <div className="dates-list">
                {space.dates.map(item => (
                  <div key={item.id} className="date-card">
                    <span className="date-emoji">{item.emoji || '✨'}</span>
                    <div className="date-info">
                      <strong>{item.title}</strong>
                      <span>{item.date}</span>
                    </div>
                    <span className="date-badge">{countdownLabel(item.date)}</span>
                    <button type="button" className="date-del" aria-label={`Delete ${item.title}`} onClick={() => removeDate(item.id)}>
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <form className="date-add-form" onSubmit={addDate}>
              <input className="date-emoji-input" value={emoji} onChange={e => setEmoji(e.target.value.slice(0, 4))} aria-label="Emoji" />
              <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Event name…" maxLength={60} aria-label="Event name" />
              <input type="date" value={date} onChange={e => setDate(e.target.value)} aria-label="Event date" />
              <button type="submit" className="secondary-button" disabled={!title.trim() || !date || saving}><Plus size={14} /> Add</button>
            </form>
          </div>

          <div className="profile-divider" />

          <div className="setting-group">
            <label htmlFor="space-shared-notes">Shared Notes / To-Do</label>
            <textarea
              id="space-shared-notes"
              className="space-notes-area"
              rows={5}
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="Write shared reminders, movie ideas, travel lists…"
            />
            <button type="button" className="primary-button compact-button" disabled={saving} onClick={() => onSave({ notes, dates: space.dates })}>
              {saving ? 'Saving…' : 'Save shared notes'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

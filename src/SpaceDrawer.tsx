import { useEffect, useState } from 'react'
import { CalendarHeart, CornerUpRight, MessageSquare, Plus, Star, Trash2, Trophy, X } from 'lucide-react'
import { getDailyQuestion, triggerConfetti } from './enhancements'

export type PlaylistItem = {
  id: string
  title: string
  url: string
  addedBy: 'Shyam' | 'Penguin'
}

export type SpecialDateItem = {
  id: string
  title: string
  date: string // YYYY-MM-DD
  emoji?: string
}

export type ScorePair = { Shyam: number; Penguin: number }

export type AllGameScores = {
  ttt: ScorePair
  c4: ScorePair
  rps: ScorePair
  memory: ScorePair
}

export const DEFAULT_GAME_SCORES: AllGameScores = {
  ttt: { Shyam: 0, Penguin: 0 },
  c4: { Shyam: 0, Penguin: 0 },
  rps: { Shyam: 0, Penguin: 0 },
  memory: { Shyam: 0, Penguin: 0 },
}

export type SharedSpace = {
  notes: string
  dates: SpecialDateItem[]
  scores?: AllGameScores
  playlist?: PlaylistItem[]
}

export type StarredSummary = {
  id: string
  sender: 'Shyam' | 'Penguin'
  text: string
  time: string
  isMedia?: boolean
}

export type MemorySummary = {
  id: string
  name: string
  url: string
  kind: 'image' | 'video'
  sender: 'Shyam' | 'Penguin'
  sentAt: number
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

function memoryAgoLabel(sentAt: number): string {
  const now = new Date()
  const then = new Date(sentAt)
  const dayStart = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diffDays = Math.round((dayStart(now) - dayStart(then)) / 86_400_000)
  if (now.getMonth() === then.getMonth() && now.getDate() === then.getDate() && now.getFullYear() > then.getFullYear()) {
    const yrs = now.getFullYear() - then.getFullYear()
    return `On this day · ${yrs} ${yrs === 1 ? 'year' : 'years'} ago`
  }
  if (diffDays === 0) return 'Today'
  if (diffDays === 1) return 'Yesterday'
  if (diffDays < 30) return `${diffDays} days ago`
  return then.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })
}

export function SpaceDrawer({
  space,
  persisted,
  saving,
  starredItems,
  memories,
  senderName,
  onSave,
  onJumpToMessage,
  onForwardStarred,
  onUnstar,
  onOpenMemory,
  onAnswerDailyQuestion,
  onClose,
}: {
  space: SharedSpace
  persisted: 'drive' | 'session'
  saving: boolean
  starredItems: StarredSummary[]
  memories: MemorySummary[]
  senderName: (id: 'Shyam' | 'Penguin') => string
  onSave: (next: SharedSpace) => void
  onJumpToMessage: (id: string) => void
  onForwardStarred: (text: string) => void
  onUnstar: (id: string) => void
  onOpenMemory: (id: string) => void
  onAnswerDailyQuestion?: (question: string) => void
  onClose: () => void
}) {
  const [tab, setTab] = useState<'dates' | 'memories' | 'starred' | 'scores'>('dates')
  const [notes, setNotes] = useState(space.notes)
  const [title, setTitle] = useState('')
  const [date, setDate] = useState('')
  const [emoji, setEmoji] = useState('💜')

  const scores = space.scores || DEFAULT_GAME_SCORES
  const dailyQ = getDailyQuestion()

  useEffect(() => {
    if (space.dates.some(d => countdownLabel(d.date) === 'Today!')) {
      triggerConfetti()
    }
  }, [])

  const addDate = (e: React.FormEvent) => {
    e.preventDefault()
    const cleanTitle = title.trim()
    if (!cleanTitle || !date) return
    const nextDates = [
      ...space.dates,
      { id: crypto.randomUUID(), title: cleanTitle, date, emoji: emoji || '✨' },
    ].sort((a, b) => a.date.localeCompare(b.date))
    onSave({ ...space, notes, dates: nextDates })
    setTitle('')
    setDate('')
  }

  const removeDate = (id: string) => {
    onSave({ ...space, notes, dates: space.dates.filter(d => d.id !== id) })
  }

  const now = new Date()
  const onThisDay = memories.filter(m => {
    const d = new Date(m.sentAt)
    return d.getDate() === now.getDate() && d.getMonth() === now.getMonth() && d.getFullYear() < now.getFullYear()
  })

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Our Space" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="gallery-panel space-panel">
        <div className="settings-header">
          <h2><CalendarHeart size={17} className="inline-icon" /> Our Space</h2>
          <button className="close-button" aria-label="Close Our Space" onClick={onClose}><X size={18} /></button>
        </div>
        <div className="gallery-tabs">
          <button type="button" className={tab === 'dates' ? 'active' : ''} onClick={() => setTab('dates')}>Dates &amp; Notes</button>
          <button type="button" className={tab === 'memories' ? 'active' : ''} onClick={() => setTab('memories')}>Memories ({memories.length})</button>
          <button type="button" className={tab === 'starred' ? 'active' : ''} onClick={() => setTab('starred')}><Star size={12} className="inline-icon" />Starred ({starredItems.length})</button>
          <button type="button" className={tab === 'scores' ? 'active' : ''} onClick={() => setTab('scores')}><Trophy size={12} className="inline-icon" />Scores</button>
        </div>

        <div className="settings-content space-body">
          <p className="profile-storage-note">
            Shared between both of you · {persisted === 'drive' ? 'Synced to Google Drive' : 'Session cache until Drive is connected'}
          </p>

          {tab === 'dates' && (
            <>
              <div className="daily-question-card">
                <label>Daily Question</label>
                <p>{dailyQ}</p>
                {onAnswerDailyQuestion && (
                  <button type="button" className="secondary-button" onClick={() => { onAnswerDailyQuestion(`💬 Daily Question: "${dailyQ}"\n`); onClose() }}>
                    <MessageSquare size={13} /> Answer in chat
                  </button>
                )}
              </div>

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
                <button type="button" className="primary-button compact-button" disabled={saving} onClick={() => onSave({ ...space, notes, dates: space.dates })}>
                  {saving ? 'Saving…' : 'Save shared notes'}
                </button>
              </div>
            </>
          )}

          {tab === 'memories' && (
            <>
              {onThisDay.length > 0 && (
                <div className="setting-group">
                  <label>✨ On This Day</label>
                  <div className="memories-grid">
                    {onThisDay.map(m => (
                      <button key={m.id} type="button" className="memory-card" onClick={() => { onOpenMemory(m.id); onClose() }}>
                        {m.kind === 'image' ? <img src={m.url} alt={m.name} /> : <video src={m.url} muted playsInline />}
                        <span>{memoryAgoLabel(m.sentAt)}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="setting-group">
                <label>Photo &amp; Video Timeline</label>
                {memories.length === 0 ? (
                  <p className="empty-recordings space-empty">Shared photos and videos will appear here chronologically.</p>
                ) : (
                  <div className="memories-grid">
                    {memories.map(m => (
                      <button key={m.id} type="button" className="memory-card" onClick={() => { onOpenMemory(m.id); onClose() }}>
                        {m.kind === 'image' ? <img src={m.url} alt={m.name} /> : <video src={m.url} muted playsInline />}
                        <span>{senderName(m.sender)} · {memoryAgoLabel(m.sentAt)}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {tab === 'starred' && (
            <div className="dates-list">
              {starredItems.length === 0 ? (
                <p className="empty-recordings space-empty">Tap the star icon on any message to save love notes, addresses, or plans here.</p>
              ) : starredItems.map(item => (
                <div key={item.id} className="starred-card">
                  <div className="starred-copy" onClick={() => { onJumpToMessage(item.id); onClose() }}>
                    <strong>{senderName(item.sender)} · {item.time}</strong>
                    <p>{item.isMedia ? `📎 ${item.text}` : item.text}</p>
                  </div>
                  <div className="starred-actions">
                    {!item.isMedia && (
                      <button type="button" className="date-del" title="Forward to composer" onClick={() => { onForwardStarred(item.text); onClose() }}>
                        <CornerUpRight size={14} />
                      </button>
                    )}
                    <button type="button" className="date-del" title="Remove star" onClick={() => onUnstar(item.id)}>
                      <Star size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {tab === 'scores' && (
            <div className="dates-list">
              {([
                ['ttt', 'Tic-Tac-Toe'],
                ['c4', 'Connect 4'],
                ['rps', 'Rock-Paper-Scissors'],
                ['memory', 'Memory Match'],
              ] as const).map(([key, label]) => (
                <div key={key} className="date-card">
                  <span className="date-emoji">🏆</span>
                  <div className="date-info">
                    <strong>{label}</strong>
                    <span>{senderName('Shyam')}: {scores[key].Shyam} · {senderName('Penguin')}: {scores[key].Penguin}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

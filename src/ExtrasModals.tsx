import { useState } from 'react'
import { BarChart3, Plus, Sparkles, Trash2, Wifi, X } from 'lucide-react'
import { CHANGELOG_ITEMS, CHANGELOG_VERSION } from './enhancements'

export type PollPayload = {
  kind: 'poll'
  question: string
  options: string[]
  votes: Record<string, 'Shyam' | 'Penguin' | string[]>
}

export const POLL_PREFIX = '__PV_POLL__:'

export function encodePollMessage(question: string, options: string[]): string {
  const votes: Record<string, string[]> = {}
  options.forEach((_, idx) => { votes[String(idx)] = [] })
  return `${POLL_PREFIX}${JSON.stringify({ kind: 'poll', question, options, votes })}`
}

export function parsePollMessage(text: string): { question: string; options: string[]; votes: Record<string, string[]> } | null {
  if (!text.startsWith(POLL_PREFIX)) return null
  try {
    const parsed = JSON.parse(text.slice(POLL_PREFIX.length))
    if (parsed?.kind === 'poll' && typeof parsed.question === 'string' && Array.isArray(parsed.options)) {
      const votes: Record<string, string[]> = {}
      parsed.options.forEach((_: unknown, idx: number) => {
        const raw = parsed.votes?.[String(idx)]
        votes[String(idx)] = Array.isArray(raw) ? raw.filter((u: unknown): u is string => typeof u === 'string') : []
      })
      return { question: parsed.question, options: parsed.options.map(String), votes }
    }
    return null
  } catch {
    return null
  }
}

export function PollBubbleCard({
  poll,
  myId,
  onVote,
}: {
  poll: { question: string; options: string[]; votes: Record<string, string[]> }
  myId: 'Shyam' | 'Penguin'
  onVote: (optionIndex: number) => void
}) {
  const totalVotes = Object.values(poll.votes).reduce((sum, list) => sum + list.length, 0)
  return (
    <div className="poll-card">
      <div className="poll-header"><BarChart3 size={13} /> <span>Poll</span></div>
      <strong className="poll-question">{poll.question}</strong>
      <div className="poll-options">
        {poll.options.map((opt, idx) => {
          const voters = poll.votes[String(idx)] || []
          const mine = voters.includes(myId)
          const pct = totalVotes > 0 ? Math.round((voters.length / totalVotes) * 100) : 0
          return (
            <button
              key={idx}
              type="button"
              className={`poll-opt-btn${mine ? ' mine' : ''}`}
              onClick={() => onVote(idx)}
            >
              <span className="poll-opt-fill" style={{ width: `${pct}%` }} />
              <span className="poll-opt-label">{opt}</span>
              <span className="poll-opt-count">{voters.length > 0 ? `${voters.length} (${pct}%)` : ''}</span>
            </button>
          )
        })}
      </div>
      <span className="poll-foot">{totalVotes} {totalVotes === 1 ? 'vote' : 'votes'}</span>
    </div>
  )
}

export function PollCreateModal({
  onCreate,
  onClose,
}: {
  onCreate: (question: string, options: string[]) => void
  onClose: () => void
}) {
  const [question, setQuestion] = useState('')
  const [options, setOptions] = useState(['', ''])

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const q = question.trim()
    const opts = options.map(o => o.trim()).filter(Boolean)
    if (!q || opts.length < 2) return
    onCreate(q, opts.slice(0, 4))
    onClose()
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Create Poll" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="profile-settings-panel">
        <div className="settings-header">
          <h2><BarChart3 size={16} className="inline-icon" /> Create a Poll</h2>
          <button type="button" className="close-button" aria-label="Close poll creator" onClick={onClose}><X size={18} /></button>
        </div>
        <form className="settings-content profile-form" onSubmit={submit}>
          <div className="setting-group">
            <label htmlFor="poll-q">Question</label>
            <input id="poll-q" value={question} onChange={e => setQuestion(e.target.value)} placeholder="Dinner tonight?" maxLength={100} autoFocus />
          </div>
          <div className="setting-group">
            <label>Options (2–4)</label>
            {options.map((opt, idx) => (
              <div key={idx} className="pin-row">
                <input
                  value={opt}
                  onChange={e => setOptions(prev => prev.map((v, i) => i === idx ? e.target.value : v))}
                  placeholder={`Option ${idx + 1}`}
                  maxLength={50}
                />
                {options.length > 2 && (
                  <button type="button" className="secondary-button" aria-label="Remove option" onClick={() => setOptions(prev => prev.filter((_, i) => i !== idx))}>
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            ))}
            {options.length < 4 && (
              <button type="button" className="secondary-button" onClick={() => setOptions(prev => [...prev, ''])}>
                <Plus size={14} /> Add option
              </button>
            )}
          </div>
          <button type="submit" className="primary-button compact-button" disabled={!question.trim() || options.filter(o => o.trim()).length < 2}>
            Send Poll
          </button>
        </form>
      </div>
    </div>
  )
}

export function ChangelogModal({ onClose }: { onClose: () => void }) {
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="What's New" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="gallery-panel space-panel">
        <div className="settings-header">
          <h2><Sparkles size={16} className="inline-icon" /> What&apos;s New ({CHANGELOG_VERSION})</h2>
          <button type="button" className="close-button" aria-label="Close changelog" onClick={onClose}><X size={18} /></button>
        </div>
        <div className="settings-content space-body">
          <div className="dates-list">
            {CHANGELOG_ITEMS.map(item => (
              <div key={item.title} className="changelog-card">
                <span className="date-badge">{item.badge}</span>
                <div>
                  <strong>{item.title}</strong>
                  <p>{item.detail}</p>
                </div>
              </div>
            ))}
          </div>
          <button type="button" className="primary-button compact-button" onClick={onClose}>Got it!</button>
        </div>
      </div>
    </div>
  )
}

export type CallLiveStats = {
  rttMs: number | null
  bitrateKbps: number | null
  audioBitrateKbps?: number | null
  packetLossPct: number | null
  resolution: string
  recvResolution?: string
  fps?: number | null
  codec?: string
  route?: string
}

export function CallStatsOverlay({
  stats,
  onClose,
}: {
  stats: CallLiveStats
  onClose: () => void
}) {
  return (
    <div className="call-stats-overlay" role="status" aria-label="Call quality stats">
      <div className="call-stats-head">
        <span><Wifi size={12} className="inline-icon" /> Call Stats</span>
        <button type="button" aria-label="Close stats" onClick={onClose}><X size={12} /></button>
      </div>
      <div className="call-stats-grid">
        <div><small>Latency</small><strong>{stats.rttMs !== null ? `${stats.rttMs} ms` : '—'}</strong></div>
        <div><small>Route</small><strong>{stats.route || '—'}</strong></div>
        <div><small>Video</small><strong>{stats.resolution ? `${stats.resolution}${stats.fps ? ` @ ${stats.fps}fps` : ''}` : 'Audio'}</strong></div>
        <div><small>Received</small><strong>{stats.recvResolution || '—'}</strong></div>
        <div><small>Bitrate</small><strong>{stats.bitrateKbps !== null ? `${stats.bitrateKbps} kbps` : '—'}</strong></div>
        <div><small>Audio</small><strong>{stats.audioBitrateKbps !== undefined && stats.audioBitrateKbps !== null ? `${stats.audioBitrateKbps} kbps` : '—'}</strong></div>
        <div><small>Codec</small><strong>{stats.codec || '—'}</strong></div>
        <div><small>Loss</small><strong>{stats.packetLossPct !== null ? `${stats.packetLossPct}%` : '—'}</strong></div>
      </div>
    </div>
  )
}

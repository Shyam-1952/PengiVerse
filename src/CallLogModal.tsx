import { useMemo, useState } from 'react'
import { Phone, PhoneIncoming, PhoneMissed, PhoneOutgoing, RefreshCw, Trash2, Video, X } from 'lucide-react'

export type CallLogEntry = {
  id: string
  caller: 'Shyam' | 'Penguin'
  callee: 'Shyam' | 'Penguin'
  mode: 'video' | 'audio'
  status: 'completed' | 'missed' | 'declined' | 'busy' | 'cancelled' | 'failed'
  startedAt: number
  answeredAt?: number
  endedAt: number
  durationSec: number
}

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec || 0))
  if (s === 0) return ''
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const rem = s % 60
  if (h > 0) return `${h}h ${m}m`
  if (m > 0) return `${m}m ${rem}s`
  return `${rem}s`
}

function formatCallTime(ts: number): string {
  if (!ts) return ''
  const d = new Date(ts)
  const now = new Date()
  const sameDay = d.toDateString() === now.toDateString()
  const yest = new Date(now)
  yest.setDate(now.getDate() - 1)
  const timeStr = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  if (sameDay) return `Today, ${timeStr}`
  if (d.toDateString() === yest.toDateString()) return `Yesterday, ${timeStr}`
  return `${d.toLocaleDateString([], { day: '2-digit', month: 'short' })}, ${timeStr}`
}

export function CallLogModal({
  logs,
  myId,
  partnerName,
  loading,
  error,
  onRefresh,
  onCallBack,
  onDelete,
  onClearAll,
  onClose,
}: {
  logs: CallLogEntry[]
  myId: 'Shyam' | 'Penguin'
  partnerName: string
  loading: boolean
  error: string
  onRefresh: () => void
  onCallBack: (mode: 'video' | 'audio') => void
  onDelete: (id: string) => void
  onClearAll: () => void
  onClose: () => void
}) {
  const [filter, setFilter] = useState<'all' | 'video' | 'audio' | 'missed'>('all')

  const isMissedForMe = (entry: CallLogEntry) => {
    const incoming = entry.callee === myId
    return incoming && (entry.status === 'missed' || entry.status === 'cancelled' || entry.status === 'busy')
  }

  const stats = useMemo(() => {
    let totalSec = 0
    let incomingSec = 0
    let outgoingSec = 0
    let missed = 0
    for (const item of logs) {
      const dur = item.durationSec || 0
      totalSec += dur
      if (item.caller === myId) outgoingSec += dur
      else incomingSec += dur
      if (isMissedForMe(item)) missed += 1
    }
    return { total: logs.length, totalSec, incomingSec, outgoingSec, missed }
  }, [logs, myId])

  const filtered = useMemo(() => {
    return logs.filter(entry => {
      if (filter === 'video') return entry.mode === 'video'
      if (filter === 'audio') return entry.mode === 'audio'
      if (filter === 'missed') return isMissedForMe(entry) || entry.status === 'missed'
      return true
    })
  }, [logs, filter, myId])

  const labelForStatus = (entry: CallLogEntry) => {
    const outgoing = entry.caller === myId
    if (entry.status === 'completed') return outgoing ? 'Outgoing' : 'Incoming'
    if (entry.status === 'declined') return outgoing ? 'Declined' : 'Declined by you'
    if (entry.status === 'busy') return outgoing ? 'Busy' : 'Missed (busy)'
    if (entry.status === 'cancelled') return outgoing ? 'Cancelled' : 'Missed'
    if (entry.status === 'missed') return outgoing ? 'No answer' : 'Missed'
    return 'Failed'
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Call history" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="gallery-panel calllog-panel">
        <div className="settings-header">
          <h2><Phone size={17} className="inline-icon" /> Call History</h2>
          <div className="calllog-head-actions">
            <button type="button" className="icon-ghost-btn" onClick={onRefresh} disabled={loading} title="Refresh call logs" aria-label="Refresh call logs">
              <RefreshCw size={15} className={loading ? 'spin' : ''} />
            </button>
            {logs.length > 0 && (
              <button
                type="button"
                className="icon-ghost-btn danger"
                onClick={() => { if (window.confirm('Clear all call history for both users?')) onClearAll() }}
                title="Clear all call logs"
                aria-label="Clear all call logs"
              >
                <Trash2 size={15} />
              </button>
            )}
            <button type="button" className="close-button" aria-label="Close call history" onClick={onClose}><X size={18} /></button>
          </div>
        </div>

        <div className="settings-content calllog-body">
          <div className="calllog-summary">
            <div><small>Total</small><strong>{stats.total}</strong></div>
            <div><small>Talk time</small><strong>{formatDuration(stats.totalSec) || '0s'}</strong></div>
            <div><small>Missed</small><strong className={stats.missed > 0 ? 'missed-accent' : ''}>{stats.missed}</strong></div>
          </div>
          <div className="calllog-summary-split">
            <div className="split-in">
              <PhoneIncoming size={14} />
              <div><small>Incoming talk time</small><strong>{formatDuration(stats.incomingSec) || '0s'}</strong></div>
            </div>
            <div className="split-out">
              <PhoneOutgoing size={14} />
              <div><small>Outgoing talk time</small><strong>{formatDuration(stats.outgoingSec) || '0s'}</strong></div>
            </div>
          </div>

          <div className="calllog-filters" role="tablist" aria-label="Filter call logs">
            {(['all', 'video', 'audio', 'missed'] as const).map(key => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={filter === key}
                className={filter === key ? 'active' : ''}
                onClick={() => setFilter(key)}
              >
                {key === 'all' ? 'All' : key === 'video' ? 'Video' : key === 'audio' ? 'Audio' : 'Missed'}
              </button>
            ))}
          </div>

          {error && <p className="watch-drive-error">{error}</p>}

          {loading && logs.length === 0 ? (
            <p className="empty-recordings">Loading call history…</p>
          ) : filtered.length === 0 ? (
            <p className="empty-recordings">No {filter === 'all' ? '' : `${filter} `}calls yet.</p>
          ) : (
            <div className="calllog-list">
              {filtered.map(entry => {
                const outgoing = entry.caller === myId
                const missed = entry.status === 'missed' || entry.status === 'busy' || (!outgoing && entry.status === 'cancelled') || entry.status === 'declined'
                const Icon = missed ? PhoneMissed : outgoing ? PhoneOutgoing : PhoneIncoming
                const dur = formatDuration(entry.durationSec)
                return (
                  <div key={entry.id} className={`calllog-row${missed && !outgoing ? ' missed' : ''}`}>
                    <div className={`calllog-dir-icon${missed ? ' is-missed' : outgoing ? ' is-out' : ' is-in'}`}>
                      <Icon size={16} />
                    </div>
                    <div className="calllog-meta">
                      <div className="calllog-title-row">
                        <strong>{partnerName}</strong>
                        <span className={`calllog-mode-pill ${entry.mode}`}>
                          {entry.mode === 'video' ? <><Video size={10} /> Video</> : <><Phone size={10} /> Audio</>}
                        </span>
                      </div>
                      <span className="calllog-sub">
                        {labelForStatus(entry)}
                        {dur ? ` · ${dur}` : ''}
                        {' · '}
                        {formatCallTime(entry.startedAt)}
                      </span>
                    </div>
                    <div className="calllog-row-actions">
                      <button
                        type="button"
                        className="secondary-button calllog-cb-btn"
                        title={`Call back (${entry.mode})`}
                        aria-label={`Call back ${partnerName} with ${entry.mode}`}
                        onClick={() => { onClose(); onCallBack(entry.mode) }}
                      >
                        {entry.mode === 'video' ? <Video size={14} /> : <Phone size={14} />}
                      </button>
                      <button
                        type="button"
                        className="date-del"
                        title="Delete entry"
                        aria-label="Delete call log entry"
                        onClick={() => onDelete(entry.id)}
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

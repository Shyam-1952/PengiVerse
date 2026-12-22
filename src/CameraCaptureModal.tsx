import { useEffect, useRef, useState } from 'react'
import { Camera, RotateCcw, Send, Square, SwitchCamera, Video, X } from 'lucide-react'

function timestampSlug() {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

function pickSupportedVideoMime(): string {
  if (typeof MediaRecorder === 'undefined') return ''
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
    'video/mp4',
  ]
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime
    } catch { /* ignore */ }
  }
  return ''
}

export function CameraCaptureModal({
  onCapture,
  onClose,
}: {
  onCapture: (file: File) => void
  onClose: () => void
}) {
  const [mode, setMode] = useState<'photo' | 'video'>('photo')
  const [facing, setFacing] = useState<'user' | 'environment'>('user')
  const [streamReady, setStreamReady] = useState(false)
  const [error, setError] = useState('')
  const [recording, setRecording] = useState(false)
  const [recSeconds, setRecSeconds] = useState(0)
  const [capturedFile, setCapturedFile] = useState<File | null>(null)
  const [capturedUrl, setCapturedUrl] = useState('')

  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const nativeInputRef = useRef<HTMLInputElement>(null)

  const stopStream = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try { recorderRef.current.stop() } catch { /* ignore */ }
    }
    recorderRef.current = null
    streamRef.current?.getTracks().forEach(t => t.stop())
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
    setStreamReady(false)
    setRecording(false)
  }

  useEffect(() => {
    if (capturedFile) return
    let cancelled = false
    setError('')
    setStreamReady(false)

    const openCamera = async () => {
      stopStream()
      const wantAudio = mode === 'video'
      const attempts: MediaTrackConstraints[] = [
        { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } },
        { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } },
        { facingMode: facing },
        {},
      ]
      let stream: MediaStream | null = null
      let lastErr: unknown = null
      for (const video of attempts) {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: Object.keys(video).length ? video : true,
            audio: wantAudio ? { echoCancellation: true, noiseSuppression: true } : false,
          })
          break
        } catch (err) {
          lastErr = err
          if (err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'NotFoundError' || err.name === 'NotReadableError')) {
            break
          }
        }
      }
      if (cancelled) {
        stream?.getTracks().forEach(t => t.stop())
        return
      }
      if (!stream) {
        const msg = lastErr instanceof DOMException && lastErr.name === 'NotAllowedError'
          ? 'Camera permission denied. Allow camera access or use System Camera below.'
          : 'Could not open camera on this device.'
        setError(msg)
        return
      }
      streamRef.current = stream
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        videoRef.current.muted = true
        videoRef.current.play().catch(() => undefined)
      }
      setStreamReady(true)
    }

    openCamera()
    return () => {
      cancelled = true
      stopStream()
    }
  }, [facing, mode, capturedFile])

  useEffect(() => {
    if (!recording) { setRecSeconds(0); return }
    const timer = window.setInterval(() => setRecSeconds(s => s + 1), 1000)
    return () => window.clearInterval(timer)
  }, [recording])

  useEffect(() => {
    return () => {
      if (capturedUrl) URL.revokeObjectURL(capturedUrl)
    }
  }, [capturedUrl])

  const takePhoto = () => {
    const video = videoRef.current
    if (!video || !video.videoWidth || !video.videoHeight) return
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    if (facing === 'user') {
      ctx.translate(canvas.width, 0)
      ctx.scale(-1, 1)
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    canvas.toBlob(blob => {
      if (!blob) return
      const file = new File([blob], `photo_${timestampSlug()}.jpg`, { type: 'image/jpeg' })
      if (capturedUrl) URL.revokeObjectURL(capturedUrl)
      setCapturedUrl(URL.createObjectURL(file))
      setCapturedFile(file)
      stopStream()
    }, 'image/jpeg', 0.94)
  }

  const toggleRecordVideo = () => {
    if (recording) {
      recorderRef.current?.stop()
      setRecording(false)
      return
    }
    const stream = streamRef.current
    if (!stream || typeof MediaRecorder === 'undefined') {
      setError('Video recording is not supported in this browser.')
      return
    }
    chunksRef.current = []
    const mimeType = pickSupportedVideoMime()
    try {
      const rec = mimeType
        ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 4_000_000 })
        : new MediaRecorder(stream)
      rec.ondataavailable = ev => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data)
      }
      rec.onstop = () => {
        const finalType = rec.mimeType || mimeType || 'video/webm'
        const ext = finalType.includes('mp4') ? 'mp4' : 'webm'
        const blob = new Blob(chunksRef.current, { type: finalType })
        chunksRef.current = []
        if (blob.size === 0) return
        const file = new File([blob], `video_${timestampSlug()}.${ext}`, { type: finalType })
        setCapturedUrl(prev => { if (prev) URL.revokeObjectURL(prev); return URL.createObjectURL(file) })
        setCapturedFile(file)
        stopStream()
      }
      recorderRef.current = rec
      rec.start(250)
      setRecording(true)
    } catch {
      setError('Could not start video recording.')
    }
  }

  const retake = () => {
    if (capturedUrl) URL.revokeObjectURL(capturedUrl)
    setCapturedUrl('')
    setCapturedFile(null)
  }

  const handleClose = () => {
    stopStream()
    onClose()
  }

  const isVideoFile = capturedFile?.type.startsWith('video/')

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Camera" onClick={e => { if (e.target === e.currentTarget) handleClose() }}>
      <div className="gallery-panel camera-modal-panel">
        <div className="settings-header">
          <h2><Camera size={17} className="inline-icon" /> Camera</h2>
          <button type="button" className="close-button" aria-label="Close camera" onClick={handleClose}><X size={18} /></button>
        </div>

        <div className="camera-stage">
          {capturedFile && capturedUrl ? (
            isVideoFile ? (
              <video src={capturedUrl} controls autoPlay playsInline className="camera-preview-media" />
            ) : (
              <img src={capturedUrl} alt="Captured photo preview" className="camera-preview-media" />
            )
          ) : error ? (
            <div className="camera-error-box">
              <Camera size={32} />
              <p>{error}</p>
              <button type="button" className="secondary-button" onClick={() => nativeInputRef.current?.click()}>
                Open System Camera
              </button>
            </div>
          ) : (
            <>
              <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                className={`camera-preview-media${facing === 'user' ? ' mirrored-video' : ''}`}
              />
              {!streamReady && <div className="camera-loading">Starting camera…</div>}
              {recording && (
                <div className="camera-rec-pill">
                  <span /> REC {String(Math.floor(recSeconds / 60)).padStart(2, '0')}:{String(recSeconds % 60).padStart(2, '0')}
                </div>
              )}
            </>
          )}
        </div>

        <input
          ref={nativeInputRef}
          type="file"
          accept={mode === 'video' ? 'video/*' : 'image/*'}
          capture="environment"
          style={{ display: 'none' }}
          onChange={e => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) {
              stopStream()
              onCapture(file)
            }
          }}
        />

        <div className="camera-controls">
          {capturedFile ? (
            <div className="camera-review-actions">
              <button type="button" className="secondary-button" onClick={retake}>
                <RotateCcw size={16} /> Retake
              </button>
              <button
                type="button"
                className="primary-button"
                onClick={() => {
                  const file = capturedFile
                  stopStream()
                  onCapture(file)
                }}
              >
                <Send size={16} /> Send {isVideoFile ? 'video' : 'photo'}
              </button>
            </div>
          ) : (
            <>
              <div className="camera-mode-tabs">
                <button type="button" className={mode === 'photo' ? 'active' : ''} disabled={recording} onClick={() => setMode('photo')}>
                  <Camera size={14} /> Photo
                </button>
                <button type="button" className={mode === 'video' ? 'active' : ''} disabled={recording} onClick={() => setMode('video')}>
                  <Video size={14} /> Video
                </button>
              </div>
              <div className="camera-shutter-row">
                <button
                  type="button"
                  className="camera-side-btn"
                  title="Open system camera app"
                  aria-label="Open system camera app"
                  disabled={recording}
                  onClick={() => nativeInputRef.current?.click()}
                >
                  <Camera size={17} />
                </button>
                <button
                  type="button"
                  className={`camera-shutter-btn${mode === 'video' ? ' video-mode' : ''}${recording ? ' recording' : ''}`}
                  aria-label={mode === 'photo' ? 'Take photo' : recording ? 'Stop recording' : 'Start recording'}
                  disabled={!streamReady}
                  onClick={mode === 'photo' ? takePhoto : toggleRecordVideo}
                >
                  {recording ? <Square size={22} fill="currentColor" /> : <span className="shutter-inner" />}
                </button>
                <button
                  type="button"
                  className="camera-side-btn"
                  title="Flip camera"
                  aria-label="Flip camera"
                  disabled={recording}
                  onClick={() => setFacing(prev => prev === 'user' ? 'environment' : 'user')}
                >
                  <SwitchCamera size={18} />
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

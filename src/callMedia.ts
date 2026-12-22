export type VideoQualityPreset = 'max' | '1080p' | '720p' | '480p'
export type AudioModePreset = 'voice_pro' | 'studio' | 'natural'

export type CallQualityPrefs = {
  videoPreset: VideoQualityPreset
  audioMode: AudioModePreset
  autoGainControl: boolean
  highPassFilter: boolean
  noiseGate: boolean
  voiceClarityEq: boolean
  compressor: boolean
  mirrorSelf: boolean
  vividVideo: boolean
  fitMode: 'contain' | 'cover'
}

const CALL_QUALITY_KEY = 'pengiverse-call-quality-prefs'

export const DEFAULT_CALL_QUALITY_PREFS: CallQualityPrefs = {
  videoPreset: 'max',
  audioMode: 'voice_pro',
  autoGainControl: true,
  highPassFilter: true,
  noiseGate: true,
  voiceClarityEq: true,
  compressor: true,
  mirrorSelf: true,
  vividVideo: true,
  fitMode: 'contain',
}

export function loadCallQualityPrefs(): CallQualityPrefs {
  try {
    const raw = localStorage.getItem(CALL_QUALITY_KEY)
    if (!raw) return { ...DEFAULT_CALL_QUALITY_PREFS }
    const p = JSON.parse(raw) as Partial<CallQualityPrefs>
    const validVideo: VideoQualityPreset[] = ['max', '1080p', '720p', '480p']
    const validAudio: AudioModePreset[] = ['voice_pro', 'studio', 'natural']
    return {
      videoPreset: validVideo.includes(p.videoPreset as VideoQualityPreset) ? (p.videoPreset as VideoQualityPreset) : 'max',
      audioMode: validAudio.includes(p.audioMode as AudioModePreset) ? (p.audioMode as AudioModePreset) : 'voice_pro',
      autoGainControl: p.autoGainControl !== false,
      highPassFilter: p.highPassFilter !== false,
      noiseGate: p.noiseGate !== false,
      voiceClarityEq: p.voiceClarityEq !== false,
      compressor: p.compressor !== false,
      mirrorSelf: p.mirrorSelf !== false,
      vividVideo: p.vividVideo !== false,
      fitMode: p.fitMode === 'cover' ? 'cover' : 'contain',
    }
  } catch {
    return { ...DEFAULT_CALL_QUALITY_PREFS }
  }
}

export function saveCallQualityPrefs(prefs: CallQualityPrefs) {
  try { localStorage.setItem(CALL_QUALITY_KEY, JSON.stringify(prefs)) } catch { /* ignore */ }
}

const VIDEO_PROFILES: Record<VideoQualityPreset, { width: number; height: number; fps: number; maxBitrate: number; minBitrate: number; startBitrate: number }> = {
  max:   { width: 3840, height: 2160, fps: 60, maxBitrate: 8_000_000, minBitrate: 600_000, startBitrate: 2_500_000 },
  '1080p': { width: 1920, height: 1080, fps: 60, maxBitrate: 4_500_000, minBitrate: 450_000, startBitrate: 1_800_000 },
  '720p':  { width: 1280, height: 720,  fps: 30, maxBitrate: 2_200_000, minBitrate: 300_000, startBitrate: 1_000_000 },
  '480p':  { width: 854,  height: 480,  fps: 30, maxBitrate: 900_000,   minBitrate: 150_000, startBitrate: 500_000 },
}

export async function captureBestVideoStream(
  deviceId: string | undefined,
  preset: VideoQualityPreset,
): Promise<MediaStream> {
  const target = VIDEO_PROFILES[preset]
  const baseDevice: MediaTrackConstraints = deviceId ? { deviceId: { exact: deviceId } } : {}

  // Try requested ceiling first, then gracefully step down if driver rejects
  const attempts: (MediaTrackConstraints | boolean)[] = [
    {
      ...baseDevice,
      width: { ideal: target.width },
      height: { ideal: target.height },
      frameRate: { ideal: target.fps },
      aspectRatio: { ideal: 16 / 9 },
      resizeMode: 'none',
    } as MediaTrackConstraints & { resizeMode?: string },
    {
      ...baseDevice,
      width: { ideal: Math.min(target.width, 1920) },
      height: { ideal: Math.min(target.height, 1080) },
      frameRate: { ideal: Math.min(target.fps, 30) },
    },
    {
      ...baseDevice,
      width: { ideal: Math.min(target.width, 1280) },
      height: { ideal: Math.min(target.height, 720) },
      frameRate: { ideal: 30 },
    },
    deviceId ? { deviceId: { exact: deviceId } } : true,
  ]

  let stream: MediaStream | null = null
  let lastErr: unknown = null
  for (const videoConstraints of attempts) {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: videoConstraints, audio: false })
      break
    } catch (err) {
      lastErr = err
      if (err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'NotFoundError' || err.name === 'NotReadableError')) {
        throw err
      }
    }
  }
  if (!stream) throw lastErr ?? new Error('Could not open camera')

  const track = stream.getVideoTracks()[0]
  if (track) {
    try {
      if ('contentHint' in track) track.contentHint = 'motion'
    } catch { /* ignore */ }

    // For "max", inspect camera's reported max capabilities and push it to the exact top mode
    if (preset === 'max' && typeof track.getCapabilities === 'function') {
      try {
        const caps = track.getCapabilities() as MediaTrackCapabilities & {
          width?: { max?: number }
          height?: { max?: number }
          frameRate?: { max?: number }
        }
        const cur = track.getSettings()
        const maxW = caps.width?.max
        const maxH = caps.height?.max
        const maxFps = caps.frameRate?.max ? Math.min(60, Math.round(caps.frameRate.max)) : 60
        if (maxW && maxH && ((cur.width || 0) < maxW || (cur.height || 0) < maxH || (cur.frameRate || 0) < Math.min(30, maxFps))) {
          await track.applyConstraints({
            width: { ideal: maxW },
            height: { ideal: maxH },
            frameRate: { ideal: maxFps },
          })
        }
      } catch { /* driver declined max push; keep captured stream */ }
    }
  }

  return stream
}

export async function captureBestAudioStream(
  deviceId: string | undefined,
  audioPrefs: { echoCancellation: boolean; noiseSuppression: boolean },
  qualityPrefs: CallQualityPrefs,
): Promise<MediaStream> {
  const isNatural = qualityPrefs.audioMode === 'natural'
  const isStudio = qualityPrefs.audioMode === 'studio'
  const baseDevice: MediaTrackConstraints = deviceId ? { deviceId: { exact: deviceId } } : {}

  const constraints: MediaTrackConstraints = {
    ...baseDevice,
    echoCancellation: audioPrefs.echoCancellation,
    noiseSuppression: isNatural ? false : audioPrefs.noiseSuppression,
    autoGainControl: isNatural ? false : qualityPrefs.autoGainControl,
    sampleRate: { ideal: 48000 },
    sampleSize: { ideal: 16 },
    channelCount: { ideal: isStudio ? 2 : 1 },
  }

  // Chromium legacy high-quality DSP hints (ignored safely by other browsers)
  const ext = constraints as MediaTrackConstraints & Record<string, unknown>
  if (!isNatural && audioPrefs.noiseSuppression) {
    ext.googNoiseSuppression = true
    ext.googHighpassFilter = true
  }
  if (!isNatural && qualityPrefs.autoGainControl) {
    ext.googAutoGainControl = true
  }
  ext.googEchoCancellation = audioPrefs.echoCancellation

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: constraints, video: false })
    const track = stream.getAudioTracks()[0]
    if (track && 'contentHint' in track) {
      try { track.contentHint = isStudio ? 'music' : 'speech' } catch { /* ignore */ }
    }
    return stream
  } catch (err) {
    if (err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'NotFoundError' || err.name === 'NotReadableError')) {
      throw err
    }
    return navigator.mediaDevices.getUserMedia({
      audio: {
        ...baseDevice,
        echoCancellation: audioPrefs.echoCancellation,
        noiseSuppression: audioPrefs.noiseSuppression,
      },
      video: false,
    })
  }
}

export type VoiceEnhancerHandle = {
  track: MediaStreamTrack
  update: (prefs: CallQualityPrefs) => void
  getLevel: () => number
  dispose: () => void
}

/**
 * Real-time Web Audio DSP pipeline for broadcast-grade call audio:
 * - High-pass filter (85 Hz) removes AC hum, fan rumble, and desk bumps
 * - Mud-cut peaking EQ (320 Hz, -2.5 dB) reduces boxy room reverb
 * - Presence peaking EQ (2.8 kHz, +3 dB) boosts vocal clarity & intelligibility
 * - Low-pass filter (14 kHz) removes ultrasonic/aliasing hiss
 * - Adaptive soft noise gate (smooth attack/release expander, never clips words)
 * - Dynamics compressor keeps whispers audible and laughs clean
 * - Soft output limiter prevents digital clipping
 */
export function createVoiceEnhancer(
  rawStream: MediaStream,
  initialPrefs: CallQualityPrefs,
): VoiceEnhancerHandle | null {
  const rawTrack = rawStream.getAudioTracks()[0]
  if (!rawTrack) return null
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AudioCtx) return null

  try {
    const ctx = new AudioCtx({ sampleRate: 48000, latencyHint: 'interactive' })
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => undefined)
    }

    const source = ctx.createMediaStreamSource(new MediaStream([rawTrack]))

    const hpf = ctx.createBiquadFilter()
    hpf.type = 'highpass'
    hpf.frequency.value = 85
    hpf.Q.value = 0.707

    const mudCut = ctx.createBiquadFilter()
    mudCut.type = 'peaking'
    mudCut.frequency.value = 320
    mudCut.Q.value = 1.4
    mudCut.gain.value = -2.5

    const presence = ctx.createBiquadFilter()
    presence.type = 'peaking'
    presence.frequency.value = 2800
    presence.Q.value = 1.0
    presence.gain.value = 3.0

    const lpf = ctx.createBiquadFilter()
    lpf.type = 'lowpass'
    lpf.frequency.value = 14000
    lpf.Q.value = 0.707

    const analyser = ctx.createAnalyser()
    analyser.fftSize = 512
    analyser.smoothingTimeConstant = 0.45
    const timeData = new Uint8Array(analyser.fftSize)

    const gateGain = ctx.createGain()
    gateGain.gain.value = 1.0

    const compressor = ctx.createDynamicsCompressor()
    compressor.threshold.value = -24
    compressor.knee.value = 18
    compressor.ratio.value = 4
    compressor.attack.value = 0.005
    compressor.release.value = 0.14

    const limiter = ctx.createDynamicsCompressor()
    limiter.threshold.value = -2
    limiter.knee.value = 4
    limiter.ratio.value = 12
    limiter.attack.value = 0.001
    limiter.release.value = 0.05

    const makeup = ctx.createGain()
    makeup.gain.value = 1.18

    const dest = ctx.createMediaStreamDestination()

    // Chain: source -> hpf -> mudCut -> presence -> lpf -> analyser -> gateGain -> compressor -> makeup -> limiter -> dest
    source.connect(hpf)
    hpf.connect(mudCut)
    mudCut.connect(presence)
    presence.connect(lpf)
    lpf.connect(analyser)
    analyser.connect(gateGain)
    gateGain.connect(compressor)
    compressor.connect(makeup)
    makeup.connect(limiter)
    limiter.connect(dest)

    let activePrefs = { ...initialPrefs }
    let currentLevel = 0
    let gateOpen = true
    let holdUntil = 0

    const applyParams = (p: CallQualityPrefs) => {
      activePrefs = { ...p }
      const now = ctx.currentTime
      const bypassAll = p.audioMode === 'natural'
      const isStudio = p.audioMode === 'studio'

      // High-pass hum/rumble cut
      hpf.frequency.setTargetAtTime(bypassAll || !p.highPassFilter ? 10 : isStudio ? 60 : 85, now, 0.04)

      // Clarity EQ (mud cut + vocal presence)
      if (bypassAll || !p.voiceClarityEq) {
        mudCut.gain.setTargetAtTime(0, now, 0.04)
        presence.gain.setTargetAtTime(0, now, 0.04)
      } else if (isStudio) {
        mudCut.gain.setTargetAtTime(-1.5, now, 0.04)
        presence.gain.setTargetAtTime(2.0, now, 0.04)
      } else {
        mudCut.gain.setTargetAtTime(-2.6, now, 0.04)
        presence.gain.setTargetAtTime(3.2, now, 0.04)
      }

      // Low-pass hiss guard
      lpf.frequency.setTargetAtTime(bypassAll || isStudio ? 20000 : 14000, now, 0.04)

      // Dynamics compressor
      if (bypassAll || !p.compressor) {
        compressor.threshold.setTargetAtTime(0, now, 0.04)
        compressor.ratio.setTargetAtTime(1, now, 0.04)
        makeup.gain.setTargetAtTime(1.0, now, 0.04)
      } else if (isStudio) {
        compressor.threshold.setTargetAtTime(-20, now, 0.04)
        compressor.ratio.setTargetAtTime(2.6, now, 0.04)
        makeup.gain.setTargetAtTime(1.12, now, 0.04)
      } else {
        compressor.threshold.setTargetAtTime(-24, now, 0.04)
        compressor.ratio.setTargetAtTime(4.0, now, 0.04)
        makeup.gain.setTargetAtTime(1.22, now, 0.04)
      }

      if (bypassAll || !p.noiseGate) {
        gateGain.gain.setTargetAtTime(1.0, now, 0.04)
      }
    }

    applyParams(initialPrefs)

    // Adaptive soft noise gate (runs every 25ms, zero deprecation warnings)
    let noiseFloor = 0.008
    const gateTimer = window.setInterval(() => {
      if (ctx.state === 'closed') return
      analyser.getByteTimeDomainData(timeData)
      let sum = 0
      for (let i = 0; i < timeData.length; i++) {
        const v = (timeData[i] - 128) / 128
        sum += v * v
      }
      const rms = Math.sqrt(sum / timeData.length)
      currentLevel = Math.min(1, rms * 5.2)

      // Slowly track quiet background noise floor (never rises rapidly during speech)
      if (rms < noiseFloor * 1.6) {
        noiseFloor = noiseFloor * 0.96 + rms * 0.04
      } else {
        noiseFloor = Math.min(0.035, noiseFloor * 0.999 + rms * 0.001)
      }

      const bypassGate = activePrefs.audioMode === 'natural' || !activePrefs.noiseGate
      if (bypassGate) {
        if (gateGain.gain.value < 0.99) gateGain.gain.setTargetAtTime(1.0, ctx.currentTime, 0.03)
        return
      }

      const nowMs = performance.now()
      const openThresh = Math.max(0.014, noiseFloor * 2.15)
      const closeThresh = openThresh * 0.72

      if (rms >= openThresh) {
        gateOpen = true
        holdUntil = nowMs + 240 // 240ms hold avoids chopping word tails
      } else if (gateOpen && rms < closeThresh && nowMs > holdUntil) {
        gateOpen = false
      }

      // Soft expander floor (-32 dB) feels completely natural instead of dead silence
      const floorGain = activePrefs.audioMode === 'studio' ? 0.14 : 0.04
      gateGain.gain.setTargetAtTime(gateOpen ? 1.0 : floorGain, ctx.currentTime, gateOpen ? 0.008 : 0.11)
    }, 25)

    const processedTrack = dest.stream.getAudioTracks()[0]
    if (!processedTrack) {
      window.clearInterval(gateTimer)
      ctx.close().catch(() => undefined)
      return null
    }
    processedTrack.enabled = rawTrack.enabled
    if ('contentHint' in processedTrack) {
      try { processedTrack.contentHint = initialPrefs.audioMode === 'studio' ? 'music' : 'speech' } catch { /* ignore */ }
    }

    return {
      track: processedTrack,
      update: applyParams,
      getLevel: () => currentLevel,
      dispose: () => {
        window.clearInterval(gateTimer)
        try { source.disconnect() } catch { /* ignore */ }
        try { processedTrack.stop() } catch { /* ignore */ }
        ctx.close().catch(() => undefined)
      },
    }
  } catch {
    return null
  }
}

/**
 * Tunes outgoing video RTCRtpSender for maximum sharpness & frame rate.
 */
export async function optimizeVideoSender(
  sender: RTCRtpSender | undefined,
  peer: RTCPeerConnection | null,
  preset: VideoQualityPreset,
  isScreenShare = false,
) {
  if (!sender) return

  // Prefer modern high-efficiency codecs on video transceiver (AV1 -> VP9 -> H264)
  if (peer && typeof RTCRtpSender.getCapabilities === 'function') {
    try {
      const transceiver = peer.getTransceivers().find(t => t.sender === sender)
      if (transceiver && typeof transceiver.setCodecPreferences === 'function') {
        const caps = RTCRtpSender.getCapabilities('video')
        if (caps?.codecs?.length) {
          const score = (mime: string, sdpFmtp?: string) => {
            const m = mime.toLowerCase()
            if (m === 'video/av1') return 100
            if (m === 'video/vp9') return sdpFmtp?.includes('profile-id=0') ? 92 : 88
            if (m === 'video/h264') {
              if (sdpFmtp?.includes('profile-level-id=64')) return 84 // High profile
              if (sdpFmtp?.includes('profile-level-id=4d')) return 80 // Main profile
              return 74
            }
            if (m === 'video/vp8') return 60
            return 10 // keep rtx/red/ulpfec ordered right behind
          }
          const mediaCodecs = caps.codecs.filter(c => !/^video\/(rtx|red|ulpfec|flexfec)/i.test(c.mimeType))
          const helperCodecs = caps.codecs.filter(c => /^video\/(rtx|red|ulpfec|flexfec)/i.test(c.mimeType))
          mediaCodecs.sort((a, b) => score(b.mimeType, b.sdpFmtpLine) - score(a.mimeType, a.sdpFmtpLine))
          transceiver.setCodecPreferences([...mediaCodecs, ...helperCodecs])
        }
      }
    } catch { /* browser rejected codec preference override */ }
  }

  const profile = isScreenShare
    ? { maxBitrate: 6_000_000, fps: 30 }
    : { maxBitrate: VIDEO_PROFILES[preset].maxBitrate, fps: VIDEO_PROFILES[preset].fps }

  try {
    const params = sender.getParameters()
    if (!params.encodings || params.encodings.length === 0) {
      params.encodings = [{}]
    }
    params.encodings[0].maxBitrate = profile.maxBitrate
    params.encodings[0].maxFramerate = profile.fps
    params.encodings[0].scaleResolutionDownBy = 1
    params.encodings[0].networkPriority = 'high'
    ;(params.encodings[0] as RTCRtpEncodingParameters & { priority?: string }).priority = 'high'
    params.degradationPreference = isScreenShare ? 'maintain-resolution' : preset === 'max' || preset === '1080p' ? 'maintain-resolution' : 'balanced'
    await sender.setParameters(params)
  } catch { /* partial WebRTC parameter support */ }
}

/**
 * Tunes outgoing audio RTCRtpSender for crisp HD Opus voice/music.
 */
export async function optimizeAudioSender(
  sender: RTCRtpSender | undefined,
  audioMode: AudioModePreset,
) {
  if (!sender) return
  try {
    const params = sender.getParameters()
    if (!params.encodings || params.encodings.length === 0) {
      params.encodings = [{}]
    }
    params.encodings[0].maxBitrate = audioMode === 'studio' ? 128_000 : audioMode === 'voice_pro' ? 96_000 : 64_000
    params.encodings[0].networkPriority = 'high'
    ;(params.encodings[0] as RTCRtpEncodingParameters & { priority?: string }).priority = 'high'
    await sender.setParameters(params)
  } catch { /* ignore */ }
}

/**
 * Enhances SDP for HD Opus audio (FEC, high bitrate, stereo in studio mode)
 * and healthy initial/max video bitrates so calls start sharp immediately
 * instead of ramping slowly from blurry low resolution.
 */
export function enhanceSdpQuality(sdp: string | undefined, prefs: CallQualityPrefs): string {
  if (!sdp) return ''
  const lines = sdp.split(/\r?\n/)
  const profile = VIDEO_PROFILES[prefs.videoPreset]
  const isStudio = prefs.audioMode === 'studio'
  const opusBitrate = isStudio ? 128000 : prefs.audioMode === 'voice_pro' ? 96000 : 64000

  let section: 'audio' | 'video' | 'other' = 'other'
  let opusPt = ''
  const videoPts = new Set<string>()
  const out: string[] = []

  for (const line of lines) {
    if (line.startsWith('m=audio')) section = 'audio'
    else if (line.startsWith('m=video')) section = 'video'
    else if (line.startsWith('m=')) section = 'other'

    if (section === 'audio') {
      const m = /^a=rtpmap:(\d+)\s+opus\/48000/i.exec(line)
      if (m) opusPt = m[1]
    } else if (section === 'video') {
      const m = /^a=rtpmap:(\d+)\s+(VP9|AV1|H264|VP8)\//i.exec(line)
      if (m) videoPts.add(m[1])
    }
  }

  section = 'other'
  let sawOpusFmtp = false
  const sawVideoFmtp = new Set<string>()

  const upsertFmtp = (existing: string, additions: Record<string, string>) => {
    const map = new Map<string, string>()
    existing
      .split(';')
      .map(s => s.trim())
      .filter(Boolean)
      .forEach(pair => {
        const idx = pair.indexOf('=')
        if (idx > 0) map.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim())
      })
    for (const [k, v] of Object.entries(additions)) {
      map.set(k, v)
    }
    return [...map.entries()].map(([k, v]) => `${k}=${v}`).join(';')
  }

  const opusAdds: Record<string, string> = {
    minptime: '10',
    useinbandfec: '1',
    usedtx: '0',
    maxaveragebitrate: String(opusBitrate),
    'sprop-maxcapturerate': '48000',
    ...(isStudio ? { stereo: '1', 'sprop-stereo': '1' } : { stereo: '0' }),
  }
  const videoAdds: Record<string, string> = {
    'x-google-min-bitrate': String(Math.round(profile.minBitrate / 1000)),
    'x-google-start-bitrate': String(Math.round(profile.startBitrate / 1000)),
    'x-google-max-bitrate': String(Math.round(profile.maxBitrate / 1000)),
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (line.startsWith('m=audio')) section = 'audio'
    else if (line.startsWith('m=video')) section = 'video'
    else if (line.startsWith('m=')) section = 'other'

    if (section === 'audio' && opusPt && line.startsWith(`a=fmtp:${opusPt} `)) {
      sawOpusFmtp = true
      const raw = line.slice(`a=fmtp:${opusPt} `.length)
      out.push(`a=fmtp:${opusPt} ${upsertFmtp(raw, opusAdds)}`)
      continue
    }
    if (section === 'video') {
      const m = /^a=fmtp:(\d+)\s+(.*)$/.exec(line)
      if (m && videoPts.has(m[1])) {
        sawVideoFmtp.add(m[1])
        out.push(`a=fmtp:${m[1]} ${upsertFmtp(m[2], videoAdds)}`)
        continue
      }
    }

    out.push(line)

    if (section === 'audio' && opusPt && !sawOpusFmtp && line.startsWith(`a=rtpmap:${opusPt} `)) {
      // Append fmtp if none existed in the SDP yet
      const nextHasFmtp = lines.slice(i + 1).some(l => l.startsWith(`a=fmtp:${opusPt} `))
      if (!nextHasFmtp) {
        sawOpusFmtp = true
        out.push(`a=fmtp:${opusPt} ${upsertFmtp('', opusAdds)}`)
      }
    }
    if (section === 'video') {
      const m = /^a=rtpmap:(\d+)\s+(VP9|AV1|H264|VP8)\//i.exec(line)
      if (m && !sawVideoFmtp.has(m[1])) {
        const pt = m[1]
        const nextHasFmtp = lines.slice(i + 1).some(l => l.startsWith(`a=fmtp:${pt} `))
        if (!nextHasFmtp) {
          sawVideoFmtp.add(pt)
          out.push(`a=fmtp:${pt} ${upsertFmtp('', videoAdds)}`)
        }
      }
    }
  }

  return out.join('\r\n')
}

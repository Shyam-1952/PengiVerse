import { useEffect, useRef, useState } from 'react'
import { ArrowUp, CheckCheck, Download, History, LockKeyhole, LogOut, Maximize2, Mic, MicOff, Moon, Phone, PhoneOff, ScreenShare, Settings2, Sun, SwitchCamera, Upload, Video, VideoOff, Volume2, Wifi, X } from 'lucide-react'

type Role = 'Administrator' | 'Standard User'
type User = { username: 'Admin' | 'Penguin'; role: Role }
type Message = { id: string; sender: 'Admin' | 'Penguin'; senderId?: 'Admin' | 'Penguin'; text: string; time: string; sentAt?: number; encrypted: boolean; cipher?: string; iv?: string; localCipher?: string; localIv?: string; status?: 'sending' | 'delivered' | 'failed' }

const ACCOUNTS: Record<'Admin' | 'Penguin', { role: Role }> = {
  Admin: { role: 'Administrator' },
  Penguin: { role: 'Standard User' },
}

const DB_NAME = 'liquidcomm-local'
const SESSION_STORAGE_KEY = 'pengiverse-session'

type SavedSession = { username: 'Admin' | 'Penguin'; role: Role; token: string }

function loadSavedSession(): SavedSession | null {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<SavedSession>
    if ((parsed.username === 'Admin' || parsed.username === 'Penguin') && typeof parsed.token === 'string' && parsed.token) {
      return { username: parsed.username, role: ACCOUNTS[parsed.username].role, token: parsed.token }
    }
    return null
  } catch {
    return null
  }
}

function saveSession(session: SavedSession) {
  try {
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session))
  } catch { /* storage unavailable */ }
}

function clearSession() {
  try {
    localStorage.removeItem(SESSION_STORAGE_KEY)
  } catch { /* storage unavailable */ }
}

function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains('messages')) {
        request.result.createObjectStore('messages', { keyPath: 'id' })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function saveMessage(message: Message) {
  const db = await openDatabase()
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('messages', 'readwrite')
    tx.objectStore('messages').put(message)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

async function loadMessages() {
  const db = await openDatabase()
  return new Promise<Message[]>((resolve, reject) => {
    const tx = db.transaction('messages', 'readonly')
    const request = tx.objectStore('messages').getAll()
    request.onsuccess = () => {
      const list = (request.result as Message[]).map((item, index) => ({ ...item, sentAt: item.sentAt ?? index }))
      list.sort((a, b) => (a.sentAt ?? 0) - (b.sentAt ?? 0))
      resolve(list)
    }
    request.onerror = () => reject(request.error)
  })
}

async function deriveKey(passphrase: string) {
  if (!isSecureCommunicationContext()) throw new Error(secureContextError())
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: new TextEncoder().encode('liquidcomm-local-v1'), iterations: 150000, hash: 'SHA-256' }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

async function encryptText(text: string, key: CryptoKey) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text))
  return { cipher: Array.from(new Uint8Array(encrypted)).map(v => v.toString(16).padStart(2, '0')).join(''), iv: Array.from(iv).map(v => v.toString(16).padStart(2, '0')).join('') }
}

async function decryptText(cipher: string, iv: string, key: CryptoKey) {
  const bytes = (hex: string) => new Uint8Array(hex.match(/.{1,2}/g)?.map(v => parseInt(v, 16)) ?? [])
  const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(iv) }, key, bytes(cipher))
  return new TextDecoder().decode(decrypted)
}

async function createSessionKeyPair() {
  if (!isSecureCommunicationContext()) throw new Error(secureContextError())
  return crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveKey'])
}

async function exportPublicKey(keyPair: CryptoKeyPair) {
  return crypto.subtle.exportKey('jwk', keyPair.publicKey)
}

async function deriveSessionKey(privateKey: CryptoKey, publicJwk: JsonWebKey) {
  const publicKey = await crypto.subtle.importKey('jwk', publicJwk, { name: 'ECDH', namedCurve: 'P-256' }, true, [])
  return crypto.subtle.deriveKey({ name: 'ECDH', public: publicKey }, privateKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

function isSecureCommunicationContext() {
  return window.isSecureContext
}

function secureContextError() {
  return 'Secure context required. Open the app over HTTPS or from localhost.'
}

function getIceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ]
  const turnUrl = (import.meta as any).env?.VITE_TURN_URL
  const turnUsername = (import.meta as any).env?.VITE_TURN_USERNAME
  const turnCredential = (import.meta as any).env?.VITE_TURN_CREDENTIAL
  if (turnUrl) {
    servers.push({
      urls: turnUrl,
      ...(turnUsername ? { username: turnUsername } : {}),
      ...(turnCredential ? { credential: turnCredential } : {}),
    })
  }
  return servers
}

function partnerOfUser(username: 'Admin' | 'Penguin'): 'Admin' | 'Penguin' {
  return username === 'Admin' ? 'Penguin' : 'Admin'
}

function keyFingerprint(jwk: JsonWebKey | undefined): string {
  if (!jwk?.x || !jwk?.y) return ''
  return `${jwk.x}.${jwk.y}`
}

function normalizeUsername(raw: string): 'Admin' | 'Penguin' | null {
  const lower = raw.trim().toLowerCase()
  if (lower === 'admin') return 'Admin'
  if (lower === 'penguin') return 'Penguin'
  return null
}

function App() {
  const initialSession = useRef<SavedSession | null>(loadSavedSession())
  const [user, setUser] = useState<User | null>(
    initialSession.current ? { username: initialSession.current.username, role: initialSession.current.role } : null,
  )
  const [pendingLogin, setPendingLogin] = useState<User | null>(null)
  const [signingIn, setSigningIn] = useState(false)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [authError, setAuthError] = useState('')
  const [theme, setTheme] = useState<'dark' | 'light'>('dark')
  const [messages, setMessages] = useState<Message[]>([])
  const [draft, setDraft] = useState('')
  const [showEmoji, setShowEmoji] = useState(false)
  const [callActive, setCallActive] = useState(false)
  const [incomingCall, setIncomingCall] = useState(false)
  const [callMode, setCallMode] = useState<'video' | 'audio'>('video')
  const [micEnabled, setMicEnabled] = useState(true)
  const [cameraEnabled, setCameraEnabled] = useState(true)
  const [recording, setRecording] = useState(false)
  const [recordings, setRecordings] = useState<{ name: string; url: string }[]>([])
  const [connectionStatus, setConnectionStatus] = useState('Local session')
  const [deliveryError, setDeliveryError] = useState('')
  const [recordingDuration, setRecordingDuration] = useState(0)
  const [callStatus, setCallStatus] = useState('Call ended')
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null)
  const [localStream, setLocalStream] = useState<MediaStream | null>(null)
  const [remoteVideoReady, setRemoteVideoReady] = useState(false)
  const [screenSharing, setScreenSharing] = useState(false)
  const [callSeconds, setCallSeconds] = useState(0)
  const [connectionQuality, setConnectionQuality] = useState<'Good' | 'Fair' | 'Poor' | 'Waiting'>('Waiting')
  const [showDeviceSettings, setShowDeviceSettings] = useState(false)
  const [cameraDevices, setCameraDevices] = useState<MediaDeviceInfo[]>([])
  const [microphoneDevices, setMicrophoneDevices] = useState<MediaDeviceInfo[]>([])
  const [speakerDevices, setSpeakerDevices] = useState<MediaDeviceInfo[]>([])
  const [selectedCamera, setSelectedCamera] = useState('')
  const [selectedMicrophone, setSelectedMicrophone] = useState('')
  const [selectedSpeaker, setSelectedSpeaker] = useState('')
  const localVideo = useRef<HTMLVideoElement>(null)
  const remoteVideo = useRef<HTMLVideoElement>(null)
  const peerRef = useRef<RTCPeerConnection | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const remoteStreamRef = useRef<MediaStream | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const recordingCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const recordingAnimationRef = useRef<number | null>(null)
  const recordingAudioContextRef = useRef<AudioContext | null>(null)
  const recordingSourcesRef = useRef<AudioNode[]>([])
  const keyRef = useRef<CryptoKey | null>(null)
  const localKeyRef = useRef<CryptoKey | null>(null)
  const partnerKeyFingerprintRef = useRef('')
  const partnerOnlineRef = useRef(false)
  const pendingMessagesRef = useRef<any[]>([])
  const retriedDecryptIdsRef = useRef<Set<string>>(new Set())
  const pendingOfferRef = useRef<{ offer: RTCSessionDescriptionInit; mode: 'video' | 'audio' } | null>(null)
  const endCallRef = useRef<(notifyPeer?: boolean, nextStatus?: string) => void>(() => undefined)
  const encryptedStore = useRef<Map<string, { cipher: string; iv: string }>>(new Map())
  const endRef = useRef<HTMLDivElement>(null)
  const signalingRef = useRef<WebSocket | null>(null)
  const sessionKeyPairRef = useRef<CryptoKeyPair | null>(null)
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([])
  const messagesRef = useRef<HTMLDivElement>(null)
  const [shouldFollowMessages, setShouldFollowMessages] = useState(true)
  const passwordRef = useRef('')
  const sessionTokenRef = useRef(initialSession.current?.token ?? '')
  const userRef = useRef<User | null>(null)

  useEffect(() => {
    userRef.current = user
  }, [user])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  useEffect(() => {
    const usernameValue = user?.username
    if (!usernameValue) return
    let cancelled = false
    deriveKey(`${usernameValue}-liquidcomm-device-key`)
      .then(async localKey => {
        if (cancelled) return
        localKeyRef.current = localKey
        const stored = await loadMessages()
        if (cancelled) return
        const readable = await Promise.all(stored.map(async item => {
          if (item.localCipher && item.localIv) {
            try { return { ...item, text: await decryptText(item.localCipher, item.localIv, localKey) } } catch { return item }
          }
          if (item.cipher && item.iv && item.text === 'Encrypted message') {
            try { return { ...item, text: await decryptText(item.cipher, item.iv, localKey) } } catch { return item }
          }
          return item
        }))
        if (!cancelled) setMessages(readable)
      })
      .catch(console.error)
    return () => { cancelled = true }
  }, [user?.username])

  const activeUsername = user?.username ?? pendingLogin?.username ?? null

  useEffect(() => {
    if (!activeUsername) return
    const usernameValue = activeUsername
    const partnerName = partnerOfUser(usernameValue)
    let socket: WebSocket | null = null
    let reconnectTimer: number | undefined
    let disposed = false

    const ensureSessionKeyPair = async () => {
      if (!sessionKeyPairRef.current) {
        sessionKeyPairRef.current = await createSessionKeyPair()
      }
      return sessionKeyPairRef.current
    }

    const sendKeyExchange = async (ws: WebSocket | null, requestReply: boolean) => {
      if (!ws || ws.readyState !== WebSocket.OPEN) return
      try {
        const pair = await ensureSessionKeyPair()
        const publicJwk = await exportPublicKey(pair)
        ws.send(JSON.stringify({ type: 'key_exchange', to: partnerName, publicKey: publicJwk, requestReply }))
      } catch (error) {
        setDeliveryError(error instanceof Error ? error.message : secureContextError())
      }
    }

    const saveLocalEncrypted = async (message: Message, plaintext: string) => {
      if (localKeyRef.current) {
        try {
          const localPayload = await encryptText(plaintext, localKeyRef.current)
          await saveMessage({ ...message, text: 'Encrypted message', localCipher: localPayload.cipher, localIv: localPayload.iv })
          return
        } catch { /* fall through */ }
      }
      await saveMessage({ ...message, text: 'Encrypted message' })
    }

    const processIncomingMessage = async (message: any, allowRetryKeyExchange: boolean): Promise<'ok' | 'buffered' | 'failed'> => {
      if (!keyRef.current) {
        if (!pendingMessagesRef.current.some(item => item.id === message.id)) {
          pendingMessagesRef.current = [...pendingMessagesRef.current.slice(-49), message]
        }
        await sendKeyExchange(socket, true)
        return 'buffered'
      }
      const existing = await loadMessages()
      if (existing.some(item => item.id === message.id)) return 'ok'
      try {
        const text = await decryptText(message.payload.cipher, message.payload.iv, keyRef.current)
        const received: Message = {
          id: message.id,
          sender: message.from,
          senderId: message.from,
          text,
          time: message.time,
          sentAt: message.sentAt ?? Date.now(),
          encrypted: true,
          cipher: message.payload.cipher,
          iv: message.payload.iv,
          status: 'delivered',
        }
        setMessages(current => current.some(item => item.id === received.id) ? current : [...current, received])
        await saveLocalEncrypted(received, text)
        retriedDecryptIdsRef.current.delete(message.id)
        return 'ok'
      } catch {
        if (allowRetryKeyExchange && !retriedDecryptIdsRef.current.has(message.id)) {
          retriedDecryptIdsRef.current.add(message.id)
          if (!pendingMessagesRef.current.some(item => item.id === message.id)) {
            pendingMessagesRef.current = [...pendingMessagesRef.current.slice(-49), message]
          }
          await sendKeyExchange(socket, true)
          return 'buffered'
        }
        setDeliveryError('Could not decrypt a received message. Ask your partner to refresh and reconnect.')
        return 'failed'
      }
    }

    const flushPendingIce = async (peer: RTCPeerConnection) => {
      if (!peer.remoteDescription || pendingIceRef.current.length === 0) return
      const candidates = [...pendingIceRef.current]
      pendingIceRef.current = []
      for (const candidate of candidates) {
        try {
          await peer.addIceCandidate(new RTCIceCandidate(candidate))
        } catch { /* ignore stale candidate */ }
      }
    }

    const connect = async () => {
      if (disposed) return
      const url = (import.meta as any).env?.VITE_SIGNALING_URL || `ws://${window.location.hostname}:8080`
      const currentSocket = new WebSocket(url)
      socket = currentSocket
      signalingRef.current = currentSocket

      currentSocket.onopen = async () => {
        if (disposed || signalingRef.current !== currentSocket) return
        setConnectionStatus('Registering…')
        if (passwordRef.current) {
          currentSocket.send(JSON.stringify({ type: 'register', user: usernameValue, password: passwordRef.current }))
        } else if (sessionTokenRef.current) {
          currentSocket.send(JSON.stringify({ type: 'register', user: usernameValue, token: sessionTokenRef.current }))
        } else {
          disposed = true
          clearSession()
          setSigningIn(false)
          setPendingLogin(null)
          setUser(null)
        }
      }

      currentSocket.onmessage = async event => {
        if (disposed || signalingRef.current !== currentSocket) return
        let message
        try { message = JSON.parse(event.data) } catch { return }

        if (message.type === 'registered') {
          setConnectionStatus('Connected')
          setDeliveryError('')
          setAuthError('')
          setSigningIn(false)
          const resolvedRole: Role = message.role === 'Administrator' || message.role === 'Standard User'
            ? message.role
            : ACCOUNTS[usernameValue].role
          setUser(current => (
            current && current.username === usernameValue && current.role === resolvedRole
              ? current
              : { username: usernameValue, role: resolvedRole }
          ))
          setPendingLogin(null)
          if (typeof message.token === 'string' && message.token) {
            sessionTokenRef.current = message.token
            saveSession({ username: usernameValue, role: resolvedRole, token: message.token })
            passwordRef.current = ''
          }
          setPassword('')
          await sendKeyExchange(socket, true)
        }
        if (message.type === 'auth_error') {
          disposed = true
          clearSession()
          sessionTokenRef.current = ''
          passwordRef.current = ''
          keyRef.current = null
          partnerKeyFingerprintRef.current = ''
          pendingMessagesRef.current = []
          setConnectionStatus('Authentication rejected')
          setAuthError(message.error || 'Invalid username or password.')
          setSigningIn(false)
          setPendingLogin(null)
          setPassword('')
          setUser(null)
        }
        if (message.type === 'presence') {
          const isOnline = Boolean(message.online)
          partnerOnlineRef.current = isOnline
          setConnectionStatus(isOnline ? 'Partner online' : 'Partner offline')
          if (isOnline) {
            await sendKeyExchange(socket, true)
          } else {
            keyRef.current = null
            partnerKeyFingerprintRef.current = ''
          }
        }
        if (message.type === 'delivery') {
          setMessages(current => current.map(item => item.id === message.id ? { ...item, status: 'delivered' } : item))
        }
        if (message.type === 'delivery_error') {
          setDeliveryError(message.error)
          setMessages(current => current.map(item => item.id === message.id ? { ...item, status: 'failed' } : item))
        }
        if (message.type === 'error') setDeliveryError(message.error)

        if (message.type === 'key_exchange' && message.publicKey) {
          const fingerprint = keyFingerprint(message.publicKey)
          if (!fingerprint) return
          try {
            const pair = await ensureSessionKeyPair()
            if (fingerprint !== partnerKeyFingerprintRef.current || !keyRef.current) {
              keyRef.current = await deriveSessionKey(pair.privateKey, message.publicKey)
              partnerKeyFingerprintRef.current = fingerprint
              setDeliveryError(current => (
                current.includes('key') || current.includes('decrypt') ? '' : current
              ))
              if (pendingMessagesRef.current.length > 0) {
                const queued = [...pendingMessagesRef.current]
                pendingMessagesRef.current = []
                for (const queuedMessage of queued) {
                  await processIncomingMessage(queuedMessage, false)
                }
              }
            }
            if (message.requestReply !== false) {
              await sendKeyExchange(socket, false)
            }
          } catch {
            setDeliveryError('Failed to establish session encryption key.')
          }
        }

        if (message.type === 'message') {
          await processIncomingMessage(message, true)
        }

        if (message.type === 'offer') {
          if (peerRef.current) {
            signalingRef.current?.send(JSON.stringify({ type: 'call_busy', to: message.from }))
            return
          }
          pendingIceRef.current = []
          pendingOfferRef.current = {
            offer: message.offer,
            mode: message.mode === 'audio' ? 'audio' : 'video',
          }
          setCallStatus('Ringing…')
          setCallMode(message.mode === 'audio' ? 'audio' : 'video')
          setIncomingCall(true)
        }
        if (message.type === 'answer' && peerRef.current) {
          try {
            if (peerRef.current.signalingState === 'have-local-offer') {
              await peerRef.current.setRemoteDescription(new RTCSessionDescription(message.answer))
              await flushPendingIce(peerRef.current)
            }
          } catch {
            setCallStatus('Failed to apply call answer')
          }
        }
        if (message.type === 'ice' && message.candidate) {
          const peer = peerRef.current
          if (peer && peer.remoteDescription) {
            try {
              await peer.addIceCandidate(new RTCIceCandidate(message.candidate))
            } catch { /* ignore stale candidate */ }
          } else {
            pendingIceRef.current.push(message.candidate)
          }
        }
        if (message.type === 'call_accept') {
          setCallStatus('Connecting…')
        }
        if (message.type === 'call_busy') {
          endCallRef.current(false, 'Partner is busy')
        }
        if (message.type === 'call_reject') {
          endCallRef.current(false, 'Call declined')
        }
        if (message.type === 'call_end') {
          endCallRef.current(false, 'Call ended')
        }
      }

      currentSocket.onclose = () => {
        if (disposed || signalingRef.current !== currentSocket) return
        setConnectionStatus('Reconnecting…')
        reconnectTimer = window.setTimeout(connect, 1500)
      }
      currentSocket.onerror = () => {
        if (disposed || signalingRef.current !== currentSocket) return
        currentSocket.close()
      }
    }

    connect()
    return () => {
      disposed = true
      if (reconnectTimer) window.clearTimeout(reconnectTimer)
      const activeSocket = socket
      if (signalingRef.current === activeSocket) signalingRef.current = null
      activeSocket?.close()
    }
  }, [activeUsername])

  const handleLogin = (event: React.FormEvent) => {
    event.preventDefault()
    if (signingIn) return
    if (!isSecureCommunicationContext()) {
      setAuthError(secureContextError())
      return
    }
    const normalized = normalizeUsername(username)
    if (!normalized || !password) {
      setAuthError('Invalid username or password.')
      return
    }
    const account = ACCOUNTS[normalized]
    clearSession()
    passwordRef.current = password
    sessionTokenRef.current = ''
    setAuthError('')
    setSigningIn(true)
    setPendingLogin({ username: normalized, role: account.role })
  }

  const handleLogout = () => {
    if (callActive || peerRef.current) {
      endCallRef.current(true, 'Call ended')
    }
    const oldSocket = signalingRef.current
    signalingRef.current = null
    if (oldSocket?.readyState === WebSocket.OPEN) {
      oldSocket.send(JSON.stringify({ type: 'logout' }))
    }
    clearSession()
    sessionTokenRef.current = ''
    passwordRef.current = ''
    keyRef.current = null
    localKeyRef.current = null
    partnerKeyFingerprintRef.current = ''
    partnerOnlineRef.current = false
    pendingMessagesRef.current = []
    retriedDecryptIdsRef.current.clear()
    sessionKeyPairRef.current = null
    pendingOfferRef.current = null
    pendingIceRef.current = []
    oldSocket?.close()
    setMessages([])
    setDraft('')
    setShowEmoji(false)
    setShowDeviceSettings(false)
    setDeliveryError('')
    setAuthError('')
    setSigningIn(false)
    setPendingLogin(null)
    setUsername('')
    setPassword('')
    setConnectionStatus('Local session')
    setUser(null)
  }

  const sendMessage = async () => {
    const text = draft.trim()
    if (!text || !user) return
    setDeliveryError('')
    const key = keyRef.current
    if (!key) {
      setDeliveryError('Waiting for secure session key. Make sure both users are online.')
      return
    }
    if (signalingRef.current?.readyState !== WebSocket.OPEN) {
      setDeliveryError('Signaling server is disconnected.')
      return
    }
    try {
      const payload = await encryptText(text, key)
      const sentAt = Date.now()
      const message: Message = { id: crypto.randomUUID(), sender: user.username, senderId: user.username, text: 'Encrypted message', time: new Date(sentAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), sentAt, encrypted: true, cipher: payload.cipher, iv: payload.iv, status: 'sending' }
      setMessages(current => [...current, { ...message, text }])
      if (localKeyRef.current) {
        try {
          const localPayload = await encryptText(text, localKeyRef.current)
          await saveMessage({ ...message, text: 'Encrypted message', localCipher: localPayload.cipher, localIv: localPayload.iv })
        } catch {
          await saveMessage({ ...message, text: 'Encrypted message' })
        }
      } else {
        await saveMessage({ ...message, text: 'Encrypted message' })
      }
      signalingRef.current.send(JSON.stringify({ type: 'message', id: message.id, to: partnerOfUser(user.username), payload, time: message.time, sentAt }))
      setDraft('')
    } catch {
      setDeliveryError('Message encryption or delivery failed.')
    }
  }

  const exportHistory = () => {
    const blob = new Blob([JSON.stringify(messages, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `PengiVerse_chat_${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    URL.revokeObjectURL(url)
  }

  const importHistory = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    const imported = JSON.parse(await file.text()) as Message[]
    for (const message of imported) await saveMessage(message)
    setMessages(await loadMessages())
  }

  const startCall = async (mode: 'video' | 'audio') => {
    const currentUser = userRef.current ?? user
    if (!currentUser || peerRef.current) return
    if (signalingRef.current?.readyState !== WebSocket.OPEN) {
      setDeliveryError('Signaling server is disconnected.')
      return
    }

    const pendingOfferEntry = pendingOfferRef.current
    const effectiveMode = pendingOfferEntry ? pendingOfferEntry.mode : mode
    const partnerName = partnerOfUser(currentUser.username)

    setCallMode(effectiveMode)
    setCallActive(true)
    setIncomingCall(false)
    setCallStatus(pendingOfferEntry ? 'Connecting…' : 'Calling…')
    setRemoteVideoReady(false)
    setRemoteStream(null)
    remoteStreamRef.current = new MediaStream()
    setCallSeconds(0)

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: effectiveMode === 'video', audio: true })
      streamRef.current = stream
      stream.getAudioTracks().forEach(track => { track.enabled = micEnabled })
      stream.getVideoTracks().forEach(track => { track.enabled = cameraEnabled && effectiveMode === 'video' })
      setLocalStream(stream)

      const peer = new RTCPeerConnection({ iceServers: getIceServers() })
      stream.getTracks().forEach(track => peer.addTrack(track, stream))

      peer.ontrack = event => {
        const combined = remoteStreamRef.current ?? new MediaStream()
        const incomingTracks = event.streams[0]?.getTracks() ?? [event.track]
        for (const track of incomingTracks) {
          if (track && !combined.getTracks().some(existing => existing.id === track.id)) {
            combined.addTrack(track)
          }
        }
        remoteStreamRef.current = combined
        setRemoteStream(new MediaStream(combined.getTracks()))
        if (event.track.kind === 'video') setRemoteVideoReady(false)
      }

      peer.onconnectionstatechange = () => {
        const state = peer.connectionState
        if (state === 'connected') {
          setCallStatus('Connected')
          setConnectionStatus('Partner online')
          setConnectionQuality('Good')
        } else if (state === 'connecting') {
          setCallStatus('Connecting…')
        } else if (state === 'disconnected') {
          setCallStatus('Reconnecting…')
          setConnectionQuality('Fair')
        } else if (state === 'failed') {
          setCallStatus('Connection failed — check network or firewall')
          setConnectionQuality('Poor')
        } else if (state === 'closed') {
          setCallStatus('Call ended')
        }
      }

      peer.oniceconnectionstatechange = () => {
        if (peer.iceConnectionState === 'connected' || peer.iceConnectionState === 'completed') {
          setCallStatus('Connected')
          setConnectionQuality('Good')
        }
        if (peer.iceConnectionState === 'disconnected') setCallStatus('Reconnecting…')
        if (peer.iceConnectionState === 'failed') {
          setCallStatus('Connection failed — retrying…')
          if (typeof peer.restartIce === 'function') peer.restartIce()
        }
      }

      peer.onicecandidate = event => {
        if (event.candidate && signalingRef.current?.readyState === WebSocket.OPEN) {
          signalingRef.current.send(JSON.stringify({
            type: 'ice',
            to: partnerName,
            candidate: event.candidate.toJSON(),
          }))
        }
      }

      peerRef.current = peer

      if (pendingOfferEntry) {
        pendingOfferRef.current = null
        await peer.setRemoteDescription(new RTCSessionDescription(pendingOfferEntry.offer))
        const queuedCandidates = [...pendingIceRef.current]
        pendingIceRef.current = []
        for (const candidate of queuedCandidates) {
          try { await peer.addIceCandidate(new RTCIceCandidate(candidate)) } catch { /* ignore stale candidate */ }
        }
        const answer = await peer.createAnswer()
        await peer.setLocalDescription(answer)
        signalingRef.current?.send(JSON.stringify({
          type: 'answer',
          to: partnerName,
          answer: { type: answer.type, sdp: answer.sdp },
        }))
      } else {
        pendingIceRef.current = []
        const offer = await peer.createOffer()
        await peer.setLocalDescription(offer)
        signalingRef.current?.send(JSON.stringify({
          type: 'offer',
          to: partnerName,
          offer: { type: offer.type, sdp: offer.sdp },
          mode: effectiveMode,
        }))
      }

      if ('getStats' in peer) {
        const qualityTimer = window.setInterval(async () => {
          if (peer.connectionState !== 'connected') return
          try {
            const stats = await peer.getStats()
            let packetLoss = 0
            let packets = 0
            stats.forEach(report => {
              if (report.type === 'remote-inbound-rtp' && typeof report.packetsLost === 'number') {
                packetLoss += report.packetsLost
                packets += report.packetsReceived ?? 0
              }
              if (report.type === 'candidate-pair' && report.state === 'succeeded') {
                if (typeof report.currentRoundTripTime === 'number') {
                  const rtt = report.currentRoundTripTime
                  setConnectionQuality(rtt > 0.35 ? 'Poor' : rtt > 0.15 ? 'Fair' : 'Good')
                }
              }
            })
            if (packets > 0 && packetLoss / (packets + packetLoss) > 0.08) setConnectionQuality('Poor')
          } catch { /* stats unavailable */ }
        }, 3000)
        ;(window as any).__liquidCommQualityTimer = qualityTimer
      }
    } catch (error) {
      peerRef.current?.close()
      peerRef.current = null
      streamRef.current?.getTracks().forEach(track => track.stop())
      streamRef.current = null
      setLocalStream(null)
      pendingOfferRef.current = null
      pendingIceRef.current = []
      setCallStatus(error instanceof DOMException && error.name === 'NotAllowedError' ? 'Camera/microphone permission denied' : 'Camera or microphone unavailable')
      setDeliveryError(error instanceof DOMException && error.name === 'NotAllowedError' ? 'Camera/microphone permission was denied.' : 'Could not start call media.')
      setCallActive(false)
    }
  }

  const endCall = (notifyPeer = true, nextStatus = 'Call ended') => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop()
      recorderRef.current = null
      setRecording(false)
      setRecordingDuration(0)
    }
    const activeUser = userRef.current
    if (notifyPeer && signalingRef.current?.readyState === WebSocket.OPEN && activeUser) {
      signalingRef.current.send(JSON.stringify({ type: 'call_end', to: partnerOfUser(activeUser.username) }))
    }
    streamRef.current?.getTracks().forEach(track => track.stop())
    peerRef.current?.getSenders().forEach(sender => sender.track?.stop())
    peerRef.current?.close()
    peerRef.current = null
    streamRef.current = null
    remoteStreamRef.current = null
    pendingOfferRef.current = null
    pendingIceRef.current = []
    if (localVideo.current) localVideo.current.srcObject = null
    if (remoteVideo.current) remoteVideo.current.srcObject = null
    setLocalStream(null)
    setRemoteStream(null)
    setRemoteVideoReady(false)
    setScreenSharing(false)
    setCallActive(false)
    setIncomingCall(false)
    setCallStatus(nextStatus)
    setConnectionQuality('Waiting')
    setCallSeconds(0)
    if ((window as any).__liquidCommQualityTimer) {
      window.clearInterval((window as any).__liquidCommQualityTimer)
      delete (window as any).__liquidCommQualityTimer
    }
    if (signalingRef.current?.readyState === WebSocket.OPEN) {
      setConnectionStatus(partnerOnlineRef.current ? 'Partner online' : 'Partner offline')
    }
  }
  endCallRef.current = endCall

  const toggleMic = () => {
    streamRef.current?.getAudioTracks().forEach(track => { track.enabled = !micEnabled })
    setMicEnabled(value => !value)
  }

  const toggleCamera = () => {
    streamRef.current?.getVideoTracks().forEach(track => { track.enabled = !cameraEnabled })
    setCameraEnabled(value => !value)
  }

  const toggleScreenShare = async () => {
    const peer = peerRef.current
    if (!peer) return
    if (screenSharing) {
      streamRef.current?.getVideoTracks().forEach(track => track.stop())
      setScreenSharing(false)
      try {
        const camera = await navigator.mediaDevices.getUserMedia({ video: true, audio: false })
        const cameraTrack = camera.getVideoTracks()[0]
        const sender = peer.getSenders().find(item => item.track?.kind === 'video')
        await sender?.replaceTrack(cameraTrack)
        streamRef.current?.addTrack(cameraTrack)
        setLocalStream(streamRef.current ? new MediaStream(streamRef.current.getTracks()) : camera)
        setCameraEnabled(true)
      } catch { setCallStatus('Could not restore camera') }
      return
    }
    try {
      const display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })
      const displayTrack = display.getVideoTracks()[0]
      const sender = peer.getSenders().find(item => item.track?.kind === 'video')
      await sender?.replaceTrack(displayTrack)
      displayTrack.onended = () => {
        setScreenSharing(false)
        toggleScreenShare().catch(() => undefined)
      }
      setScreenSharing(true)
      setLocalStream(display)
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'NotAllowedError')) setCallStatus('Screen sharing unavailable')
    }
  }

  const toggleFullscreen = async () => {
    const stage = document.querySelector('.call-stage')
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await stage?.requestFullscreen()
    } catch { setDeliveryError('Full-screen mode is not available') }
  }

  const startRecording = async () => {
    if (!callActive || user?.role !== 'Administrator' || !streamRef.current) return
    if (recording) return

    chunksRef.current = []
    setRecordingDuration(0)

    try {
      if (!recordingCanvasRef.current) recordingCanvasRef.current = document.createElement('canvas')
      const canvas = recordingCanvasRef.current
      canvas.width = 1280
      canvas.height = 720
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Canvas recording is unavailable')

      const drawCover = (video: HTMLVideoElement, x: number, y: number, width: number, height: number) => {
        if (video.readyState < 2) return
        const videoRatio = video.videoWidth / video.videoHeight
        const boxRatio = width / height
        let sx = 0
        let sy = 0
        let sw = video.videoWidth
        let sh = video.videoHeight
        if (videoRatio > boxRatio) {
          sw = video.videoHeight * boxRatio
          sx = (video.videoWidth - sw) / 2
        } else {
          sh = video.videoWidth / boxRatio
          sy = (video.videoHeight - sh) / 2
        }
        context.drawImage(video, sx, sy, sw, sh, x, y, width, height)
      }

      const drawFrame = () => {
        context.fillStyle = '#090a0d'
        context.fillRect(0, 0, canvas.width, canvas.height)

        const remoteVideoElement = remoteVideo.current
        if (remoteVideoElement && remoteStream && remoteVideoReady) {
          drawCover(remoteVideoElement, 0, 0, 1280, 720)
        } else {
          context.fillStyle = '#171820'
          context.fillRect(0, 0, 1280, 720)
          context.fillStyle = '#f4f5f7'
          context.font = '600 36px Arial'
          context.textAlign = 'center'
          context.fillText(partner, 640, 360)
        }

        const pipWidth = 320
        const pipHeight = 180
        const pipX = 1280 - pipWidth - 32
        const pipY = 720 - pipHeight - 32
        context.fillStyle = '#171820'
        context.fillRect(pipX - 4, pipY - 4, pipWidth + 8, pipHeight + 8)
        if (cameraEnabled && callMode === 'video' && localVideo.current?.readyState && localVideo.current.readyState >= 2) {
          drawCover(localVideo.current as HTMLVideoElement, pipX, pipY, pipWidth, pipHeight)
        } else {
          context.fillStyle = '#20212a'
          context.fillRect(pipX, pipY, pipWidth, pipHeight)
          context.fillStyle = '#f4f5f7'
          context.font = '600 24px Arial'
          context.textAlign = 'center'
          context.fillText(user.username, pipX + pipWidth / 2, pipY + pipHeight / 2)
        }

        recordingAnimationRef.current = requestAnimationFrame(drawFrame)
      }
      drawFrame()

      const composedStream = canvas.captureStream(30)
      const audioContext = new AudioContext()
      recordingAudioContextRef.current = audioContext
      await audioContext.resume()
      const destination = audioContext.createMediaStreamDestination()
      const sources: AudioNode[] = []

      const addAudioSource = (stream: MediaStream | null) => {
        if (!stream) return
        const audioTracks = stream.getAudioTracks().filter(track => track.readyState === 'live')
        if (!audioTracks.length) return
        const sourceStream = new MediaStream(audioTracks)
        try {
          const source = audioContext.createMediaStreamSource(sourceStream)
          source.connect(destination)
          sources.push(source)
        } catch { /* track unavailable */ }
      }

      addAudioSource(streamRef.current)
      addAudioSource(remoteStreamRef.current)
      recordingSourcesRef.current = sources

      destination.stream.getAudioTracks().forEach(track => composedStream.addTrack(track))

      const mp4Types = [
        'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
        'video/mp4;codecs=avc1,mp4a.40.2',
        'video/mp4',
      ]
      const webmTypes = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
      const mimeType = [...mp4Types, ...webmTypes].find(type => MediaRecorder.isTypeSupported(type))
      if (!mimeType) throw new Error('No supported MediaRecorder format')

      const recorder = new MediaRecorder(composedStream, { mimeType, videoBitsPerSecond: 5_000_000, audioBitsPerSecond: 128_000 })
      recorder.ondataavailable = event => { if (event.data.size > 0) chunksRef.current.push(event.data) }
      recorder.onstop = () => {
        if (recordingAnimationRef.current) cancelAnimationFrame(recordingAnimationRef.current)
        recordingAnimationRef.current = null
        recordingSourcesRef.current.forEach(source => source.disconnect())
        recordingSourcesRef.current = []
        recordingAudioContextRef.current?.close().catch(() => undefined)
        recordingAudioContextRef.current = null
        composedStream.getTracks().forEach(track => track.stop())

        const mimeContainer = mimeType.split(';')[0]
        const blob = new Blob(chunksRef.current, { type: mimeContainer })
        if (!blob.size) {
          setDeliveryError('Recording could not generate a playable file')
          return
        }
        const url = URL.createObjectURL(blob)
        const extension = mimeContainer === 'video/mp4' ? 'mp4' : 'webm'
        const name = `PengiVerse_Call_${new Date().toISOString().slice(0, 10)}_${new Date().toTimeString().slice(0, 8).replace(/:/g, '-')}.${extension}`
        setRecordings(current => [...current, { name, url }])
      }
      recorder.onerror = () => setDeliveryError('Recording failed unexpectedly')
      recorder.start(1000)
      recorderRef.current = recorder
      setRecording(true)
      if (signalingRef.current?.readyState === WebSocket.OPEN) {
        signalingRef.current.send(JSON.stringify({ type: 'recording_started', to: partner }))
      }
    } catch (error) {
      setRecording(false)
      setDeliveryError(error instanceof Error ? error.message : 'Recording could not start')
    }
  }

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') recorderRef.current.stop()
    recorderRef.current = null
    setRecording(false)
    setRecordingDuration(0)
    if (signalingRef.current?.readyState === WebSocket.OPEN && user) {
      signalingRef.current.send(JSON.stringify({ type: 'recording_stopped', to: partner }))
    }
  }

  const orderedMessages = [...messages].sort((a, b) => (a.sentAt ?? 0) - (b.sentAt ?? 0) || a.id.localeCompare(b.id))

  const handleMessageScroll = () => {
    const element = messagesRef.current
    if (!element) return
    setShouldFollowMessages(element.scrollHeight - element.scrollTop - element.clientHeight < 80)
  }

  useEffect(() => {
    if (shouldFollowMessages) endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages, shouldFollowMessages])

  useEffect(() => {
    if (!localVideo.current) return
    if (localStream && (cameraEnabled || screenSharing) && callMode === 'video') {
      localVideo.current.srcObject = localStream
      localVideo.current.muted = true
      localVideo.current.play().catch(() => undefined)
    } else if (!localStream) {
      localVideo.current.srcObject = null
    }
  }, [localStream, callActive, cameraEnabled, screenSharing, callMode])

  useEffect(() => {
    if (remoteVideo.current && remoteStream) {
      remoteVideo.current.srcObject = remoteStream
      remoteVideo.current.muted = false
      remoteVideo.current.play().catch(() => undefined)
    }
  }, [remoteStream, callActive])

  useEffect(() => {
    if (callStatus !== 'Connected') return
    const timer = window.setInterval(() => setCallSeconds(value => value + 1), 1000)
    return () => window.clearInterval(timer)
  }, [callStatus])

  useEffect(() => {
    if (!recording) return
    const timer = window.setInterval(() => setRecordingDuration(value => value + 1), 1000)
    return () => window.clearInterval(timer)
  }, [recording])

  const refreshDevices = async () => {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices()
      setCameraDevices(devices.filter(device => device.kind === 'videoinput'))
      setMicrophoneDevices(devices.filter(device => device.kind === 'audioinput'))
      setSpeakerDevices(devices.filter(device => device.kind === 'audiooutput'))
    } catch {
      setDeliveryError('Device settings are unavailable in this browser')
    }
  }

  useEffect(() => {
    if (!showDeviceSettings) return
    refreshDevices()
  }, [showDeviceSettings])

  const switchCamera = async (deviceId: string) => {
    if (!peerRef.current || !streamRef.current) return
    try {
      const replacement = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: deviceId } }, audio: false })
      const replacementTrack = replacement.getVideoTracks()[0]
      const sender = peerRef.current.getSenders().find(item => item.track?.kind === 'video')
      await sender?.replaceTrack(replacementTrack)
      streamRef.current.getVideoTracks().forEach(track => track.stop())
      const oldAudioTracks = streamRef.current.getAudioTracks()
      const newStream = new MediaStream([...oldAudioTracks, replacementTrack])
      streamRef.current = newStream
      setLocalStream(newStream)
      setSelectedCamera(deviceId)
      setCameraEnabled(true)
    } catch {
      setCallStatus('Could not switch camera')
    }
  }

  const switchMicrophone = async (deviceId: string) => {
    if (!peerRef.current) return
    try {
      const replacement = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: deviceId } }, video: false })
      const replacementTrack = replacement.getAudioTracks()[0]
      replacementTrack.enabled = micEnabled
      const sender = peerRef.current.getSenders().find(item => item.track?.kind === 'audio')
      await sender?.replaceTrack(replacementTrack)
      streamRef.current?.getAudioTracks().forEach(track => track.stop())
      if (streamRef.current) {
        streamRef.current.addTrack(replacementTrack)
        setLocalStream(new MediaStream(streamRef.current.getTracks()))
      }
      setSelectedMicrophone(deviceId)
    } catch {
      setCallStatus('Could not switch microphone')
    }
  }

  const switchSpeaker = async (deviceId: string) => {
    setSelectedSpeaker(deviceId)
    const remote = remoteVideo.current as (HTMLVideoElement & { setSinkId?: (id: string) => Promise<void> }) | null
    if (remote?.setSinkId) {
      try { await remote.setSinkId(deviceId) } catch { setCallStatus('This browser could not change audio output') }
    }
  }

  if (!user) {
    return (
      <main className="login-page">
        <button className="theme-button login-theme" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-label="Toggle theme">
          {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
        </button>
        <section className="brand-panel">
          <div className="brand-mark"><LockKeyhole size={30} /></div>
          <h1>PengiVerse</h1>
          <p>Just You. Just Me. Just Us.</p>
        </section>
        <section className="login-card">
          <div className="login-heading"><p>WELCOME BACK</p><h2>Sign in</h2></div>
          <form onSubmit={handleLogin}>
            <label>Username<input value={username} onChange={e => { setUsername(e.target.value); if (authError) setAuthError('') }} placeholder="Enter username" autoComplete="username" /></label>
            <label>Password<input value={password} onChange={e => { setPassword(e.target.value); if (authError) setAuthError('') }} placeholder="Enter password" type="password" autoComplete="current-password" /></label>
            {authError && <p className="auth-error">{authError}</p>}
            <button className="primary-button" type="submit" disabled={signingIn}>{signingIn ? 'Signing in…' : <>Continue <ArrowUp size={18} /></>}</button>
          </form>
          <div className="security-note"><LockKeyhole size={14} /> End-to-end encrypted session</div>
        </section>
      </main>
    )
  }

  const partner = user.username === 'Admin' ? 'Penguin' : 'Admin'

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="brand-mini"><div className="brand-mark small"><LockKeyhole size={19} /></div><strong>Pengi<span>Verse</span></strong></div>
        <div className="profile-card">
          <div className="avatar">{user.username[0]}</div>
          <div><strong>{user.username}</strong><p><span className="online-dot" /> Available</p></div>
        </div>
        <div className="connection-card">
          <div className="connection-icon"><Phone size={18} /></div>
          <div><strong>{partner}</strong><p>{connectionStatus}</p></div>
        </div>
        <div className="side-actions">
          <button onClick={() => startCall('video')}><Video size={18} /> Video call</button>
          <button onClick={() => startCall('audio')}><Phone size={18} /> Audio call</button>
        </div>
        {user.role === 'Administrator' && (
          <div className="recordings-panel">
            <div className="section-title"><span>Recordings</span><span>{recordings.length}</span></div>
            {recordings.length === 0 ? <p className="empty-recordings">No recordings yet</p> : recordings.map(recordingItem => (
              <a key={recordingItem.url} href={recordingItem.url} download={recordingItem.name}><Download size={15} /> {recordingItem.name}</a>
            ))}
          </div>
        )}
        <div className="sidebar-footer">
          <button onClick={exportHistory} title="Export chat" aria-label="Export chat"><Upload size={16} /></button>
          <label title="Import chat" aria-label="Import chat"><History size={16} /><input type="file" accept="application/json" onChange={importHistory} /></label>
          <button onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} title="Theme" aria-label="Toggle theme">{theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}</button>
          <button onClick={handleLogout} title="Log out" aria-label="Log out"><LogOut size={16} /></button>
        </div>
      </aside>

      <section className={`chat-panel${callActive ? ' call-active' : ''}`}>
        <header className="chat-header">
          <div><div className="avatar small-avatar">{partner[0]}</div><div><strong>{partner}</strong><p><span className="online-dot" /> Secure connection</p></div></div>
          <div className="header-actions"><button aria-label="Start audio call" title="Audio call" onClick={() => startCall('audio')}><Phone size={18} /></button><button aria-label="Start video call" title="Video call" onClick={() => startCall('video')}><Video size={18} /></button><button aria-label="Log out" title="Log out" onClick={handleLogout}><LogOut size={18} /></button></div>
        </header>

        {callActive && (
          <section className="call-stage">
            <video ref={remoteVideo} className="remote-video" autoPlay playsInline onLoadedMetadata={() => setRemoteVideoReady(true)} />
            {!remoteVideoReady && remoteStream && <div className="video-loading">Waiting for remote video…</div>}
            {(!remoteStream || callMode === 'audio') && (
              <div className="remote-placeholder"><div className="placeholder-avatar">{partner[0]}</div><strong>{partner}</strong><span>{callMode === 'audio' ? 'Audio call connected' : 'Waiting for camera'}</span></div>
            )}

            <div className="call-topbar">
              <div><span className={`connection-dot ${callStatus === 'Connected' ? 'connected' : ''}`} /><strong>{callStatus}</strong></div>
              <div className="call-meta">
                {callStatus === 'Connected' && <span>{Math.floor(callSeconds / 60).toString().padStart(2, '0')}:{(callSeconds % 60).toString().padStart(2, '0')}</span>}
                <span className="quality"><Wifi size={13} /> {connectionQuality}</span>
              </div>
            </div>

            {recording && user.role === 'Administrator' && (
              <div className="recording-badge"><span /> REC {Math.floor(recordingDuration / 60).toString().padStart(2, '0')}:{(recordingDuration % 60).toString().padStart(2, '0')}</div>
            )}

            <div className="local-preview">
              {localStream && (cameraEnabled || screenSharing) && callMode === 'video' ? <video ref={localVideo} autoPlay muted playsInline /> : <div className="local-placeholder"><div className="placeholder-avatar small-placeholder">{user.username[0]}</div><span>Camera off</span></div>}
              <div className="local-name">{user.username}</div>
            </div>

            <div className="call-controls">
              <button aria-label={micEnabled ? 'Mute microphone' : 'Unmute microphone'} title={micEnabled ? 'Mute microphone' : 'Unmute microphone'} className={micEnabled ? '' : 'off'} onClick={toggleMic}>{micEnabled ? <Mic size={19} /> : <MicOff size={19} />}</button>
              {callMode === 'video' && <button aria-label={cameraEnabled ? 'Turn camera off' : 'Turn camera on'} title={cameraEnabled ? 'Turn camera off' : 'Turn camera on'} className={cameraEnabled ? '' : 'off'} onClick={toggleCamera}>{cameraEnabled ? <Video size={19} /> : <VideoOff size={19} />}</button>}
              {callMode === 'video' && <button aria-label={screenSharing ? 'Stop screen sharing' : 'Share screen'} title={screenSharing ? 'Stop screen sharing' : 'Share screen'} className={screenSharing ? 'active' : ''} onClick={toggleScreenShare}><ScreenShare size={19} /></button>}
              <button aria-label="Enter full screen" title="Full screen" onClick={toggleFullscreen}><Maximize2 size={18} /></button>
              <button aria-label="End call" title="End call" className="end-call" onClick={() => endCall()}><PhoneOff size={19} /></button>
              {callMode === 'video' && cameraDevices.length > 1 && <button aria-label="Switch camera" title="Switch camera" onClick={() => { const next = cameraDevices.find(device => device.deviceId !== selectedCamera) ?? cameraDevices[0]; if (next) switchCamera(next.deviceId) }}><SwitchCamera size={18} /></button>}
              <button aria-label="Device settings" title="Device settings" className={showDeviceSettings ? 'active' : ''} onClick={() => setShowDeviceSettings(value => !value)}><Settings2 size={18} /></button>
              {user.role === 'Administrator' && callMode === 'video' && <button aria-label={recording ? 'Stop recording' : 'Start recording'} title={recording ? 'Stop recording' : 'Start recording'} className={recording ? 'recording' : ''} onClick={() => recording ? stopRecording() : startRecording()}>{recording ? 'STOP' : 'REC'}</button>}
            </div>
          </section>
        )}

        {incomingCall && (
          <div className="incoming-call" role="dialog" aria-label="Incoming call">
            <div className="incoming-avatar">{partner[0]}</div>
            <div className="incoming-copy"><strong>{partner}</strong><p>Incoming {callMode} call</p></div>
            <div className="incoming-actions">
              <button className="decline-call" aria-label="Reject call" title="Reject call" onClick={() => { if (signalingRef.current?.readyState === WebSocket.OPEN) signalingRef.current.send(JSON.stringify({ type: 'call_reject', to: partner })); pendingOfferRef.current = null; pendingIceRef.current = []; setIncomingCall(false); setCallStatus('Call ended') }}><PhoneOff size={18} /></button>
              <button className="accept-call" aria-label="Accept call" title="Accept call" onClick={() => { setIncomingCall(false); setCallStatus('Connecting…'); if (signalingRef.current?.readyState === WebSocket.OPEN) signalingRef.current.send(JSON.stringify({ type: 'call_accept', to: partner })); startCall(pendingOfferRef.current?.mode ?? callMode) }}><Phone size={18} /></button>
            </div>
          </div>
        )}

        <div className="messages" ref={messagesRef} onScroll={handleMessageScroll}>
          <div className="encryption-divider"><LockKeyhole size={12} /> Messages are encrypted on this device</div>
          {deliveryError && <div className="auth-error message-error">{deliveryError}</div>}
          {orderedMessages.map(message => (
            <div key={message.id} className={`message-row ${message.sender === user.username ? 'sent' : 'received'}`}>
              {message.sender !== user.username && <div className="message-avatar">{message.sender[0]}</div>}
              <div className="message-content"><div className="bubble">{message.text}</div><div className="message-meta">{message.time}{message.sender === user.username && <><CheckCheck size={13} /><span>{message.status === 'failed' ? 'Failed' : message.status === 'sending' ? 'Sending' : 'Delivered'}</span></>}</div></div>
            </div>
          ))}
          <div ref={endRef} />
        </div>

        <footer className="composer">
          {showEmoji && <div className="emoji-picker">{['😀','😂','🥰','😍','😎','🤍','🔥','✨','👍','🎉','🚀','🔒'].map(emoji => <button key={emoji} onClick={() => { setDraft(value => value + emoji); setShowEmoji(false) }}>{emoji}</button>)}</div>}
          <button aria-label="Choose emoji" title="Choose emoji" className="emoji-button" onClick={() => setShowEmoji(value => !value)}>☺</button>
          <textarea value={draft} onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage() } }} placeholder="Write a secure message…" rows={1} />
          <button aria-label="Send message" title="Send message" className="send-button" onClick={sendMessage} disabled={!draft.trim()}><ArrowUp size={18} /></button>
        </footer>
      </section>

      {showDeviceSettings && (
        <div className="device-settings-panel">
          <div className="settings-header">
            <h2>Device Settings</h2>
            <button className="close-button" aria-label="Close device settings" title="Close device settings" onClick={() => setShowDeviceSettings(false)}><X size={18} /></button>
          </div>
          <div className="settings-content">
            <div className="setting-group">
              <label>Camera</label>
              <select aria-label="Camera device" title="Camera device" value={selectedCamera} onChange={e => setSelectedCamera(e.target.value)}>
                <option value="">Default camera</option>
                {cameraDevices.map(device => <option key={device.deviceId} value={device.deviceId}>{device.label}</option>)}
              </select>
            </div>
            <div className="setting-group">
              <label>Microphone</label>
              <select aria-label="Microphone device" title="Microphone device" value={selectedMicrophone} onChange={e => setSelectedMicrophone(e.target.value)}>
                <option value="">Default microphone</option>
                {microphoneDevices.map(device => <option key={device.deviceId} value={device.deviceId}>{device.label}</option>)}
              </select>
            </div>
            <div className="setting-group">
              <label>Speaker</label>
              <select aria-label="Speaker device" title="Speaker device" value={selectedSpeaker} onChange={e => setSelectedSpeaker(e.target.value)}>
                <option value="">Default speaker</option>
                {speakerDevices.map(device => <option key={device.deviceId} value={device.deviceId}>{device.label}</option>)}
              </select>
            </div>
            <button className="primary-button" onClick={async () => {
              setShowDeviceSettings(false)
              if (selectedCamera) await switchCamera(selectedCamera)
              if (selectedMicrophone) await switchMicrophone(selectedMicrophone)
              if (selectedSpeaker) await switchSpeaker(selectedSpeaker)
            }}>Apply</button>
          </div>
        </div>
      )}
    </main>
  )
}

export default App

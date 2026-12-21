export const FILE_CHUNK_SIZE = 64 * 1024 // 64 KB binary per E2EE WebSocket chunk
export const MEDIA_DB_MAX_BYTES = 20 * 1024 * 1024 // 20 MB cap for persisting blobs in IndexedDB

export type FileMeta = {
  name: string
  mimeType: string
  size: number
  isFolder?: boolean
  fileCount?: number
  totalChunks: number
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let unitIndex = 0
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024
    unitIndex += 1
  }
  return `${value >= 100 || unitIndex === 0 ? Math.round(value) : value.toFixed(1)} ${units[unitIndex]}`
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const blockSize = 0x8000
  for (let offset = 0; offset < bytes.length; offset += blockSize) {
    const slice = bytes.subarray(offset, offset + blockSize)
    binary += String.fromCharCode(...slice)
  }
  return btoa(binary)
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}

export async function encryptBytes(
  data: Uint8Array,
  key: CryptoKey,
): Promise<{ cipher: string; iv: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const plaintext = new Uint8Array(data.byteLength)
  plaintext.set(data)
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext)
  return {
    cipher: bytesToBase64(new Uint8Array(encrypted)),
    iv: bytesToBase64(iv),
  }
}

export async function decryptBytes(
  cipherB64: string,
  ivB64: string,
  key: CryptoKey,
): Promise<Uint8Array> {
  const ivBytes = base64ToBytes(ivB64)
  const cipherBytes = base64ToBytes(cipherB64)
  const iv = new Uint8Array(ivBytes.byteLength)
  iv.set(ivBytes)
  const ct = new Uint8Array(cipherBytes.byteLength)
  ct.set(cipherBytes)
  const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct)
  return new Uint8Array(decrypted)
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i += 1) {
    let c = i
    for (let j = 0; j < 8; j += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c >>> 0
  }
  return table
})()

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff
  for (let i = 0; i < data.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function toDosDateTime(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, date.getFullYear())
  const dosDate = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2)
  return { dosTime, dosDate }
}

/**
 * Pure TypeScript zero-dependency ZIP archive builder (STORE method, UTF-8 filenames).
 * Preserves nested folder structure and supports any binary or text file type.
 */
export function buildZipFromFiles(entries: { path: string; data: Uint8Array; lastModified?: number }[]): Uint8Array {
  const encoder = new TextEncoder()
  const localParts: Uint8Array[] = []
  const centralParts: Uint8Array[] = []
  let localOffset = 0
  let centralSize = 0

  for (const entry of entries) {
    const normalizedPath = entry.path.replace(/\\/g, '/').replace(/^\/+/, '')
    if (!normalizedPath) continue
    const nameBytes = encoder.encode(normalizedPath)
    const data = entry.data
    const crc = crc32(data)
    const { dosTime, dosDate } = toDosDateTime(new Date(entry.lastModified ?? Date.now()))

    // Local file header (30 bytes + name)
    const localHeader = new Uint8Array(30 + nameBytes.length)
    const ldv = new DataView(localHeader.buffer)
    ldv.setUint32(0, 0x04034b50, true) // signature
    ldv.setUint16(4, 20, true) // version needed
    ldv.setUint16(6, 0x0800, true) // UTF-8 flag
    ldv.setUint16(8, 0, true) // compression: STORE
    ldv.setUint16(10, dosTime, true)
    ldv.setUint16(12, dosDate, true)
    ldv.setUint32(14, crc, true)
    ldv.setUint32(18, data.length, true) // compressed size
    ldv.setUint32(22, data.length, true) // uncompressed size
    ldv.setUint16(26, nameBytes.length, true)
    ldv.setUint16(28, 0, true) // extra length
    localHeader.set(nameBytes, 30)

    localParts.push(localHeader, data)

    // Central directory header (46 bytes + name)
    const centralHeader = new Uint8Array(46 + nameBytes.length)
    const cdv = new DataView(centralHeader.buffer)
    cdv.setUint32(0, 0x02014b50, true) // signature
    cdv.setUint16(4, 20, true) // version made by
    cdv.setUint16(6, 20, true) // version needed
    cdv.setUint16(8, 0x0800, true) // UTF-8 flag
    cdv.setUint16(10, 0, true) // compression: STORE
    cdv.setUint16(12, dosTime, true)
    cdv.setUint16(14, dosDate, true)
    cdv.setUint32(16, crc, true)
    cdv.setUint32(20, data.length, true)
    cdv.setUint32(24, data.length, true)
    cdv.setUint16(28, nameBytes.length, true)
    cdv.setUint16(30, 0, true) // extra length
    cdv.setUint16(32, 0, true) // comment length
    cdv.setUint16(34, 0, true) // disk number
    cdv.setUint16(36, 0, true) // internal attrs
    cdv.setUint32(38, 0, true) // external attrs
    cdv.setUint32(42, localOffset, true)
    centralHeader.set(nameBytes, 46)

    centralParts.push(centralHeader)
    localOffset += localHeader.length + data.length
    centralSize += centralHeader.length
  }

  // End of central directory record (22 bytes)
  const eocd = new Uint8Array(22)
  const edv = new DataView(eocd.buffer)
  edv.setUint32(0, 0x06054b50, true)
  edv.setUint16(4, 0, true)
  edv.setUint16(6, 0, true)
  edv.setUint16(8, centralParts.length, true)
  edv.setUint16(10, centralParts.length, true)
  edv.setUint32(12, centralSize, true)
  edv.setUint32(16, localOffset, true)
  edv.setUint16(20, 0, true)

  const totalLength = localOffset + centralSize + eocd.length
  const output = new Uint8Array(totalLength)
  let pos = 0
  for (const part of localParts) {
    output.set(part, pos)
    pos += part.length
  }
  for (const part of centralParts) {
    output.set(part, pos)
    pos += part.length
  }
  output.set(eocd, pos)
  return output
}

export async function collectDroppedEntries(
  items: DataTransferItemList,
): Promise<{ files: File[]; hasFolder: boolean; folderName: string }> {
  const files: File[] = []
  let hasFolder = false
  let folderName = ''

  const readEntry = async (entry: any, prefix: string): Promise<void> => {
    if (!entry) return
    if (entry.isFile) {
      const file: File | null = await new Promise(resolve => {
        entry.file((f: File) => resolve(f), () => resolve(null))
      })
      if (file) {
        const relativePath = prefix ? `${prefix}/${file.name}` : file.name
        Object.defineProperty(file, 'webkitRelativePath', { value: relativePath, configurable: true })
        files.push(file)
      }
      return
    }
    if (entry.isDirectory) {
      hasFolder = true
      if (!folderName) folderName = entry.name
      const reader = entry.createReader()
      const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name
      while (true) {
        const batch: any[] = await new Promise(resolve => {
          reader.readEntries((entries: any[]) => resolve(entries), () => resolve([]))
        })
        if (!batch.length) break
        for (const child of batch) {
          await readEntry(child, nextPrefix)
        }
      }
    }
  }

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i]
    if (item.kind !== 'file') continue
    const entry = (item as any).webkitGetAsEntry?.()
    if (entry) {
      await readEntry(entry, '')
    } else {
      const f = item.getAsFile()
      if (f) files.push(f)
    }
  }

  return { files, hasFolder, folderName }
}

export function inferPreviewKind(mimeType: string, name: string): 'image' | 'video' | 'audio' | 'file' {
  const mime = (mimeType || '').toLowerCase()
  if (mime.startsWith('image/')) return 'image'
  if (mime.startsWith('video/')) return 'video'
  if (mime.startsWith('audio/')) return 'audio'
  const lower = (name || '').toLowerCase()
  if (/\.(png|jpe?g|gif|webp|bmp|svg|ico|avif)$/.test(lower)) return 'image'
  if (/\.(mp4|webm|mov|mkv|ogg|m4v)$/.test(lower)) return 'video'
  if (/\.(mp3|wav|flac|m4a|aac|opus|oga)$/.test(lower)) return 'audio'
  return 'file'
}

export function signalingHttpBase(wsUrl: string): string {
  return wsUrl.replace(/^wss:\/\//i, 'https://').replace(/^ws:\/\//i, 'http://').replace(/\/+$/, '')
}

export async function importVaultKey(base64Key: string): Promise<CryptoKey> {
  const raw = base64ToBytes(base64Key)
  const copy = new Uint8Array(raw.byteLength)
  copy.set(raw)
  return crypto.subtle.importKey('raw', copy, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

/**
 * Encrypts a binary Blob into [12-byte IV][AES-GCM ciphertext] for Google Drive storage.
 */
export async function encryptBlobEnvelope(blob: Blob, key: CryptoKey): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const plaintext = new Uint8Array(await blob.arrayBuffer())
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext))
  const out = new Uint8Array(12 + encrypted.byteLength)
  out.set(iv, 0)
  out.set(encrypted, 12)
  return out
}

export async function decryptBlobEnvelope(envelope: Uint8Array, key: CryptoKey, mimeType: string): Promise<Blob> {
  if (envelope.byteLength < 13) throw new Error('Encrypted media blob is too short')
  const iv = new Uint8Array(12)
  iv.set(envelope.subarray(0, 12))
  const ct = new Uint8Array(envelope.byteLength - 12)
  ct.set(envelope.subarray(12))
  const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct)
  return new Blob([plaintext], { type: mimeType || 'application/octet-stream' })
}

export function formatDriveFileName(originalName: string, timestamp = Date.now()): string {
  const safeRaw = (originalName || 'file')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-')
    .trim()
  const baseName = safeRaw || 'file'
  const lower = baseName.toLowerCase()
  let stem = baseName
  let ext = ''
  if (lower.endsWith('.tar.gz') || lower.endsWith('.tar.bz2') || lower.endsWith('.tar.xz')) {
    const extLen = lower.endsWith('.tar.bz2') ? 8 : 7
    stem = baseName.slice(0, -extLen)
    ext = baseName.slice(-extLen)
  } else {
    const lastDot = baseName.lastIndexOf('.')
    if (lastDot > 0) {
      stem = baseName.slice(0, lastDot)
      ext = baseName.slice(lastDot)
    }
  }
  const cleanStem = (stem.trim() || 'file').slice(0, 120)
  const d = new Date(timestamp)
  const pad = (n: number) => String(n).padStart(2, '0')
  const stamp = `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`
  return `${cleanStem}_${stamp}${ext}`
}

export function uploadEncryptedMediaWithProgress(
  url: string,
  token: string,
  payload: Uint8Array,
  onProgress: (percent: number) => void,
): { promise: Promise<void>; abort: () => void } {
  const xhr = new XMLHttpRequest()
  const promise = new Promise<void>((resolve, reject) => {
    xhr.open('POST', url, true)
    xhr.setRequestHeader('Authorization', `Bearer ${token}`)
    xhr.setRequestHeader('Content-Type', 'application/octet-stream')
    xhr.upload.onprogress = event => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)))
      }
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(100)
        resolve()
      } else {
        reject(new Error(`Drive upload failed (${xhr.status})`))
      }
    }
    xhr.onerror = () => reject(new Error('Network error while uploading media to Drive'))
    xhr.onabort = () => reject(Object.assign(new Error('Upload cancelled'), { aborted: true }))
    const copy = new Uint8Array(payload.byteLength)
    copy.set(payload)
    xhr.send(copy)
  })
  return { promise, abort: () => xhr.abort() }
}

import { WebSocketServer } from 'ws'

const port = Number(process.env.PORT || 8080)
if (!process.env.ADMIN_PASSWORD || !process.env.PENGUIN_PASSWORD) {
  throw new Error('Set ADMIN_PASSWORD and PENGUIN_PASSWORD in the signaling server environment before starting.')
}
const wss = new WebSocketServer({ port, host: '0.0.0.0' })
const accounts = {
  Admin: { password: process.env.ADMIN_PASSWORD, role: 'Administrator' },
  Penguin: { password: process.env.PENGUIN_PASSWORD, role: 'Standard User' },
}
const users = new Map()

const send = (socket, payload) => {
  if (socket?.readyState === 1) socket.send(JSON.stringify(payload))
}

const partnerOf = username => username === 'Admin' ? 'Penguin' : 'Admin'

wss.on('connection', socket => {
  let user = null

  socket.on('message', raw => {
    let message
    try { message = JSON.parse(raw.toString()) } catch { send(socket, { type: 'error', error: 'Invalid message format' }); return }

    if (message.type === 'register') {
      const account = accounts[message.user]
      if (!account || message.password !== account.password) {
        send(socket, { type: 'auth_error', error: 'Unauthorized user' })
        socket.close(4001, 'Unauthorized')
        return
      }
      if (user && users.get(user) === socket) users.delete(user)
      user = message.user
      users.set(user, socket)
      send(socket, { type: 'registered', user, role: account.role })
      send(socket, { type: 'presence', user: partnerOf(user), online: users.has(partnerOf(user)) })
      const partnerSocket = users.get(partnerOf(user))
      if (partnerSocket) {
        send(partnerSocket, { type: 'presence', user, online: true })
      }
      return
    }

    if (!user) {
      send(socket, { type: 'error', error: 'Register before sending events' })
      return
    }

    if (message.type === 'message') {
      if (message.to !== partnerOf(user)) {
        send(socket, { type: 'error', error: 'Messages can only be sent to the paired user' })
        return
      }
      if (!message.id || !message.payload?.cipher || !message.payload?.iv) {
        send(socket, { type: 'error', error: 'Encrypted message payload is required' })
        return
      }
      const destination = users.get(partnerOf(user))
      if (!destination) {
        send(socket, { type: 'delivery_error', id: message.id, error: 'Recipient is offline' })
        return
      }
      send(destination, { type: 'message', id: message.id, from: user, to: message.to, payload: message.payload, time: message.time, sentAt: message.sentAt })
      send(socket, { type: 'delivery', id: message.id, status: 'delivered' })
      return
    }

    if (['recording_started', 'recording_stopped'].includes(message.type) && user !== 'Admin') {
      send(socket, { type: 'error', error: 'Recording control is restricted to Admin' })
      return
    }

    if (['offer', 'answer', 'ice', 'call_accept', 'call_reject', 'call_end', 'call_busy', 'key_exchange', 'recording_started', 'recording_stopped'].includes(message.type)) {
      if (message.to !== partnerOf(user)) {
        send(socket, { type: 'error', error: 'Signaling can only be sent to the paired user' })
        return
      }
      const destination = users.get(partnerOf(user))
      if (!destination && message.type === 'offer') {
        send(socket, { type: 'call_end', from: partnerOf(user), reason: 'Recipient is offline' })
        return
      }
      send(destination, { ...message, from: user })
    }
  })

  socket.isAlive = true
  socket.on('pong', () => { socket.isAlive = true })

  socket.on('close', () => {
    if (!user) return
    if (users.get(user) === socket) {
      users.delete(user)
      send(users.get(partnerOf(user)), { type: 'presence', user, online: false })
    }
  })

  socket.on('error', () => {
    if (user && users.get(user) === socket) users.delete(user)
  })
})

const heartbeat = setInterval(() => {
  for (const client of wss.clients) {
    if (client.isAlive === false) {
      client.terminate()
      continue
    }
    client.isAlive = false
    client.ping()
  }
}, 30000)

wss.on('close', () => clearInterval(heartbeat))

console.log(`PengiVerse signaling server listening on ws://0.0.0.0:${port}`)

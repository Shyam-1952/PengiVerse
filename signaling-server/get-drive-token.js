/**
 * One-time helper to generate GOOGLE_DRIVE_REFRESH_TOKEN for your dedicated Google Drive account.
 *
 * Usage:
 *   cd liquidcomm/signaling-server
 *   $env:GOOGLE_DRIVE_CLIENT_ID = "..."
 *   $env:GOOGLE_DRIVE_CLIENT_SECRET = "..."
 *   node get-drive-token.js
 */
import http from 'node:http'
import { URL } from 'node:url'

const clientId = process.env.GOOGLE_DRIVE_CLIENT_ID
const clientSecret = process.env.GOOGLE_DRIVE_CLIENT_SECRET
if (!clientId || !clientSecret) {
  console.error('Set GOOGLE_DRIVE_CLIENT_ID and GOOGLE_DRIVE_CLIENT_SECRET first.')
  process.exit(1)
}

const PORT = 53682
const REDIRECT_URI = `http://127.0.0.1:${PORT}/callback`
const SCOPE = 'https://www.googleapis.com/auth/drive.file'

const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth')
authUrl.searchParams.set('client_id', clientId)
authUrl.searchParams.set('redirect_uri', REDIRECT_URI)
authUrl.searchParams.set('response_type', 'code')
authUrl.searchParams.set('scope', SCOPE)
authUrl.searchParams.set('access_type', 'offline')
authUrl.searchParams.set('prompt', 'consent')

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`)
  if (url.pathname !== '/callback') {
    res.writeHead(404)
    res.end('Not found')
    return
  }
  const code = url.searchParams.get('code')
  const error = url.searchParams.get('error')
  if (error || !code) {
    res.writeHead(400)
    res.end(`Authorization failed: ${error || 'missing code'}`)
    server.close()
    process.exit(1)
  }

  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: REDIRECT_URI,
        grant_type: 'authorization_code',
      }).toString(),
    })
    const data = await tokenRes.json()
    if (!data.refresh_token) {
      res.writeHead(500)
      res.end('No refresh_token returned. Revoke prior access at myaccount.google.com/permissions and retry.')
      console.error('Response:', data)
    } else {
      res.writeHead(200, { 'Content-Type': 'text/plain' })
      res.end('Success! Copy GOOGLE_DRIVE_REFRESH_TOKEN from your terminal into Render Environment settings. You can close this tab.')
      console.log('\nAdd this environment variable in Render (pengiverse-signaling -> Environment):')
      console.log(`GOOGLE_DRIVE_REFRESH_TOKEN=${data.refresh_token}\n`)
    }
  } catch (err) {
    res.writeHead(500)
    res.end(`Token exchange failed: ${err.message}`)
  } finally {
    server.close()
  }
})

server.listen(PORT, '127.0.0.1', () => {
  console.log('\nOpen this URL in your browser and sign in with the dedicated PengiVerse Google Drive account:\n')
  console.log(authUrl.toString())
  console.log('\nWaiting for callback on', REDIRECT_URI, '...\n')
})

#!/usr/bin/env node
/**
 * Stub box for the S3 demo — zero deps (node:http only), ~fake Frigate API.
 * The gate forwards `X-Netra-Site`, so ONE stub serves both demo sites with
 * different cameras; switching sites in the UI flips stats/WS/camera names.
 *
 *   node scripts/stub-box.mjs            # port STUB_BOX_PORT (default 15001)
 *
 * Endpoints: /api/stats /api/config /api/events /api/review /api/profile
 * /api/auth/first_time_login /api/version /api/users /api/exports
 * /api/<cam>/recordings(+summary) /api/<cam>/latest.jpg (1x1 JPEG, also
 * thumbnails/snapshots/clips .jpg) — plus a minimal /ws upgrade that sends
 * a stats frame so the header WS dot can go green.
 */
import http from 'node:http'
import crypto from 'node:crypto'

const PORT = Number(process.env.STUB_BOX_PORT || 15001)
const SITES = {
  'demo-home': { cams: ['front_door', 'backyard'] },
  'demo-office': { cams: ['warehouse_cam', 'office_entry', 'loading_dock'] },
}
const JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAAQABADAREAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AvwH/2Q==',
  'base64')

const statsFor = (site) => ({
  cameras: Object.fromEntries((SITES[site]?.cams ?? SITES['demo-home'].cams).map((c, i) => [c, {
    camera_fps: 5 + i, detection_fps: 5 + i, detection_enabled: true, process_fps: 5,
  }])),
  detectors: { cpu1: { inference_speed: 12.5, detection_start: 0 } },
  service: {
    uptime: 3661, version: 'stub-0.18.0',
    storage: { '/media/frigate': { used: 40_000_000_000, total: 200_000_000_000 } },
  },
})
const configFor = (site) => ({
  cameras: Object.fromEntries((SITES[site]?.cams ?? SITES['demo-home'].cams).map((c) => [c, {
    ffmpeg: { inputs: [{ path: 'rtsp://stub', roles: ['detect'] }] },
    detect: { enabled: true }, snapshots: { enabled: true }, record: { enabled: true },
  }])),
  go2rtc: { streams: {} },
})

function wsFrame(str) {
  const payload = Buffer.from(str)
  const len = payload.length < 126 ? Buffer.from([payload.length])
    : Buffer.from([126, payload.length >> 8, payload.length & 0xff])
  return Buffer.concat([Buffer.from([0x81]), len, payload])
}

const server = http.createServer((req, res) => {
  const site = req.headers['x-netra-site'] || 'demo-home'
  const url = new URL(req.url, 'http://stub')
  const p = url.pathname
  const json = (obj, status = 200) => {
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify(obj))
  }
  const jpg = () => { res.writeHead(200, { 'content-type': 'image/jpeg' }); res.end(JPEG) }

  if (p === '/api/stats') return json(statsFor(site))
  if (p === '/api/config') return json(configFor(site))
  if (p === '/api/events') return json([])
  if (p === '/api/review') return json([])
  if (p === '/api/profile') return json({ username: 'demo', user: 'demo', role: 'admin' })
  if (p === '/api/auth/first_time_login') return json({ admin_first_time_login: false })
  if (p === '/api/version') return json('stub-0.18.0')
  if (p === '/api/users') return json([{ username: 'demo', role: 'admin' }])
  if (p === '/api/exports') return json([])
  if (p === '/api/notifications/pubkey') return json(null)
  if (/\/recordings\/summary$/.test(p)) return json([])
  if (/\/recordings$/.test(p)) return json({ recordings: [] })
  if (p.endsWith('.jpg') || p.endsWith('.jpeg')) return jpg()
  if (p.endsWith('.mp4') || p.endsWith('.m3u8')) { res.writeHead(404); return res.end('stub: no media'); }
  return json({ error: 'stub_not_found', path: p }, 404)
})

server.on('upgrade', (req, socket) => {
  const site = req.headers['x-netra-site'] || 'demo-home'
  const key = req.headers['sec-websocket-key']
  if (!key) { socket.destroy(); return }
  const accept = crypto.createHash('sha1')
    .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${accept}\r\n\r\n`)
  socket.write(wsFrame(JSON.stringify({ topic: 'stats', payload: statsFor(site) })))
  const timer = setInterval(() => {
    try { socket.write(wsFrame(JSON.stringify({ topic: 'stats', payload: statsFor(site) }))) }
    catch { clearInterval(timer) }
  }, 5000)
  socket.on('data', () => {}) // ignore client frames (onConnect etc.)
  socket.on('close', () => clearInterval(timer))
  socket.on('error', () => clearInterval(timer))
})

server.listen(PORT, '127.0.0.1', () =>
  console.log(`stub-box on http://127.0.0.1:${PORT} (sites: ${Object.keys(SITES).join(', ')})`))

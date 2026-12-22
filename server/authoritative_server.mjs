#!/usr/bin/env node
import { createServer } from 'node:http'
import { randomBytes, randomUUID } from 'node:crypto'
import { WebSocketServer, WebSocket } from 'ws'

const MARKER = 'iron-rift-mp-v1'
const HOST = process.env.HOST || '0.0.0.0'
const PORT = Number(process.env.PORT || 8787)
const MAX_ROOMS = 128
const MAX_CLIENTS = 256
const MAX_PLAYERS = 16
const MAX_SPECTATORS = 8
const MAX_MESSAGES_PER_SECOND = 60
const MAX_BUFFERED_BYTES = 64 * 1024
const RECONNECT_GRACE_MS = 60_000
const ROOM_IDLE_MS = 10 * 60_000
const COUNTDOWN_MS = 3_000
const MATCH_MS = 10 * 60_000
const ENDED_MS = 5_000
const TICK_MS = 50
const rooms = new Map()

if (!Number.isInteger(PORT) || PORT < 0 || PORT > 65535) throw new Error('Invalid PORT')

const finite = value => typeof value === 'number' && Number.isFinite(value)
const safeInt = value => Number.isSafeInteger(value) && value >= 0
const validRoom = value => /^[A-Z0-9]{4,8}$/.test(String(value || ''))
const cleanRoom = value => {
  const code = String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  return validRoom(code) ? code : ''
}
const cleanName = value => String(value || '').replace(/[^\p{L}\p{N}_ -]/gu, '').trim().slice(0, 18) || 'RIFT RUNNER'
const CHARACTER_IDS = new Set(['operator', 'breacher', 'sentinel', 'rift_scout'])
const VEHICLE_TYPES = new Set(['ranger', 'buggy', 'hauler'])
const VEHICLE_SKINS = new Set(['ember', 'ice', 'hazard'])
const TEAM_MODES = new Set(['free_for_all', 'duo', 'squad'])
const MAP_PRESETS = new Set(['kestrel_wide', 'ai_industrial', 'ai_quarry'])
const GAME_MODES = new Set(['deathmatch', 'team_deathmatch', 'onslaught'])
const pick = (value, allowed, fallback) => allowed.has(value) ? value : fallback
const token = () => randomBytes(24).toString('base64url')
const roomCode = () => {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let code = ''
  for (let i = 0; i < 6; i += 1) code += alphabet[Math.floor(Math.random() * alphabet.length)]
  return code
}
const send = (ws, payload) => {
  if (ws.readyState !== WebSocket.OPEN) return
  if (ws.bufferedAmount > MAX_BUFFERED_BYTES) { ws.terminate(); return }
  ws.send(JSON.stringify(payload))
}
const errorMessage = (ws, code, message) => send(ws, { type: 'error', marker: MARKER, code, message })

function emptySeat() {
  return { token: token(), socket: null, disconnectedAt: 0, name: 'RIFT RUNNER', character: 'operator', vehicleType: 'ranger', vehicleSkin: 'ember', seq: 0, pose: null }
}

class Room {
  constructor(code) {
    this.code = code
    this.lastActivity = Date.now()
    this.revision = 0
    this.phase = 'waiting'
    this.phaseEndsAt = 0
    this.matchEndsAt = 0
    this.config = { gameMode: 'deathmatch', teamMode: 'free_for_all', mapPreset: 'kestrel_wide', seed: Math.floor(Math.random() * 0x7fffffff) }
    this.seats = Array.from({ length: MAX_PLAYERS }, emptySeat)
    this.spectators = new Set()
  }

  connectedSeats() { return this.seats.filter(seat => seat.socket?.readyState === WebSocket.OPEN).length }
  connectedSpectators() { return [...this.spectators].filter(ws => ws.readyState === WebSocket.OPEN).length }
  seatIndex(ws) { return this.seats.findIndex(seat => seat.socket === ws) }
  seatIndexByRole(role) { return /^p(?:[1-9]|1[0-6])$/.test(String(role)) ? Number(String(role).slice(1)) - 1 : -1 }
  hasCapacity() { return this.seats.some(seat => !seat.token || !seat.disconnectedAt) }

  state() {
    return {
      code: this.code,
      maxPlayers: MAX_PLAYERS,
      connectedSeats: this.connectedSeats(),
      spectators: this.connectedSpectators(),
      phase: this.phase,
      revision: this.revision,
      matchTimerMs: this.phase === 'live' ? Math.max(0, this.matchEndsAt - Date.now()) : 0,
      hostSeat: 'p1',
      config: { ...this.config },
      players: this.seats.flatMap((seat, index) => seat.socket?.readyState === WebSocket.OPEN ? [{
        id: seat.id,
        seat: `p${index + 1}`,
        name: seat.name,
        ...(seat.pose || { x: 0, y: 0, z: 0, yaw: 0, vx: 0, vz: 0, seq: 0, vehicle: false }),
        character: seat.character,
        vehicleType: seat.vehicleType,
        vehicleSkin: seat.vehicleSkin,
      }] : []),
    }
  }

  broadcast(payload) {
    const text = JSON.stringify(payload)
    for (const seat of this.seats) if (seat.socket?.readyState === WebSocket.OPEN) sendText(seat.socket, text)
    for (const ws of this.spectators) if (ws.readyState === WebSocket.OPEN) sendText(ws, text)
  }

  broadcastRoom() {
    this.revision += 1
    this.broadcast({ type: 'room', marker: MARKER, room: this.state() })
  }

  claim(ws, hello) {
    const requestedResume = typeof hello.resumeToken === 'string' ? hello.resumeToken : ''
    let index = -1
    if (requestedResume) {
      index = this.seats.findIndex(seat => seat.token === requestedResume && (!seat.disconnectedAt || Date.now() - seat.disconnectedAt <= RECONNECT_GRACE_MS))
      if (index < 0) return { error: ['resume_expired', 'RECONNECT TOKEN EXPIRED'] }
    } else if (!hello.spectator) {
      index = this.seats.findIndex(seat => !seat.socket && !seat.disconnectedAt)
      if (index < 0) index = this.seats.findIndex(seat => !seat.socket && seat.disconnectedAt && Date.now() - seat.disconnectedAt > RECONNECT_GRACE_MS)
    }
    if (index < 0) {
      if (this.spectators.size >= MAX_SPECTATORS) return { error: ['room_full', 'ROOM IS FULL'] }
      this.spectators.add(ws)
      ws.role = 'spectator'
      ws.room = this
      send(ws, { type: 'welcome', marker: MARKER, room: this.state(), role: 'spectator', resumeToken: '' })
      this.broadcastRoom()
      return { role: 'spectator' }
    }
    const seat = this.seats[index]
    if (seat.socket && seat.socket !== ws) seat.socket.close(4001, 'seat replaced')
    seat.socket = ws
    seat.disconnectedAt = 0
    seat.name = cleanName(hello.displayName)
    seat.character = pick(hello.character, CHARACTER_IDS, 'operator')
    seat.vehicleType = pick(hello.vehicleType, VEHICLE_TYPES, 'ranger')
    seat.vehicleSkin = pick(hello.vehicleSkin, VEHICLE_SKINS, 'ember')
    seat.id ||= randomUUID()
    seat.seq = 0
    ws.role = `p${index + 1}`
    ws.room = this
    send(ws, { type: 'welcome', marker: MARKER, room: this.state(), role: ws.role, resumeToken: seat.token })
    this.broadcast({ type: 'player_joined', marker: MARKER, room: this.code, player: this.state().players.find(player => player.seat === ws.role) })
    this.broadcastRoom()
    return { role: ws.role }
  }

  release(ws) {
    if (ws.room !== this) return
    this.lastActivity = Date.now()
    if (ws.role === 'spectator') this.spectators.delete(ws)
    else {
      const index = this.seatIndex(ws)
      if (index >= 0) {
        const seat = this.seats[index]
        if (seat.socket === ws) {
          seat.socket = null
          seat.disconnectedAt = Date.now()
          seat.pose = null
          this.broadcast({ type: 'player_left', marker: MARKER, room: this.code, playerId: seat.id, seat: `p${index + 1}` })
        }
      }
    }
    this.broadcastRoom()
  }

  pose(ws, message) {
    const index = this.seatIndex(ws)
    if (index < 0 || message.room !== this.code || !safeInt(message.seq)) return
    const seat = this.seats[index]
    if (message.seq <= seat.seq) return
    if (![message.x, message.y, message.z, message.yaw, message.vx, message.vz].every(finite)) return
    if (Math.abs(message.x) > 250 || Math.abs(message.y) > 80 || Math.abs(message.z) > 250 || Math.abs(message.yaw) > 1000 || Math.hypot(message.vx, message.vz) > 100) return
    seat.seq = message.seq
    seat.pose = { x: message.x, y: message.y, z: message.z, yaw: message.yaw, vx: message.vx, vz: message.vz, seq: message.seq, vehicle: message.vehicle === true }
    this.lastActivity = Date.now()
  }

  chat(ws, message) {
    const index = this.seatIndex(ws)
    if (index < 0 || message.room !== this.code) return
    const text = String(message.text || '').trim().slice(0, 240)
    if (!text) return
    this.lastActivity = Date.now()
    this.broadcast({ type: 'chat', marker: MARKER, room: this.code, from: `p${index + 1}`, name: this.seats[index].name, text, t: Date.now() })
  }

  voiceSignal(ws, message) {
    const fromIndex = this.seatIndex(ws)
    const targetIndex = this.seatIndexByRole(message.to)
    if (fromIndex < 0 || targetIndex < 0 || message.room !== this.code || fromIndex === targetIndex) return
    const target = this.seats[targetIndex].socket
    if (!target || target.readyState !== WebSocket.OPEN) return
    send(target, { type: 'voice_signal', marker: MARKER, room: this.code, from: `p${fromIndex + 1}`, kind: message.kind, data: message.data })
  }

  start(ws) {
    if (ws.role !== 'p1' || this.phase !== 'waiting' || this.connectedSeats() < 1) return
    this.phase = 'countdown'
    this.phaseEndsAt = Date.now() + COUNTDOWN_MS
    this.broadcastRoom()
  }

  configure(ws, message) {
    if (ws.role !== 'p1' || message.room !== this.code || this.phase !== 'waiting') return
    if (!GAME_MODES.has(message.gameMode) || !TEAM_MODES.has(message.teamMode) || !MAP_PRESETS.has(message.mapPreset) || !safeInt(message.seed)) return
    this.config = { gameMode: message.gameMode, teamMode: message.teamMode, mapPreset: message.mapPreset, seed: message.seed }
    this.lastActivity = Date.now()
    this.broadcastRoom()
  }

  tick(now) {
    for (const seat of this.seats) {
      if (seat.disconnectedAt && now - seat.disconnectedAt > RECONNECT_GRACE_MS) {
        seat.token = token()
        seat.disconnectedAt = 0
        seat.pose = null
      }
    }
    const players = this.connectedSeats()
    if (players < 1 && this.phase !== 'waiting') {
      this.phase = 'waiting'
      this.phaseEndsAt = 0
      this.matchEndsAt = 0
      this.broadcastRoom()
      return
    }
    if (this.phase === 'waiting' && players >= 2) {
      this.phase = 'countdown'
      this.phaseEndsAt = now + COUNTDOWN_MS
      this.broadcastRoom()
    } else if (this.phase === 'countdown' && now >= this.phaseEndsAt) {
      this.phase = 'live'
      this.phaseEndsAt = 0
      this.matchEndsAt = now + MATCH_MS
      this.broadcastRoom()
    } else if (this.phase === 'live' && now >= this.matchEndsAt) {
      this.phase = 'ended'
      this.phaseEndsAt = now + ENDED_MS
      this.matchEndsAt = 0
      this.broadcastRoom()
    } else if (this.phase === 'ended' && now >= this.phaseEndsAt) {
      this.phase = 'waiting'
      this.phaseEndsAt = 0
      this.broadcastRoom()
    }
    if (this.phase === 'live') this.broadcast({ type: 'snapshot', marker: MARKER, room: this.state() })
  }
}

function sendText(ws, text) {
  if (ws.readyState !== WebSocket.OPEN) return
  if (ws.bufferedAmount > MAX_BUFFERED_BYTES) { ws.terminate(); return }
  ws.send(text)
}

function createRoom() {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const code = roomCode()
    if (!rooms.has(code)) {
      const room = new Room(code)
      rooms.set(code, room)
      return room
    }
  }
  return null
}

const httpServer = createServer((request, response) => {
  const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`)
  if (url.pathname === '/healthz') {
    response.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
    response.end(JSON.stringify({ ok: true, marker: MARKER, rooms: rooms.size, clients: websocketServer.clients.size, uptime: process.uptime() }))
    return
  }
  response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
  response.end('Not found')
})

const websocketServer = new WebSocketServer({ noServer: true, maxPayload: 8192 })
httpServer.on('upgrade', (request, socket, head) => {
  let url
  try { url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`) } catch { socket.destroy(); return }
  if (url.pathname !== '/ws' || websocketServer.clients.size >= MAX_CLIENTS) { socket.destroy(); return }
  const requested = url.searchParams.get('room')
  if (requested && !validRoom(requested.toUpperCase())) { socket.destroy(); return }
  websocketServer.handleUpgrade(request, socket, head, ws => websocketServer.emit('connection', ws, url))
})

websocketServer.on('connection', (ws, requestUrl) => {
  let handshake = false
  let room = null
  let messageWindow = Date.now()
  let messageCount = 0
  const timer = setTimeout(() => { if (!handshake) ws.close(1008, 'hello required') }, 5000)
  ws.alive = true
  ws.on('pong', () => { ws.alive = true })
  ws.on('message', raw => {
    if (Date.now() - messageWindow >= 1000) { messageWindow = Date.now(); messageCount = 0 }
    if (++messageCount > MAX_MESSAGES_PER_SECOND) { errorMessage(ws, 'rate_limited', 'MESSAGE RATE EXCEEDED'); ws.close(1008, 'rate exceeded'); return }
    let message
    try { message = JSON.parse(raw.toString()) } catch { errorMessage(ws, 'invalid_message', 'INVALID JSON'); return }
    if (!message || typeof message !== 'object' || message.marker !== MARKER) {
      errorMessage(ws, 'incompatible_build', 'CLIENT BUILD DOES NOT MATCH SERVER'); ws.close(1008, 'build mismatch'); return
    }
    if (!handshake) {
      if (message.type !== 'hello') { errorMessage(ws, 'invalid_message', 'HELLO REQUIRED'); return }
      const queryRoom = cleanRoom(requestUrl.searchParams.get('room'))
      const requestedRoom = cleanRoom(message.room || queryRoom)
      if (queryRoom && requestedRoom !== queryRoom) { errorMessage(ws, 'invalid_message', 'ROOM QUERY DOES NOT MATCH HELLO'); ws.close(1008, 'room mismatch'); return }
      if (requestedRoom) {
        room = rooms.get(requestedRoom)
        if (!room) { errorMessage(ws, 'room_not_found', 'ROOM NOT FOUND'); ws.close(1008, 'room not found'); return }
      } else {
        if (rooms.size >= MAX_ROOMS) { errorMessage(ws, 'server_busy', 'ROOM CAPACITY REACHED'); ws.close(1013, 'server busy'); return }
        room = createRoom()
        if (!room) { errorMessage(ws, 'server_busy', 'ROOM CREATION FAILED'); ws.close(1013, 'server busy'); return }
      }
      if (typeof message.resumeToken !== 'undefined' && typeof message.resumeToken !== 'string') { errorMessage(ws, 'invalid_message', 'INVALID RESUME TOKEN'); ws.close(1008, 'invalid message'); return }
      const claim = room.claim(ws, message)
      if (claim.error) { errorMessage(ws, claim.error[0], claim.error[1]); ws.close(1008, claim.error[1]); return }
      handshake = true
      clearTimeout(timer)
      return
    }
    if (!room) return
    if (message.type === 'pose' && ws.role !== 'spectator') room.pose(ws, message)
    else if (message.type === 'start_room') room.start(ws)
    else if (message.type === 'configure_room') room.configure(ws, message)
    else if (message.type === 'chat' && ws.role !== 'spectator') {
      const now = Date.now()
      if (now - (ws.lastChatAt || 0) < 250) { errorMessage(ws, 'rate_limited', 'CHAT RATE EXCEEDED'); return }
      ws.lastChatAt = now
      room.chat(ws, message)
    }
    else if (message.type === 'voice_signal' && ws.role !== 'spectator') room.voiceSignal(ws, message)
    else if (message.type === 'ping' && safeInt(message.t)) send(ws, { type: 'pong', marker: MARKER, t: message.t })
    else if (message.type === 'leave') ws.close(1000, 'left room')
    else if (message.type !== 'pose') errorMessage(ws, 'invalid_message', 'UNKNOWN MESSAGE')
  })
  ws.on('close', () => { clearTimeout(timer); room?.release(ws) })
  ws.on('error', () => { clearTimeout(timer); room?.release(ws) })
})

setInterval(() => {
  for (const ws of websocketServer.clients) {
    if (!ws.alive) { ws.terminate(); continue }
    ws.alive = false
    ws.ping()
  }
}, 15_000).unref()
setInterval(() => {
  const now = Date.now()
  for (const [code, room] of rooms) {
    room.tick(now)
    if (room.connectedSeats() === 0 && room.connectedSpectators() === 0 && now - room.lastActivity > ROOM_IDLE_MS) rooms.delete(code)
  }
}, TICK_MS).unref()

httpServer.listen(PORT, HOST, () => console.log(JSON.stringify({ status: 'listening', marker: MARKER, host: HOST, port: httpServer.address().port })))
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {
  for (const room of rooms.values()) {
    for (const seat of room.seats) seat.socket?.close(1012, 'server restart')
    for (const ws of room.spectators) ws.close(1012, 'server restart')
  }
  httpServer.close(() => process.exit(0))
  setTimeout(() => process.exit(1), 3000).unref()
})

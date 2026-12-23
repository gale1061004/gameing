import { randomUUID } from 'node:crypto'
import { WebSocketServer, WebSocket } from 'ws'

export const MULTIPLAYER_PROTOCOL = 'riftforge-fps-v2'
const MAX_PLAYERS = 16
const TICK_MS = 50
const MAX_MESSAGE_BYTES = 8 * 1024
const START_ZONE_RADIUS = 112
const MIN_ZONE_RADIUS = 18
const ZONE_DURATION_MS = 240_000
const NORMAL_SPEED = 9
const VEHICLE_SPEED = 28
const FIRE_COOLDOWN_MS = 100
// Open asphalt positions around the central port lanes, clear of container stacks and cranes.
const PORT_SPAWNS = [
  { x: -8, y: 1.2, z: 18, yaw: 0 }, { x: 8, y: 1.2, z: 18, yaw: 0 },
  { x: -8, y: 1.2, z: 28, yaw: 0 }, { x: 8, y: 1.2, z: 28, yaw: 0 },
  { x: -28, y: 1.2, z: 8, yaw: Math.PI / 2 }, { x: -28, y: 1.2, z: -8, yaw: Math.PI / 2 },
  { x: 28, y: 1.2, z: 8, yaw: -Math.PI / 2 }, { x: 28, y: 1.2, z: -8, yaw: -Math.PI / 2 },
  { x: -8, y: 1.2, z: -28, yaw: Math.PI }, { x: 8, y: 1.2, z: -28, yaw: Math.PI },
  { x: -42, y: 1.2, z: 18, yaw: 0 }, { x: 42, y: 1.2, z: 18, yaw: Math.PI },
  { x: -42, y: 1.2, z: -18, yaw: 0 }, { x: 42, y: 1.2, z: -18, yaw: Math.PI },
  { x: -18, y: 1.2, z: 42, yaw: Math.PI }, { x: 18, y: 1.2, z: 42, yaw: Math.PI },
]
const rooms = new Map()

function safeText(value, max = 24) { return typeof value === 'string' ? value.trim().slice(0, max) : '' }
function number(value, fallback = 0) { return typeof value === 'number' && Number.isFinite(value) ? value : fallback }
function roomCode(value) {
  const code = safeText(value, 12).toUpperCase().replace(/[^A-Z0-9-]/g, '')
  return code || 'PUBLIC'
}
function makeRoom(code) {
  const room = { code, players: new Map(), revision: 0, createdAt: Date.now(), zone: { cx: 0, cz: 0, radius: START_ZONE_RADIUS, startedAt: Date.now() }, killLog: [], dirty: false, lastZoneBroadcastAt: 0 }
  rooms.set(code, room)
  return room
}
function aliveList(room) {
  return [...room.players.values()].filter(player => player.alive).map(player => ({ id: player.id, name: player.name, team: player.team, health: player.health, inVehicle: player.inVehicle }))
}
function deadList(room) {
  return [...room.players.values()].filter(player => !player.alive).map(player => ({ id: player.id, name: player.name, team: player.team }))
}
function snapshot(room) {
  return {
    type: 'snapshot',
    protocol: MULTIPLAYER_PROTOCOL,
    room: room.code,
    revision: room.revision,
    safeZone: room.zone,
    alivePlayers: aliveList(room),
    deadPlayers: deadList(room),
    killLog: room.killLog.slice(-30),
    players: [...room.players.values()].map(({ socket, lastAt, lastFireAt, lastZoneAt, ...player }) => player),
  }
}
function send(socket, payload) { if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(payload)) }
function broadcast(room) {
  const value = snapshot(room)
  for (const player of room.players.values()) send(player.socket, value)
  room.dirty = false
}
function chooseSpawn(room) {
  const occupied = [...room.players.values()]
  return PORT_SPAWNS.find(candidate => occupied.every(player => Math.hypot(player.x - candidate.x, player.z - candidate.z) >= 5)) ?? PORT_SPAWNS[occupied.length % PORT_SPAWNS.length]
}
function remove(socket) {
  const room = socket.riftRoom
  if (!room) return
  room.players.delete(socket.riftPlayerId)
  socket.riftRoom = undefined
  room.revision += 1
  room.dirty = true
  broadcast(room)
  if (!room.players.size && room.code !== 'PUBLIC') rooms.delete(room.code)
}
function applyPose(player, next) {
  const dt = Math.min(.2, Math.max(.01, (Date.now() - player.lastAt) / 1000))
  const maxDistance = (player.inVehicle ? VEHICLE_SPEED : NORMAL_SPEED) * dt + .75
  const dx = next.x - player.x
  const dz = next.z - player.z
  const distance = Math.hypot(dx, dz)
  if (distance > maxDistance) {
    const k = maxDistance / distance
    player.x += dx * k
    player.z += dz * k
  } else {
    player.x = Math.max(-120, Math.min(120, next.x))
    player.z = Math.max(-120, Math.min(120, next.z))
  }
  // The port is a flat ground map: reject flying/underground poses from bad client frames.
  player.y = 1.2
  player.yaw = Math.max(-Math.PI * 8, Math.min(Math.PI * 8, next.yaw))
  player.lastAt = Date.now()
}
function kill(room, victim, by = '안전구역') {
  if (!victim.alive) return
  victim.alive = false
  victim.health = 0
  victim.inVehicle = false
  victim.vehicleId = null
  room.killLog.push({ id: randomUUID(), victim: victim.name, victimId: victim.id, by, at: Date.now() })
  room.killLog = room.killLog.slice(-30)
  room.revision += 1
  room.dirty = true
}
function updateZone(room, now) {
  const elapsed = Math.max(0, now - room.zone.startedAt)
  const progress = Math.min(1, elapsed / ZONE_DURATION_MS)
  room.zone.radius = START_ZONE_RADIUS + (MIN_ZONE_RADIUS - START_ZONE_RADIUS) * progress
  for (const player of room.players.values()) {
    if (!player.alive) continue
    const outside = Math.hypot(player.x - room.zone.cx, player.z - room.zone.cz) > room.zone.radius
    if (outside && now - player.lastZoneAt >= 1000) {
      player.health = Math.max(0, player.health - 8)
      player.lastZoneAt = now
      room.dirty = true
      if (player.health <= 0) kill(room, player)
    }
  }
}
function handleMessage(socket, raw) {
  if (Buffer.byteLength(raw) > MAX_MESSAGE_BYTES) return send(socket, { type: 'error', error: 'message_too_large' })
  let message
  try { message = JSON.parse(raw) } catch { return send(socket, { type: 'error', error: 'invalid_json' }) }
  if (!message || typeof message !== 'object' || typeof message.type !== 'string') return send(socket, { type: 'error', error: 'invalid_message' })
  if (message.type === 'join') {
    if (socket.riftRoom) return send(socket, { type: 'error', error: 'already_joined' })
    const code = roomCode(message.room)
    const room = rooms.get(code) ?? makeRoom(code)
    if (room.players.size >= MAX_PLAYERS) return send(socket, { type: 'error', error: 'room_full' })
    const playerId = randomUUID()
    const spawn = chooseSpawn(room)
    const player = { id: playerId, name: safeText(message.name) || `OP-${playerId.slice(0, 4).toUpperCase()}`, team: room.players.size % 2 === 0 ? 'alpha' : 'bravo', x: spawn.x, y: spawn.y, z: spawn.z, yaw: 0, health: 100, alive: true, inVehicle: false, vehicleId: null, score: 0, lastAt: Date.now(), lastFireAt: 0, lastZoneAt: Date.now(), socket }
    room.players.set(playerId, player)
    socket.riftRoom = room
    socket.riftPlayerId = playerId
    room.revision += 1
    room.dirty = true
    send(socket, { type: 'welcome', protocol: MULTIPLAYER_PROTOCOL, playerId, room: room.code, maxPlayers: MAX_PLAYERS, snapshot: snapshot(room) })
    broadcast(room)
    return
  }
  const room = socket.riftRoom
  const player = room?.players.get(socket.riftPlayerId)
  if (!room || !player) return send(socket, { type: 'error', error: 'join_required' })
  if (message.type === 'pose' || message.type === 'input') {
    if (player.alive) applyPose(player, { x: number(message.x, player.x), y: number(message.y, player.y), z: number(message.z, player.z), yaw: number(message.yaw, player.yaw) })
    room.revision += 1
    room.dirty = true
    return
  }
  if (message.type === 'vehicle-enter') {
    if (!player.alive) return send(socket, { type: 'error', error: 'player_dead' })
    player.inVehicle = true
    player.vehicleId = safeText(message.vehicleId, 40) || 'equipped-vehicle'
    room.revision += 1
    room.dirty = true
    return
  }
  if (message.type === 'vehicle-input') {
    if (!player.alive || !player.inVehicle) return send(socket, { type: 'error', error: 'vehicle_required' })
    const throttle = Math.max(-1, Math.min(1, number(message.throttle)))
    const steer = Math.max(-1, Math.min(1, number(message.steer)))
    const dt = .05
    player.yaw += steer * 1.8 * dt
    applyPose(player, { x: player.x - Math.sin(player.yaw) * throttle * VEHICLE_SPEED * dt, y: player.y, z: player.z - Math.cos(player.yaw) * throttle * VEHICLE_SPEED * dt, yaw: player.yaw })
    room.revision += 1
    room.dirty = true
    return
  }
  if (message.type === 'vehicle-exit') {
    player.inVehicle = false
    player.vehicleId = null
    room.revision += 1
    room.dirty = true
    return
  }
  if (message.type === 'fire') {
    const now = Date.now()
    if (!player.alive || now - player.lastFireAt < FIRE_COOLDOWN_MS) return
    player.lastFireAt = now
    const target = safeText(message.target, 64)
    const targetPlayer = room.players.get(target)
    if (!targetPlayer || !targetPlayer.alive || targetPlayer.id === player.id) return
    const distance = Math.hypot(targetPlayer.x - player.x, targetPlayer.z - player.z)
    if (distance > 130) return
    targetPlayer.health = Math.max(0, targetPlayer.health - 25)
    if (targetPlayer.health <= 0) { player.score += 1; kill(room, targetPlayer, player.name) }
    room.revision += 1
    room.dirty = true
    return
  }
  send(socket, { type: 'error', error: 'unknown_message' })
}

export function createMultiplayerServer(httpServer, { path = '/ws' } = {}) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES })
  httpServer.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`)
    if (url.pathname !== path) { socket.destroy(); return }
    wss.handleUpgrade(request, socket, head, client => wss.emit('connection', client, request))
  })
  wss.on('connection', socket => {
    socket.on('message', data => handleMessage(socket, data.toString()))
    socket.on('close', () => remove(socket))
    socket.on('error', () => remove(socket))
    socket.on('pong', () => { socket.isAlive = true })
    socket.isAlive = true
  })
  const timer = setInterval(() => {
    const now = Date.now()
    for (const socket of wss.clients) {
      if (!socket.isAlive) { socket.terminate(); continue }
      socket.isAlive = false
      socket.ping()
    }
    for (const room of rooms.values()) {
      if (!room.players.size) continue
      updateZone(room, now)
      // Keep the 20 Hz simulation tick, but only serialize/send snapshots when
      // state changed. Idle rooms no longer create O(players) traffic every tick.
      if (now - room.lastZoneBroadcastAt >= 1000) {
        room.lastZoneBroadcastAt = now
        room.dirty = true
      }
      if (room.dirty) {
        room.revision += 1
        broadcast(room)
      }
    }
  }, TICK_MS)
  timer.unref?.()
  return {
    wss,
    rooms,
    protocol: MULTIPLAYER_PROTOCOL,
    stats: () => ({
      activeRooms: [...rooms.values()].filter(room => room.players.size > 0).length,
      connectedPlayers: [...rooms.values()].reduce((sum, room) => sum + room.players.size, 0),
      maxPlayers: MAX_PLAYERS,
      tickMs: TICK_MS,
      broadcastMode: 'dirty-state-plus-1s-zone-heartbeat',
    }),
  }
}

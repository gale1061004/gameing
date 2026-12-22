export const BUILD = 'iron-rift-mp-v1'
export const MAX_MESSAGE_BYTES = 8192
export const MAX_ROOM_LENGTH = 8
export const MAX_NAME_LENGTH = 18

export const SEATS = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'p9', 'p10', 'p11', 'p12', 'p13', 'p14', 'p15', 'p16'] as const
export type Seat = (typeof SEATS)[number]
export type Role = Seat | 'spectator'
export type Phase = 'waiting' | 'countdown' | 'live' | 'ended'
export type TeamMode = 'free_for_all' | 'duo' | 'squad'
export type MapPreset = 'kestrel_wide' | 'ai_industrial' | 'ai_quarry'
export type GameMode = 'deathmatch' | 'team_deathmatch' | 'onslaught'
export type RoomConfig = { gameMode: GameMode; teamMode: TeamMode; mapPreset: MapPreset; seed: number }
export const CHARACTERS = ['operator', 'breacher', 'sentinel', 'rift_scout'] as const
export type CharacterId = (typeof CHARACTERS)[number]
export const VEHICLE_TYPES = ['ranger', 'buggy', 'hauler'] as const
export type VehicleType = (typeof VEHICLE_TYPES)[number]
export const VEHICLE_SKINS = ['ember', 'ice', 'hazard'] as const
export type VehicleSkin = (typeof VEHICLE_SKINS)[number]

export type PlayerPose = {
  id: string
  seat: Seat
  name: string
  x: number
  y: number
  z: number
  yaw: number
  vx: number
  vz: number
  seq: number
  vehicle: boolean
  character: CharacterId
  vehicleType: VehicleType
  vehicleSkin: VehicleSkin
}

export type RoomState = {
  code: string
  maxPlayers: number
  connectedSeats: number
  spectators: number
  phase: Phase
  revision: number
  matchTimerMs: number
  hostSeat: Seat
  config: RoomConfig
  players: PlayerPose[]
}

export type HelloMessage = {
  type: 'hello'
  marker: string
  room?: string
  displayName?: string
  spectator?: boolean
  resumeToken?: string
  character?: CharacterId
  vehicleType?: VehicleType
  vehicleSkin?: VehicleSkin
}

export type PoseMessage = {
  type: 'pose'
  marker: string
  room: string
  seq: number
  x: number
  y: number
  z: number
  yaw: number
  vx: number
  vz: number
  vehicle: boolean
  character?: CharacterId
  vehicleType?: VehicleType
  vehicleSkin?: VehicleSkin
}

export type PingMessage = { type: 'ping'; marker: string; t: number }
export type LeaveMessage = { type: 'leave'; marker: string; room: string }
export type ChatSendMessage = { type: 'chat'; marker: string; room: string; text: string }
export type VoiceSignalKind = 'offer' | 'answer' | 'candidate'
export type VoiceSignalMessage = { type: 'voice_signal'; marker: string; room: string; to: Seat; kind: VoiceSignalKind; data: string }
export type StartRoomMessage = { type: 'start_room'; marker: string; room: string }
export type ConfigureRoomMessage = { type: 'configure_room'; marker: string; room: string; gameMode: GameMode; teamMode: TeamMode; mapPreset: MapPreset; seed: number }
export type ClientMessage = HelloMessage | PoseMessage | PingMessage | LeaveMessage | ChatSendMessage | VoiceSignalMessage | StartRoomMessage | ConfigureRoomMessage

export type WelcomeMessage = {
  type: 'welcome'
  marker: string
  room: RoomState
  role: Role
  resumeToken: string
}
export type RoomMessage = { type: 'room'; marker: string; room: RoomState }
export type PlayerJoinedMessage = { type: 'player_joined'; marker: string; room: string; player: PlayerPose }
export type PlayerLeftMessage = { type: 'player_left'; marker: string; room: string; playerId: string; seat: Seat }
export type SnapshotMessage = { type: 'snapshot'; marker: string; room: RoomState }
export type PongMessage = { type: 'pong'; marker: string; t: number }
export type ChatEvent = { type: 'chat'; marker: string; room: string; from: Seat; name: string; text: string; t: number }
export type VoiceSignalEvent = { type: 'voice_signal'; marker: string; room: string; from: Seat; kind: VoiceSignalKind; data: string }
export type ErrorCode = 'invalid_message' | 'incompatible_build' | 'room_full' | 'room_not_found' | 'resume_expired' | 'rate_limited' | 'server_busy'
export type ErrorMessage = { type: 'error'; marker: string; code: ErrorCode; message: string }
export type ServerMessage = WelcomeMessage | RoomMessage | PlayerJoinedMessage | PlayerLeftMessage | SnapshotMessage | PongMessage | ChatEvent | VoiceSignalEvent | ErrorMessage

const TYPES = new Set(['hello', 'pose', 'ping', 'leave', 'chat', 'voice_signal', 'start_room', 'configure_room'])
const SERVER_TYPES = new Set(['welcome', 'room', 'player_joined', 'player_left', 'snapshot', 'pong', 'chat', 'voice_signal', 'error'])
const ROOM_RE = /^[A-Z0-9]{4,8}$/
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const isSafeInt = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0
const isSeat = (value: unknown): value is Seat => SEATS.includes(value as Seat)

export function sanitizeRoom(value: string | null | undefined): string {
  return String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, MAX_ROOM_LENGTH)
}

export function validRoom(value: string): boolean {
  return ROOM_RE.test(value)
}

export function generateRoom(random: () => number = Math.random): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let room = ''
  for (let i = 0; i < 6; i += 1) room += alphabet[Math.floor(random() * alphabet.length)]
  return room
}

export function sanitizeDisplayName(value: string | null | undefined): string {
  const name = String(value ?? '').trim().replace(/[^\p{L}\p{N}_ -]/gu, '').slice(0, MAX_NAME_LENGTH)
  return name || 'RIFT RUNNER'
}

export function encode(message: ClientMessage | ServerMessage): string {
  return JSON.stringify(message)
}

export function parseClientMessage(text: string): ClientMessage | null {
  if (new TextEncoder().encode(text).length > MAX_MESSAGE_BYTES) return null
  let value: unknown
  try { value = JSON.parse(text) } catch { return null }
  if (!isRecord(value) || typeof value.type !== 'string' || !TYPES.has(value.type) || value.marker !== BUILD) return null
  if (value.type === 'hello') {
    if (value.room !== undefined && (typeof value.room !== 'string' || !validRoom(value.room))) return null
    if (value.displayName !== undefined && typeof value.displayName !== 'string') return null
    if (value.resumeToken !== undefined && typeof value.resumeToken !== 'string') return null
    if (value.character !== undefined && !CHARACTERS.includes(value.character as CharacterId)) return null
    if (value.vehicleType !== undefined && !VEHICLE_TYPES.includes(value.vehicleType as VehicleType)) return null
    if (value.vehicleSkin !== undefined && !VEHICLE_SKINS.includes(value.vehicleSkin as VehicleSkin)) return null
    return value as HelloMessage
  }
  if (value.type === 'ping') return isSafeInt(value.t) ? (value as PingMessage) : null
  if (value.type === 'leave') return typeof value.room === 'string' && validRoom(value.room) ? (value as LeaveMessage) : null
  if (value.type === 'chat') return typeof value.room === 'string' && validRoom(value.room) && typeof value.text === 'string' && value.text.trim().length > 0 && value.text.length <= 240
    ? value as ChatSendMessage
    : null
  if (value.type === 'voice_signal') return typeof value.room === 'string' && validRoom(value.room) && isSeat(value.to)
    && ['offer', 'answer', 'candidate'].includes(String(value.kind)) && typeof value.data === 'string' && value.data.length <= 12000
    ? value as VoiceSignalMessage
    : null
  if (value.type === 'start_room') return typeof value.room === 'string' && validRoom(value.room) ? value as StartRoomMessage : null
  if (value.type === 'configure_room') return typeof value.room === 'string' && validRoom(value.room)
    && ['deathmatch', 'team_deathmatch', 'onslaught'].includes(String(value.gameMode))
    && ['free_for_all', 'duo', 'squad'].includes(String(value.teamMode))
    && ['kestrel_wide', 'ai_industrial', 'ai_quarry'].includes(String(value.mapPreset))
    && isSafeInt(value.seed) ? value as ConfigureRoomMessage : null
  return isSafeInt(value.seq) && typeof value.room === 'string' && validRoom(value.room)
    && [value.x, value.y, value.z, value.yaw, value.vx, value.vz].every(isFiniteNumber)
    ? (value as PoseMessage)
    : null
}

export function parseServerMessage(text: string, roomCode = '', lastRevision = 0): ServerMessage | null {
  if (new TextEncoder().encode(text).length > MAX_MESSAGE_BYTES) return null
  let value: unknown
  try { value = JSON.parse(text) } catch { return null }
  if (!isRecord(value) || typeof value.type !== 'string' || !SERVER_TYPES.has(value.type) || value.marker !== BUILD) return null
  if (value.type === 'pong') return isSafeInt(value.t) ? value as PongMessage : null
  if (value.type === 'error') return typeof value.code === 'string' && typeof value.message === 'string' ? value as ErrorMessage : null
  if (value.type === 'chat') return value.room === roomCode && isSeat(value.from) && typeof value.name === 'string' && typeof value.text === 'string' && value.text.length <= 240 && isSafeInt(value.t)
    ? value as ChatEvent
    : null
  if (value.type === 'voice_signal') return value.room === roomCode && isSeat(value.from) && ['offer', 'answer', 'candidate'].includes(String(value.kind)) && typeof value.data === 'string'
    ? value as VoiceSignalEvent
    : null
  if (value.type === 'welcome') return validRoomState(value.room, roomCode, 0) && (isSeat(value.role) || value.role === 'spectator') && typeof value.resumeToken === 'string'
    ? value as WelcomeMessage
    : null
  if (value.type === 'player_joined') return value.room === roomCode && validPlayer(value.player) ? value as PlayerJoinedMessage : null
  if (value.type === 'player_left') return value.room === roomCode && isSeat(value.seat) && typeof value.playerId === 'string' ? value as PlayerLeftMessage : null
  if (value.type === 'room' || value.type === 'snapshot') {
    return validRoomState(value.room, roomCode, lastRevision) ? value as RoomMessage | SnapshotMessage : null
  }
  return null
}

function validPlayer(value: unknown): value is PlayerPose {
  if (!isRecord(value)) return false
  return typeof value.id === 'string' && value.id.length <= 64 && isSeat(value.seat) && typeof value.name === 'string'
    && value.name.length <= MAX_NAME_LENGTH && [value.x, value.y, value.z, value.yaw, value.vx, value.vz].every(isFiniteNumber) && isSafeInt(value.seq)
    && (value.vehicle === undefined || typeof value.vehicle === 'boolean')
    && (value.character === undefined || CHARACTERS.includes(value.character as CharacterId))
    && (value.vehicleType === undefined || VEHICLE_TYPES.includes(value.vehicleType as VehicleType))
    && (value.vehicleSkin === undefined || VEHICLE_SKINS.includes(value.vehicleSkin as VehicleSkin))
}

function validRoomState(value: unknown, roomCode: string, lastRevision: number): value is RoomState {
  if (!isRecord(value) || !validRoom(String(value.code)) || (roomCode && value.code !== roomCode)) return false
  // Keep the client compatible while Render rolls out the matching authoritative server.
  if (!isSeat(value.hostSeat)) value.hostSeat = 'p1'
  if (!isRecord(value.config)) value.config = { gameMode: 'deathmatch', teamMode: 'free_for_all', mapPreset: 'kestrel_wide', seed: 0 }
  else if (!['deathmatch', 'team_deathmatch', 'onslaught'].includes(String(value.config.gameMode))) value.config.gameMode = 'deathmatch'
  if (!isSafeInt(value.maxPlayers) || value.maxPlayers < 1 || value.maxPlayers > SEATS.length) return false
  if (!isSafeInt(value.connectedSeats) || value.connectedSeats > value.maxPlayers || !isSafeInt(value.spectators) || value.spectators > 8) return false
  if (!['waiting', 'countdown', 'live', 'ended'].includes(String(value.phase))) return false
  if (!isSafeInt(value.revision) || value.revision < lastRevision || !isSafeInt(value.matchTimerMs) || !isSeat(value.hostSeat)) return false
  if (!isRecord(value.config) || !['deathmatch', 'team_deathmatch', 'onslaught'].includes(String(value.config.gameMode)) || !['free_for_all', 'duo', 'squad'].includes(String(value.config.teamMode)) || !['kestrel_wide', 'ai_industrial', 'ai_quarry'].includes(String(value.config.mapPreset)) || !isSafeInt(value.config.seed)) return false
  return Array.isArray(value.players) && value.players.length <= value.maxPlayers && value.players.every(validPlayer)
}

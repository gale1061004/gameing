import { bootstrapUrl, Connection, type ConnectionState } from './connection'
import {
  BUILD, parseServerMessage, type CharacterId, type ChatEvent, type ConfigureRoomMessage, type GameMode, type MapPreset, type PoseMessage, type Role, type RoomState, type TeamMode, type VehicleSkin, type VehicleType, type VoiceSignalEvent, type VoiceSignalKind,
} from './protocol'

export type MultiplayerStatus = ConnectionState | 'connected'
export type LocalPose = Omit<PoseMessage, 'type' | 'marker' | 'room' | 'seq'>
export type MultiplayerProfile = { character: CharacterId; vehicleType: VehicleType; vehicleSkin: VehicleSkin }
export type SessionHooks = {
  status?(status: MultiplayerStatus, detail: string): void
  room?(room: RoomState | null, role: Role | null): void
  chat?(message: ChatEvent): void
  voiceSignal?(message: VoiceSignalEvent): void
}

const RESUME_PREFIX = 'ironrift.resume.'
const POSE_INTERVAL = 1 / 20
const PING_INTERVAL = 5
const DEFAULT_PROFILE: MultiplayerProfile = { character: 'operator', vehicleType: 'ranger', vehicleSkin: 'ember' }

export class MultiplayerSession {
  readonly connection: Connection
  room: RoomState | null = null
  role: Role | null = null
  latencyMs = 0
  private readonly hooks: SessionHooks
  private roomCode = ''
  private resumeToken = ''
  private displayName = 'RIFT RUNNER'
  private poseSeq = 0
  private poseElapsed = 0
  private pingElapsed = 0
  private revision = 0
  private bootstrap = ''
  private lastDetail = 'OFFLINE NETWORK'
  private profile: MultiplayerProfile = { ...DEFAULT_PROFILE }

  constructor(hooks: SessionHooks = {}) {
    this.hooks = hooks
    this.connection = new Connection({
      state: state => this.handleConnectionState(state),
      text: text => this.handleText(text),
      lost: (_code, wasOpen) => {
        if (wasOpen) this.setStatus('retry', 'RECONNECTING TO RIFT...')
      },
    })
  }

  create(displayName = 'RIFT RUNNER', profile = this.profile): void {
    this.connect('', displayName, false, profile)
  }

  join(code: string, displayName = 'RIFT RUNNER', spectator = false, profile = this.profile): void {
    const room = code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)
    if (room.length < 4) {
      this.setStatus('unavailable', 'ROOM CODE NEEDS 4–8 CHARACTERS')
      return
    }
    this.connect(room, displayName, spectator, profile)
  }

  setProfile(profile: MultiplayerProfile): void { this.profile = { ...profile } }

  leave(): void {
    if (this.connection.state === 'open' && this.roomCode) {
      this.connection.send({ type: 'leave', marker: BUILD, room: this.roomCode })
    }
    this.connection.stop()
    this.room = null
    this.role = null
    this.roomCode = ''
    this.resumeToken = ''
    this.revision = 0
    this.hooks.room?.(null, null)
  }

  tick(seconds: number, pose?: LocalPose): void {
    this.connection.poll(seconds)
    if (this.connection.state !== 'open' || !this.room || !this.roomCode) return
    this.pingElapsed += seconds
    if (this.pingElapsed >= PING_INTERVAL) {
      this.pingElapsed = 0
      this.connection.send({ type: 'ping', marker: BUILD, t: Date.now() })
    }
    if (!pose || this.role === 'spectator') return
    this.poseElapsed += seconds
    if (this.poseElapsed < POSE_INTERVAL) return
    this.poseElapsed = 0
    this.poseSeq += 1
    this.connection.send({ type: 'pose', marker: BUILD, room: this.roomCode, seq: this.poseSeq, ...pose })
  }

  copyInvite(): Promise<boolean> {
    if (!this.roomCode) return Promise.resolve(false)
    const url = new URL(window.location.href)
    url.hash = `room=${this.roomCode}`
    return navigator.clipboard?.writeText(url.href).then(() => true).catch(() => false) ?? Promise.resolve(false)
  }

  sendChat(text: string): boolean {
    const clean = text.trim().slice(0, 240)
    if (!clean || !this.connected || !this.roomCode || this.role === 'spectator') return false
    this.connection.send({ type: 'chat', marker: BUILD, room: this.roomCode, text: clean })
    return true
  }

  sendVoiceSignal(to: VoiceSignalEvent['from'], kind: VoiceSignalKind, data: string): boolean {
    if (!this.connected || !this.roomCode || this.role === 'spectator' || to === this.role) return false
    this.connection.send({ type: 'voice_signal', marker: BUILD, room: this.roomCode, to, kind, data })
    return true
  }

  startRoom(): boolean {
    if (!this.connected || !this.roomCode || this.role !== 'p1') return false
    this.connection.send({ type: 'start_room', marker: BUILD, room: this.roomCode })
    return true
  }

  configureRoom(gameMode: GameMode, teamMode: TeamMode, mapPreset: MapPreset, seed = Math.floor(Math.random() * 0x7fffffff)): boolean {
    if (!this.connected || !this.roomCode || this.role !== 'p1') return false
    const message: ConfigureRoomMessage = { type: 'configure_room', marker: BUILD, room: this.roomCode, gameMode, teamMode, mapPreset, seed }
    this.connection.send(message)
    return true
  }

  get code(): string { return this.roomCode }
  get detail(): string { return this.lastDetail }
  get connected(): boolean { return this.connection.state === 'open' && !!this.room }

  private connect(room: string, displayName: string, spectator: boolean, profile: MultiplayerProfile): void {
    this.leave()
    this.displayName = displayName.trim().slice(0, 18) || 'RIFT RUNNER'
    this.profile = { ...profile }
    this.roomCode = room
    this.resumeToken = room ? this.readResume(room) : ''
    this.bootstrap = bootstrapUrl(window.location.href)
    this.connection.discover(this.bootstrap, {
      room: room || undefined,
      displayName: this.displayName,
      spectator,
      resumeToken: this.resumeToken || undefined,
      character: this.profile.character,
      vehicleType: this.profile.vehicleType,
      vehicleSkin: this.profile.vehicleSkin,
    })
  }

  private handleConnectionState(state: ConnectionState): void {
    if (state === 'discovering') this.setStatus(state, 'DISCOVERING RIFT SERVER...')
    else if (state === 'connecting') this.setStatus(state, 'OPENING SECURE SESSION...')
    else if (state === 'open') this.setStatus(state, 'SYNCING ROOM...')
    else if (state === 'retry') this.setStatus(state, 'RECONNECTING...')
    else if (state === 'unavailable') this.setStatus(state, 'SERVER UNAVAILABLE · START server/authoritative_server.mjs')
    else if (state === 'stopped') this.setStatus(state, 'OFFLINE NETWORK')
  }

  private handleText(text: string): void {
    const message = parseServerMessage(text, this.roomCode, this.revision)
    if (!message) {
      this.setStatus('unavailable', 'INVALID SERVER MESSAGE')
      return
    }
    if (message.type === 'pong') {
      this.latencyMs = Math.max(0, Date.now() - message.t)
      return
    }
    if (message.type === 'error') {
      this.setStatus('unavailable', message.message)
      return
    }
    if (message.type === 'chat') {
      this.hooks.chat?.(message)
      return
    }
    if (message.type === 'voice_signal') {
      this.hooks.voiceSignal?.(message)
      return
    }
    if (message.type === 'welcome') {
      this.roomCode = message.room.code
      this.room = message.room
      this.role = message.role
      this.resumeToken = message.resumeToken
      this.revision = message.room.revision
      this.connection.updateResumeToken(this.resumeToken)
      this.writeResume(this.roomCode, this.resumeToken)
      this.setStatus('connected', `${message.role.toUpperCase()} · ROOM ${this.roomCode}`)
      this.hooks.room?.(this.room, this.role)
      return
    }
    if (message.type === 'room' || message.type === 'snapshot') {
      this.room = message.room
      this.revision = message.room.revision
      this.setStatus('connected', `${message.room.phase.toUpperCase()} · ${message.room.connectedSeats}/${message.room.maxPlayers} SEATS`)
      this.hooks.room?.(this.room, this.role)
    }
  }

  private setStatus(status: MultiplayerStatus, detail: string): void {
    this.lastDetail = detail
    this.hooks.status?.(status, detail)
  }

  private readResume(room: string): string {
    try { return sessionStorage.getItem(`${RESUME_PREFIX}${room}`) ?? '' } catch { return '' }
  }

  private writeResume(room: string, token: string): void {
    if (!token) return
    try { sessionStorage.setItem(`${RESUME_PREFIX}${room}`, token) } catch { /* storage can be disabled */ }
  }
}

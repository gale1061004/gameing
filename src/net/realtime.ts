export type NetworkPlayer = { id: string; name: string; team: 'alpha' | 'bravo'; x: number; y: number; z: number; yaw: number; health: number; alive: boolean; inVehicle: boolean; vehicleId: string | null; score: number }
export type NetworkSnapshot = { type: 'snapshot'; protocol: string; room: string; revision: number; players: NetworkPlayer[]; safeZone: { cx: number; cz: number; radius: number; startedAt: number }; alivePlayers: Array<{ id: string; name: string; team: 'alpha' | 'bravo'; health: number; inVehicle: boolean }>; deadPlayers: Array<{ id: string; name: string; team: 'alpha' | 'bravo' }>; killLog: Array<{ id: string; victim: string; victimId: string; by: string; at: number }> }

type Hooks = { snapshot(value: NetworkSnapshot): void; status(value: string): void; spawn?(value: { x: number; y: number; z: number; yaw: number }): void }

export class RealtimeClient {
  private socket?: WebSocket
  private lastSend = 0
  private closed = false
  private playerId = ''

  constructor(private readonly hooks: Hooks) {}

  connect(room = 'PUBLIC', name = 'PLAYER'): void {
    if (this.socket?.readyState === WebSocket.OPEN || this.socket?.readyState === WebSocket.CONNECTING) return
    this.closed = false
    const configured = (import.meta.env.VITE_MULTIPLAYER_URL as string | undefined)?.trim()
    const url = configured || `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws`
    try { this.socket = new WebSocket(url) } catch { this.hooks.status('멀티플레이 서버 주소를 확인하세요.'); return }
    this.socket.addEventListener('open', () => {
      this.hooks.status('작전 방에 연결되었습니다.')
      this.send({ type: 'join', room, name })
    })
    this.socket.addEventListener('message', event => {
      try {
        const message = JSON.parse(String(event.data)) as NetworkSnapshot | { type: string; error?: string; playerId?: string }
        if (message.type === 'welcome' && message.playerId) {
          this.playerId = message.playerId
          const own = (message as { snapshot?: NetworkSnapshot }).snapshot?.players.find(player => player.id === message.playerId)
          if (own) this.hooks.spawn?.({ x: own.x, y: own.y, z: own.z, yaw: own.yaw })
        }
        if (message.type === 'snapshot') this.hooks.snapshot({ ...(message as NetworkSnapshot), players: (message as NetworkSnapshot).players.filter(player => player.id !== this.playerId) })
        if (message.type === 'error') this.hooks.status(`멀티플레이 오류: ${message.error ?? 'unknown'}`)
      } catch { this.hooks.status('멀티플레이 패킷을 해석할 수 없습니다.') }
    })
    this.socket.addEventListener('close', () => { if (!this.closed) this.hooks.status('작전 방 연결이 끊겼습니다.') })
    this.socket.addEventListener('error', () => this.hooks.status('멀티플레이 서버에 연결할 수 없습니다.'))
  }

  sendPose(pose: { x: number; y: number; z: number; yaw: number }, now = performance.now()): void {
    if (now - this.lastSend < 50) return
    this.lastSend = now
    this.send({ type: 'pose', ...pose })
  }

  fire(target?: string): void { this.send({ type: 'fire', target }) }

  enterVehicle(vehicleId = 'equipped-vehicle'): void { this.send({ type: 'vehicle-enter', vehicleId }) }
  vehicleInput(throttle: number, steer: number): void { this.send({ type: 'vehicle-input', throttle, steer }) }
  exitVehicle(): void { this.send({ type: 'vehicle-exit' }) }

  close(): void {
    this.closed = true
    this.socket?.close()
    this.socket = undefined
  }

  private send(value: Record<string, unknown>): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(value))
  }
}

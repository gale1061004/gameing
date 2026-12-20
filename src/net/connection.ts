import { BUILD, encode, type CharacterId, type ClientMessage, type VehicleSkin, type VehicleType } from './protocol'

export type ConnectionState = 'stopped' | 'discovering' | 'connecting' | 'open' | 'retry' | 'unavailable'

export type ConnectionOptions = {
  room?: string
  displayName?: string
  spectator?: boolean
  resumeToken?: string
  character?: CharacterId
  vehicleType?: VehicleType
  vehicleSkin?: VehicleSkin
}

export type ConnectionHooks = {
  state(state: ConnectionState): void
  text(text: string): void
  lost(code: number, wasOpen: boolean): void
}

const MAX_BOOTSTRAP_BYTES = 4096
const DISCOVERY_TIMEOUT_MS = 8_000
const IDLE_TIMEOUT_SECONDS = 18
const ENDPOINT = /^(?:wss:\/\/|ws:\/\/)[^/@?#]+\/ws$/

export function bootstrapUrl(href: string): string {
  const page = new URL(href)
  page.search = ''
  page.hash = ''
  return new URL('multiplayer/bootstrap.json', page).href
}

export function validEndpoint(value: string): boolean {
  return ENDPOINT.test(value)
}

export class Connection {
  state: ConnectionState = 'stopped'
  endpoint = ''
  private socket?: WebSocket
  private generation = 0
  private idle = 0
  private retryDelay = 0.5
  private retryElapsed = 0
  private options: ConnectionOptions = {}
  private hooks: ConnectionHooks

  constructor(hooks: ConnectionHooks) {
    this.hooks = hooks
  }

  discover(url: string, options: ConnectionOptions): void {
    this.stop()
    this.options = { ...options }
    this.set('discovering')
    const generation = this.generation
    const abort = new AbortController()
    const timeout = window.setTimeout(() => abort.abort(), DISCOVERY_TIMEOUT_MS)
    void fetch(url, { cache: 'no-store', signal: abort.signal })
      .then(async response => {
        const text = await response.text()
        if (!response.ok || text.length > MAX_BOOTSTRAP_BYTES) return null
        try { return JSON.parse(text) as unknown } catch { return null }
      })
      .catch(() => null)
      .then(config => {
        window.clearTimeout(timeout)
        if (generation !== this.generation || this.state !== 'discovering') return
        const value = config as { version?: unknown; build?: unknown; signalingUrl?: unknown } | null
        if (!value || value.version !== 1 || value.build !== BUILD || typeof value.signalingUrl !== 'string' || !validEndpoint(value.signalingUrl)) {
          this.set('unavailable')
          return
        }
        const configured = new URL(value.signalingUrl)
        const page = new URL(window.location.href)
        const localServer = configured.hostname === '127.0.0.1' || configured.hostname === 'localhost'
        // The checked-in bootstrap is intentionally local for offline development. On a published
        // HTTPS build, prefer the same-origin reverse-proxied WSS endpoint instead of each user's
        // own loopback interface. A public server still needs to expose /ws at that origin.
        this.endpoint = localServer && page.hostname !== '127.0.0.1' && page.hostname !== 'localhost'
          ? `${page.protocol === 'https:' ? 'wss:' : 'ws:'}//${page.host}/ws`
          : configured.href
        this.open()
      })
  }

  poll(seconds: number): void {
    if (this.state === 'retry') {
      this.retryElapsed += seconds
      if (this.retryElapsed >= this.retryDelay) this.open()
      return
    }
    if (this.state !== 'open') return
    this.idle += seconds
    if (this.idle > IDLE_TIMEOUT_SECONDS) this.reconnect(4000)
  }

  confirmActivity(): void {
    this.idle = 0
  }

  send(message: ClientMessage): boolean {
    if (this.state !== 'open' || this.socket?.readyState !== WebSocket.OPEN) return false
    this.socket.send(encode(message))
    this.idle = 0
    return true
  }

  updateResumeToken(token: string): void {
    this.options.resumeToken = token
  }

  stop(): void {
    this.generation += 1
    this.close(1000)
    this.endpoint = ''
    this.idle = 0
    this.retryDelay = 0.5
    this.retryElapsed = 0
    this.set('stopped')
  }

  reconnect(code = 1000): void {
    if (this.state !== 'connecting' && this.state !== 'open') return
    const wasOpen = this.state === 'open'
    this.close(code)
    this.generation += 1
    this.retryElapsed = 0
    this.retryDelay = Math.min(5, this.retryDelay * 1.7)
    this.set('retry')
    this.hooks.lost(code, wasOpen)
  }

  private open(): void {
    if (!this.endpoint) {
      this.set('unavailable')
      return
    }
    const generation = this.generation
    let socket: WebSocket
    try {
      const url = new URL(this.endpoint)
      if (this.options.room) url.searchParams.set('room', this.options.room)
      if (this.options.resumeToken) url.searchParams.set('resume', this.options.resumeToken)
      if (this.options.spectator) url.searchParams.set('spectator', '1')
      socket = new WebSocket(url.href)
    } catch {
      this.set('unavailable')
      return
    }
    this.socket = socket
    this.set('connecting')
    socket.onopen = () => {
      if (generation !== this.generation) return
      this.retryDelay = 0.5
      this.idle = 0
      this.set('open')
      this.send({
        type: 'hello',
        marker: BUILD,
        room: this.options.room,
        displayName: this.options.displayName,
        spectator: this.options.spectator,
        resumeToken: this.options.resumeToken,
        character: this.options.character,
        vehicleType: this.options.vehicleType,
        vehicleSkin: this.options.vehicleSkin,
      })
    }
    socket.onmessage = event => {
      if (generation === this.generation && typeof event.data === 'string') {
        this.confirmActivity()
        this.hooks.text(event.data)
      }
    }
    socket.onerror = () => {
      if (generation === this.generation && this.state === 'connecting') this.reconnect(4000)
    }
    socket.onclose = event => {
      if (generation === this.generation) this.reconnect(event.code)
    }
  }

  private close(code: number): void {
    const socket = this.socket
    this.socket = undefined
    if (!socket) return
    socket.onopen = socket.onmessage = socket.onerror = socket.onclose = null
    if (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN) socket.close(code === 1000 || (code >= 3000 && code <= 4999) ? code : 1000)
  }

  private set(state: ConnectionState): void {
    this.state = state
    this.hooks.state(state)
  }
}

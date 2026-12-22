import { MultiplayerSession, type MultiplayerProfile, type MultiplayerStatus } from '../net/session'
import { CHARACTERS, sanitizeDisplayName, sanitizeRoom, VEHICLE_SKINS, VEHICLE_TYPES, type GameMode, type MapPreset, type Role, type RoomState, type TeamMode, type VehicleSkin, type VehicleType } from '../net/protocol'
import { loadVehiclePaint, saveVehiclePaint, type VehiclePaintData } from '../game/vehicle-paint'
import { AI_CATALOG, loadInventory, purchaseTestItem, type InventoryState } from '../game/inventory'
import { VehiclePreview } from './vehicle-preview'

const PROFILE_KEY = 'ironrift.multiplayer.profile'
const DEFAULT_PROFILE: MultiplayerProfile = { character: 'operator', vehicleType: 'ranger', vehicleSkin: 'ember' }

export class MultiplayerLobby {
  private readonly session: MultiplayerSession
  private readonly panel: HTMLElement
  private readonly statusEl: HTMLElement
  private readonly roomEl: HTMLElement
  private readonly seatsEl: HTMLElement
  private readonly detailEl: HTMLElement
  private readonly codeInput: HTMLInputElement
  private readonly nameInput: HTMLInputElement
  private readonly characterInput: HTMLSelectElement
  private readonly vehicleInput: HTMLSelectElement
  private readonly skinInput: HTMLSelectElement
  private readonly paintCanvas: HTMLCanvasElement
  private readonly paintColor: HTMLInputElement
  private readonly paintSize: HTMLInputElement
  private paintData: VehiclePaintData
  private inventory: InventoryState
  private readonly vehiclePreview: VehiclePreview
  private paintPointer = -1
  private visible = false

  constructor(session: MultiplayerSession) {
    this.session = session
    const root = document.getElementById('ui')!
    const trigger = document.createElement('button')
    trigger.className = 'btn multiplayer-trigger'
    trigger.innerHTML = '<span>ONLINE LOBBY</span><small>16 SEATS · LOADOUT · SPECTATE</small>'
    trigger.addEventListener('click', () => this.show())
    document.querySelector('.screen-title .menu')?.appendChild(trigger)

    this.panel = document.createElement('div')
    this.panel.className = 'screen mp-lobby panel-screen'
    this.panel.hidden = true
    this.panel.innerHTML = `
      <div class="mp-card panel-cut">
        <div class="mp-kicker">IRON RIFT // NETWORK GATE</div>
        <h2>ONLINE LOBBY</h2>
        <p class="mp-copy">대기실에서 닉네임과 전투 loadout을 고른 뒤 방을 만들거나 초대 코드로 참가하세요.</p>
        <label class="mp-field"><span>CALLSIGN</span><input class="mp-name" maxlength="18" value="RIFT RUNNER" autocomplete="nickname" /></label>
        <div class="mp-loadout">
          <label class="mp-field"><span>OPERATOR</span><select class="mp-character"><option value="operator">OPERATOR</option><option value="breacher">BREACHER</option><option value="sentinel">SENTINEL</option><option value="rift_scout">RIFT SCOUT · AI MODEL</option></select></label>
          <label class="mp-field"><span>VEHICLE</span><select class="mp-vehicle"><option value="ranger">RANGER</option><option value="buggy">BUGGY</option><option value="hauler">HAULER</option></select></label>
          <label class="mp-field"><span>SKIN</span><select class="mp-skin"><option value="ember">EMBER</option><option value="ice">ICE</option><option value="hazard">HAZARD</option></select></label>
        </div>
        <div class="mp-vehicle-preview"><canvas class="mp-vehicle-canvas"></canvas><span>3D LOADOUT PREVIEW · ROTATING</span></div>
        <div class="mp-paint">
          <div class="mp-paint-head"><span>VEHICLE PAINT // SIDE PANEL DECAL</span><small>LOCAL · MAX 120 STROKES</small></div>
          <canvas class="mp-paint-canvas" width="384" height="192"></canvas>
          <div class="mp-paint-tools"><label>COLOR <input class="mp-paint-color" type="color" value="#ff9a2e" /></label><label>BRUSH <input class="mp-paint-size" type="range" min="4" max="44" value="16" /></label><button class="mp-paint-clear btn" type="button">CLEAR</button><button class="mp-paint-save btn" type="button">APPLY PAINT</button></div>
        </div>
        <div class="mp-shop"><div class="mp-paint-head"><span>AI FABRICATION SHOP // TEST</span><small class="mp-credits"></small></div><div class="mp-shop-items"></div></div>
        <div class="mp-actions"><button class="mp-create btn primary">CREATE ROOM</button><button class="mp-spectate btn">SPECTATE</button></div>
        <label class="mp-field"><span>ROOM CODE</span><input class="mp-code" maxlength="8" placeholder="ABC123" autocomplete="off" /></label>
        <button class="mp-join btn">JOIN ROOM</button>
        <button class="mp-start-now btn primary" disabled>START MATCH · CREATE ROOM FIRST</button>
        <div class="mp-room" hidden><div class="mp-room-code"></div><div class="mp-room-seats"></div><div class="mp-host-controls"><strong class="mp-host-badge">HOST CONTROL</strong><label>GAME MODE <select class="mp-game-mode"><option value="deathmatch">DEATHMATCH</option><option value="team_deathmatch">TEAM DEATHMATCH</option><option value="onslaught">ONSLAUGHT AI</option></select></label><label>TEAM MODE <select class="mp-team"><option value="free_for_all">FREE FOR ALL</option><option value="duo">TEAM DUO</option><option value="squad">TEAM SQUAD</option></select></label><label>AI MAP <select class="mp-map"><option value="kestrel_wide">KESTREL WIDE</option><option value="ai_industrial">AI INDUSTRIAL</option><option value="ai_quarry">AI QUARRY</option></select></label><button class="mp-configure btn">APPLY ROOM SETTINGS</button><button class="mp-start btn primary">START MATCH</button></div><button class="mp-copy btn">COPY INVITE</button></div>
        <div class="mp-status">OFFLINE NETWORK</div>
        <div class="mp-detail">Local server: server/authoritative_server.mjs</div>
        <button class="mp-close btn">RETURN TO TITLE</button>
      </div>`
    root.appendChild(this.panel)
    this.statusEl = this.panel.querySelector('.mp-status')!
    this.roomEl = this.panel.querySelector('.mp-room')!
    this.seatsEl = this.panel.querySelector('.mp-room-seats')!
    this.detailEl = this.panel.querySelector('.mp-detail')!
    this.codeInput = this.panel.querySelector<HTMLInputElement>('.mp-code')!
    this.nameInput = this.panel.querySelector<HTMLInputElement>('.mp-name')!
    this.characterInput = this.panel.querySelector<HTMLSelectElement>('.mp-character')!
    this.vehicleInput = this.panel.querySelector<HTMLSelectElement>('.mp-vehicle')!
    this.skinInput = this.panel.querySelector<HTMLSelectElement>('.mp-skin')!
    this.paintCanvas = this.panel.querySelector<HTMLCanvasElement>('.mp-paint-canvas')!
    this.paintColor = this.panel.querySelector<HTMLInputElement>('.mp-paint-color')!
    this.paintSize = this.panel.querySelector<HTMLInputElement>('.mp-paint-size')!
    this.vehiclePreview = new VehiclePreview(this.panel.querySelector<HTMLCanvasElement>('.mp-vehicle-canvas')!)
    this.paintData = loadVehiclePaint()
    this.inventory = loadInventory()
    this.bindPaintEditor()
    this.renderPaintPreview()
    this.restoreProfile()
    this.renderShop()
    const updatePreview = () => this.vehiclePreview.setLoadout(this.vehicleInput.value as VehicleType, this.skinInput.value as VehicleSkin)
    this.vehicleInput.addEventListener('change', updatePreview)
    this.skinInput.addEventListener('change', updatePreview)

    this.panel.querySelector('.mp-create')!.addEventListener('click', () => this.session.create(sanitizeDisplayName(this.nameInput.value), this.profile()))
    this.panel.querySelector('.mp-spectate')!.addEventListener('click', () => {
      const room = sanitizeRoom(this.codeInput.value)
      if (room) this.session.join(room, sanitizeDisplayName(this.nameInput.value), true, this.profile())
      else this.setDetail('관전하려면 방 코드를 입력하세요.')
    })
    this.panel.querySelector('.mp-join')!.addEventListener('click', () => this.session.join(sanitizeRoom(this.codeInput.value), sanitizeDisplayName(this.nameInput.value), false, this.profile()))
    this.panel.querySelector('.mp-start-now')!.addEventListener('click', () => this.session.startRoom())
    this.panel.querySelector('.mp-copy')!.addEventListener('click', () => {
      void this.session.copyInvite().then(ok => this.setDetail(ok ? 'INVITE COPIED TO CLIPBOARD' : 'COPY FAILED · SHARE THE ROOM CODE'))
    })
    this.panel.querySelector('.mp-start')!.addEventListener('click', () => this.session.startRoom())
    this.panel.querySelector('.mp-configure')!.addEventListener('click', () => {
      const mode = this.panel.querySelector<HTMLSelectElement>('.mp-game-mode')!.value as GameMode
      const team = this.panel.querySelector<HTMLSelectElement>('.mp-team')!.value as TeamMode
      const map = this.panel.querySelector<HTMLSelectElement>('.mp-map')!.value as MapPreset
      this.session.configureRoom(mode, team, map)
    })
    this.panel.querySelector('.mp-close')!.addEventListener('click', () => this.hide())
  }

  show(): void {
    this.visible = true
    this.panel.hidden = false
    this.nameInput.focus()
  }

  hide(): void {
    this.visible = false
    this.panel.hidden = true
  }

  update(status: MultiplayerStatus, detail: string, room: RoomState | null, role: Role | null): void {
    this.statusEl.textContent = status.toUpperCase().replace('_', ' ')
    this.statusEl.dataset.state = status
    this.detailEl.textContent = detail
    const lobbyStart = this.panel.querySelector<HTMLButtonElement>('.mp-start-now')!
    const lobbyHost = role === 'p1' || role === room?.hostSeat
    lobbyStart.disabled = !room || !lobbyHost || room.phase !== 'waiting'
    lobbyStart.textContent = !room ? 'START MATCH · CREATE ROOM FIRST' : !lobbyHost ? 'START MATCH · HOST ONLY' : room.phase === 'waiting' ? 'START MATCH · HOST' : `MATCH ${room.phase.toUpperCase()}`
    if (room) {
      this.roomEl.hidden = false
      this.roomEl.querySelector('.mp-room-code')!.textContent = `ROOM CODE  ${room.code}  ·  ${role === room.hostSeat ? 'HOST' : role?.toUpperCase() ?? 'PLAYER'}`
      const phase = room.phase === 'waiting' ? 'WAITING ROOM' : room.phase.toUpperCase()
      const team = room.config.teamMode === 'free_for_all' ? 'FREE FOR ALL' : room.config.teamMode.toUpperCase()
      this.seatsEl.textContent = `${room.connectedSeats}/${room.maxPlayers} OPERATORS · ${room.spectators} SPECTATORS · ${phase} · ${room.config.gameMode.toUpperCase()} · ${team} · ${room.config.mapPreset}`
      const controls = this.panel.querySelector<HTMLElement>('.mp-host-controls')!
      const isHost = role === 'p1' || role === room.hostSeat
      controls.dataset.host = isHost ? 'true' : 'false'
      const start = this.panel.querySelector<HTMLButtonElement>('.mp-start')!
      const configure = this.panel.querySelector<HTMLButtonElement>('.mp-configure')!
      start.disabled = !isHost || room.phase !== 'waiting'
      configure.disabled = !isHost || room.phase !== 'waiting'
      start.textContent = !isHost ? 'HOST ONLY' : room.phase === 'waiting' ? 'START MATCH' : `MATCH ${room.phase.toUpperCase()}`
      this.panel.querySelector<HTMLSelectElement>('.mp-game-mode')!.value = room.config.gameMode
      this.panel.querySelector<HTMLSelectElement>('.mp-team')!.value = room.config.teamMode
      this.panel.querySelector<HTMLSelectElement>('.mp-map')!.value = room.config.mapPreset
    } else this.roomEl.hidden = true
  }

  get isVisible(): boolean { return this.visible }

  private profile(): MultiplayerProfile {
    const profile = {
      character: this.characterInput.value,
      vehicleType: this.vehicleInput.value,
      vehicleSkin: this.skinInput.value,
    } as MultiplayerProfile
    this.saveProfile(profile)
    this.session.setProfile(profile)
    return profile
  }

  private restoreProfile(): void {
    try {
      const saved = JSON.parse(localStorage.getItem(PROFILE_KEY) ?? 'null') as Partial<MultiplayerProfile> | null
      const profile = { ...DEFAULT_PROFILE, ...saved }
      if (CHARACTERS.includes(profile.character as never)) this.characterInput.value = profile.character!
      if (VEHICLE_TYPES.includes(profile.vehicleType as never)) this.vehicleInput.value = profile.vehicleType!
      if (VEHICLE_SKINS.includes(profile.vehicleSkin as never)) this.skinInput.value = profile.vehicleSkin!
    } catch { /* storage can be disabled */ }
  }

  private saveProfile(profile: MultiplayerProfile): void {
    try { localStorage.setItem(PROFILE_KEY, JSON.stringify(profile)) } catch { /* storage can be disabled */ }
  }

  private setDetail(text: string): void { this.detailEl.textContent = text }

  private renderShop(): void {
    const credits = this.panel.querySelector<HTMLElement>('.mp-credits')!
    const items = this.panel.querySelector<HTMLElement>('.mp-shop-items')!
    credits.textContent = `${this.inventory.credits} TEST CREDITS · ${this.inventory.owned.length} OWNED`
    items.replaceChildren(...AI_CATALOG.map(item => {
      const button = document.createElement('button')
      button.className = 'btn mp-shop-item'
      button.type = 'button'
      const owned = this.inventory.owned.includes(item.id)
      button.textContent = `${item.label} · ${owned ? 'OWNED' : item.status === 'pending' ? 'PENDING' : `${item.price} C`}`
      button.disabled = owned
      button.addEventListener('click', () => {
        const result = purchaseTestItem(this.inventory, item)
        this.inventory = result.state
        this.setDetail(result.message)
        this.renderShop()
      })
      return button
    }))
  }

  private bindPaintEditor(): void {
    const point = (event: PointerEvent): { x: number; y: number } => {
      const rect = this.paintCanvas.getBoundingClientRect()
      return {
        x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
        y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)),
      }
    }
    this.paintCanvas.addEventListener('pointerdown', event => {
      this.paintPointer = event.pointerId
      this.paintCanvas.setPointerCapture(event.pointerId)
      const p = point(event)
      this.paintData.strokes.push({ x: p.x, y: p.y, color: this.paintColor.value, size: Number(this.paintSize.value) })
      this.paintData.strokes = this.paintData.strokes.slice(-120)
      this.renderPaintPreview()
    })
    this.paintCanvas.addEventListener('pointermove', event => {
      if (event.pointerId !== this.paintPointer) return
      const p = point(event)
      this.paintData.strokes.push({ x: p.x, y: p.y, color: this.paintColor.value, size: Number(this.paintSize.value) })
      this.paintData.strokes = this.paintData.strokes.slice(-120)
      this.renderPaintPreview()
    })
    const release = (event: PointerEvent) => { if (event.pointerId === this.paintPointer) this.paintPointer = -1 }
    this.paintCanvas.addEventListener('pointerup', release)
    this.paintCanvas.addEventListener('pointercancel', release)
    this.panel.querySelector('.mp-paint-clear')!.addEventListener('click', () => {
      this.paintData = { strokes: [] }
      this.renderPaintPreview()
      this.applyPaint('VEHICLE PAINT CLEARED')
    })
    this.panel.querySelector('.mp-paint-save')!.addEventListener('click', () => this.applyPaint('VEHICLE PAINT APPLIED TO LOCAL VEHICLE'))
  }

  private renderPaintPreview(): void {
    const ctx = this.paintCanvas.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, this.paintCanvas.width, this.paintCanvas.height)
    ctx.fillStyle = 'rgba(6, 12, 16, 0.96)'
    ctx.fillRect(0, 0, this.paintCanvas.width, this.paintCanvas.height)
    ctx.strokeStyle = 'rgba(140, 222, 244, 0.18)'
    ctx.setLineDash([8, 8])
    ctx.strokeRect(8, 8, this.paintCanvas.width - 16, this.paintCanvas.height - 16)
    ctx.setLineDash([])
    for (const stroke of this.paintData.strokes) {
      ctx.fillStyle = stroke.color
      ctx.beginPath()
      ctx.arc(stroke.x * this.paintCanvas.width, stroke.y * this.paintCanvas.height, stroke.size * 0.5, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  private applyPaint(detail: string): void {
    this.paintData = saveVehiclePaint(this.paintData)
    window.dispatchEvent(new CustomEvent('ironrift:vehicle-paint', { detail: this.paintData }))
    this.setDetail(detail)
  }
}

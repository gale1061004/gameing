import { MultiplayerSession, type MultiplayerProfile, type MultiplayerStatus } from '../net/session'
import { CHARACTERS, sanitizeDisplayName, sanitizeRoom, VEHICLE_SKINS, VEHICLE_TYPES, type Role, type RoomState } from '../net/protocol'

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
        <div class="mp-actions"><button class="mp-create btn primary">CREATE ROOM</button><button class="mp-spectate btn">SPECTATE</button></div>
        <label class="mp-field"><span>ROOM CODE</span><input class="mp-code" maxlength="8" placeholder="ABC123" autocomplete="off" /></label>
        <button class="mp-join btn">JOIN ROOM</button>
        <div class="mp-room" hidden><div class="mp-room-code"></div><div class="mp-room-seats"></div><button class="mp-copy btn">COPY INVITE</button></div>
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
    this.restoreProfile()

    this.panel.querySelector('.mp-create')!.addEventListener('click', () => this.session.create(sanitizeDisplayName(this.nameInput.value), this.profile()))
    this.panel.querySelector('.mp-spectate')!.addEventListener('click', () => {
      const room = sanitizeRoom(this.codeInput.value)
      if (room) this.session.join(room, sanitizeDisplayName(this.nameInput.value), true, this.profile())
      else this.setDetail('관전하려면 방 코드를 입력하세요.')
    })
    this.panel.querySelector('.mp-join')!.addEventListener('click', () => this.session.join(sanitizeRoom(this.codeInput.value), sanitizeDisplayName(this.nameInput.value), false, this.profile()))
    this.panel.querySelector('.mp-copy')!.addEventListener('click', () => {
      void this.session.copyInvite().then(ok => this.setDetail(ok ? 'INVITE COPIED TO CLIPBOARD' : 'COPY FAILED · SHARE THE ROOM CODE'))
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
    if (room) {
      this.roomEl.hidden = false
      this.roomEl.querySelector('.mp-room-code')!.textContent = `ROOM ${room.code} · ${role?.toUpperCase() ?? 'PLAYER'}`
      const phase = room.phase === 'waiting' ? 'WAITING ROOM' : room.phase.toUpperCase()
      this.seatsEl.textContent = `${room.connectedSeats}/${room.maxPlayers} OPERATORS · ${room.spectators} SPECTATORS · ${phase}`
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
}

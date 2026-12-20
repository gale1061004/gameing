import { MultiplayerSession, type MultiplayerStatus } from '../net/session'
import { sanitizeDisplayName, sanitizeRoom, type Role, type RoomState } from '../net/protocol'

export class MultiplayerLobby {
  private readonly session: MultiplayerSession
  private readonly panel: HTMLElement
  private readonly statusEl: HTMLElement
  private readonly roomEl: HTMLElement
  private readonly seatsEl: HTMLElement
  private readonly detailEl: HTMLElement
  private readonly codeInput: HTMLInputElement
  private readonly nameInput: HTMLInputElement
  private visible = false

  constructor(session: MultiplayerSession) {
    this.session = session
    const root = document.getElementById('ui')!
    const trigger = document.createElement('button')
    trigger.className = 'btn multiplayer-trigger'
    trigger.innerHTML = '<span>ONLINE LOBBY</span><small>ROOMS · 4 SEATS · RESUME</small>'
    trigger.addEventListener('click', () => this.show())
    document.querySelector('.screen-title .menu')?.appendChild(trigger)

    this.panel = document.createElement('div')
    this.panel.className = 'screen mp-lobby panel-screen'
    this.panel.hidden = true
    this.panel.innerHTML = `
      <div class="mp-card panel-cut">
        <div class="mp-kicker">IRON RIFT // NETWORK GATE</div>
        <h2>ONLINE LOBBY</h2>
        <p class="mp-copy">Create a room for your squad or enter an invitation code. The server owns seats, phase and match time.</p>
        <label class="mp-field"><span>CALLSIGN</span><input class="mp-name" maxlength="18" value="RIFT RUNNER" autocomplete="nickname" /></label>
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

    this.panel.querySelector('.mp-create')!.addEventListener('click', () => this.session.create(sanitizeDisplayName(this.nameInput.value)))
    this.panel.querySelector('.mp-spectate')!.addEventListener('click', () => {
      const room = sanitizeRoom(this.codeInput.value)
      if (room) this.session.join(room, sanitizeDisplayName(this.nameInput.value), true)
      else this.setDetail('Enter a room code to spectate.')
    })
    this.panel.querySelector('.mp-join')!.addEventListener('click', () => this.session.join(sanitizeRoom(this.codeInput.value), sanitizeDisplayName(this.nameInput.value)))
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
      this.seatsEl.textContent = `${room.connectedSeats}/${room.maxPlayers} PLAYER SEATS · ${room.spectators} SPECTATORS · ${room.phase.toUpperCase()}`
    } else this.roomEl.hidden = true
  }

  get isVisible(): boolean { return this.visible }
  private setDetail(text: string): void { this.detailEl.textContent = text }
}

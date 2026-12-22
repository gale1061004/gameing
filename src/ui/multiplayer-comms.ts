import type { ChatEvent, Role, RoomState, Seat, VoiceSignalEvent, VoiceSignalKind } from '../net/protocol'
import { MultiplayerSession } from '../net/session'

const WORLD_LIMIT = 120

type Peer = { pc: RTCPeerConnection; audio?: HTMLAudioElement }

export class MultiplayerComms {
  private readonly session: MultiplayerSession
  private readonly root: HTMLDivElement
  private readonly feed: HTMLDivElement
  private readonly input: HTMLInputElement
  private readonly map: HTMLCanvasElement
  private readonly voiceButton: HTMLButtonElement
  private readonly mapButton: HTMLButtonElement
  private readonly voice = new VoiceChat()
  private room: RoomState | null = null
  private role: Role | null = null
  private expanded = false

  constructor(session: MultiplayerSession) {
    this.session = session
    this.root = document.createElement('div')
    this.root.className = 'mp-comms'
    this.root.hidden = true
    this.root.innerHTML = `
      <div class="mp-comms-toolbar">
        <button class="mp-comms-button mp-map-button" type="button">MAP</button>
        <button class="mp-comms-button mp-voice-button" type="button">VOICE OFF</button>
      </div>
      <div class="mp-map-wrap"><canvas class="mp-minimap" width="180" height="180"></canvas><div class="mp-map-label">RIFT OVERVIEW</div></div>
      <div class="mp-chat">
        <div class="mp-chat-title">ROOM COMMS</div>
        <div class="mp-chat-feed" aria-live="polite"></div>
        <form class="mp-chat-form"><input maxlength="240" placeholder="메시지 입력…" autocomplete="off"><button type="submit">SEND</button></form>
      </div>`
    document.body.append(this.root)
    this.feed = this.root.querySelector<HTMLDivElement>('.mp-chat-feed')!
    this.input = this.root.querySelector<HTMLInputElement>('input')!
    this.map = this.root.querySelector<HTMLCanvasElement>('.mp-minimap')!
    this.voiceButton = this.root.querySelector<HTMLButtonElement>('.mp-voice-button')!
    this.mapButton = this.root.querySelector<HTMLButtonElement>('.mp-map-button')!
    this.root.querySelector('form')!.addEventListener('submit', event => {
      event.preventDefault()
      if (this.session.sendChat(this.input.value)) this.input.value = ''
    })
    this.voiceButton.addEventListener('click', () => void this.toggleVoice())
    this.mapButton.addEventListener('click', () => {
      this.expanded = !this.expanded
      this.root.classList.toggle('map-expanded', this.expanded)
      this.mapButton.textContent = this.expanded ? 'CLOSE MAP' : 'MAP'
      this.drawMap()
    })
    this.installStyle()
  }

  setVisible(visible: boolean): void {
    this.root.hidden = !visible
    if (!visible && this.voice.active) {
      this.voice.stop()
      this.voiceButton.textContent = 'VOICE OFF'
      this.voiceButton.classList.remove('active')
    }
  }

  setRoom(room: RoomState | null, role: Role | null): void {
    this.room = room
    this.role = role
    this.drawMap()
  }

  receiveChat(message: ChatEvent): void {
    const row = document.createElement('div')
    row.className = 'mp-chat-row'
    row.innerHTML = `<b>${escapeHtml(message.name)}</b><span>${escapeHtml(message.text)}</span>`
    this.feed.append(row)
    while (this.feed.children.length > 40) this.feed.firstElementChild?.remove()
    this.feed.scrollTop = this.feed.scrollHeight
  }

  receiveVoiceSignal(message: VoiceSignalEvent): void {
    void this.voice.receive(message, (to, kind, data) => this.session.sendVoiceSignal(to, kind, data))
  }

  async toggleVoice(): Promise<void> {
    if (this.voice.active) {
      this.voice.stop()
      this.voiceButton.textContent = 'VOICE OFF'
      this.voiceButton.classList.remove('active')
      return
    }
    if (!this.room || !this.role || this.role === 'spectator') return
    try {
      await this.voice.start(this.room, this.role, (to, kind, data) => this.session.sendVoiceSignal(to, kind, data))
      this.voiceButton.textContent = 'VOICE ON'
      this.voiceButton.classList.add('active')
    } catch {
      this.voiceButton.textContent = 'MIC BLOCKED'
    }
  }

  private drawMap(): void {
    const context = this.map.getContext('2d')
    if (!context) return
    const size = this.map.width
    context.clearRect(0, 0, size, size)
    context.fillStyle = '#081018'
    context.fillRect(0, 0, size, size)
    context.strokeStyle = 'rgba(89, 205, 218, .3)'
    context.lineWidth = 1
    for (let i = 1; i < 5; i += 1) {
      const p = (size * i) / 5
      context.beginPath(); context.moveTo(p, 0); context.lineTo(p, size); context.stroke()
      context.beginPath(); context.moveTo(0, p); context.lineTo(size, p); context.stroke()
    }
    context.strokeStyle = '#6fdbe4'
    context.strokeRect(6, 6, size - 12, size - 12)
    for (const player of this.room?.players ?? []) {
      const x = 8 + ((player.x + WORLD_LIMIT) / (WORLD_LIMIT * 2)) * (size - 16)
      const y = 8 + ((player.z + WORLD_LIMIT) / (WORLD_LIMIT * 2)) * (size - 16)
      context.fillStyle = player.seat === this.role ? '#ffca67' : '#ff5d67'
      context.beginPath(); context.arc(Math.max(8, Math.min(size - 8, x)), Math.max(8, Math.min(size - 8, y)), player.seat === this.role ? 5 : 3, 0, Math.PI * 2); context.fill()
    }
  }

  private installStyle(): void {
    const style = document.createElement('style')
    style.textContent = `
      .mp-comms{position:fixed;z-index:30;right:18px;bottom:18px;width:260px;color:#e8f7f8;font:12px/1.3 system-ui,sans-serif;pointer-events:none;text-transform:uppercase;letter-spacing:.08em}.mp-comms *{box-sizing:border-box}.mp-comms-toolbar{display:flex;justify-content:flex-end;gap:6px;margin-bottom:8px;pointer-events:auto}.mp-comms-button,.mp-chat-form button{border:1px solid rgba(126,224,231,.55);background:rgba(7,17,24,.9);color:#c8fbff;padding:7px 9px;font-weight:700;font-size:10px;letter-spacing:.1em;cursor:pointer}.mp-comms-button.active{background:#1d7375;color:#fff}.mp-map-wrap{position:absolute;right:0;bottom:43px;width:180px;height:180px;border:1px solid rgba(126,224,231,.65);background:rgba(4,10,15,.86);transition:width .18s,height .18s}.mp-minimap{display:block;width:100%;height:100%;image-rendering:auto}.mp-map-label{position:absolute;left:8px;top:6px;font-size:9px;color:#9eeef1}.mp-chat{pointer-events:auto;border:1px solid rgba(126,224,231,.35);background:rgba(4,10,15,.82);padding:8px}.mp-chat-title{color:#8fe8ed;font-size:10px;margin-bottom:5px}.mp-chat-feed{height:84px;overflow:auto;scrollbar-width:thin}.mp-chat-row{display:flex;gap:6px;margin:3px 0;text-transform:none;letter-spacing:0}.mp-chat-row b{color:#ffd27a;white-space:nowrap}.mp-chat-row span{overflow-wrap:anywhere}.mp-chat-form{display:flex;gap:5px;margin-top:7px}.mp-chat-form input{min-width:0;flex:1;background:#0c1820;border:1px solid rgba(126,224,231,.35);color:#fff;padding:6px;font-size:12px}.mp-chat-form button{padding:6px}.mp-comms.map-expanded .mp-map-wrap{width:min(52vw,520px);height:min(52vw,520px);right:0;bottom:43px}.mp-comms.map-expanded{width:min(52vw,520px)}@media(max-width:700px){.mp-comms{right:8px;bottom:8px;width:calc(100vw - 16px)}.mp-map-wrap{bottom:43px;width:150px;height:150px}.mp-comms.map-expanded,.mp-comms.map-expanded .mp-map-wrap{width:min(92vw,520px);height:min(92vw,520px)}}`
    document.head.append(style)
  }
}

class VoiceChat {
  active = false
  private stream: MediaStream | null = null
  private peers = new Map<Seat, Peer>()

  async start(room: RoomState, local: Seat, signal: (to: Seat, kind: VoiceSignalKind, data: string) => boolean): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    this.active = true
    for (const player of room.players) if (player.seat !== local) {
      const peer = this.peer(player.seat, signal)
      for (const track of this.stream.getTracks()) peer.pc.addTrack(track, this.stream)
      const offer = await peer.pc.createOffer()
      await peer.pc.setLocalDescription(offer)
      signal(player.seat, 'offer', JSON.stringify(peer.pc.localDescription))
    }
  }

  async receive(message: VoiceSignalEvent, signal: (to: Seat, kind: VoiceSignalKind, data: string) => boolean): Promise<void> {
    if (!this.active) return
    const peer = this.peer(message.from, signal)
    const data = JSON.parse(message.data) as RTCSessionDescriptionInit | RTCIceCandidateInit
    if (message.kind === 'candidate') { await peer.pc.addIceCandidate(data as RTCIceCandidateInit); return }
    await peer.pc.setRemoteDescription(data as RTCSessionDescriptionInit)
    if (message.kind === 'offer') {
      const answer = await peer.pc.createAnswer()
      await peer.pc.setLocalDescription(answer)
      signal(message.from, 'answer', JSON.stringify(peer.pc.localDescription))
    }
  }

  stop(): void {
    this.active = false
    this.stream?.getTracks().forEach(track => track.stop())
    this.stream = null
    for (const peer of this.peers.values()) { peer.pc.close(); peer.audio?.remove() }
    this.peers.clear()
  }

  private peer(seat: Seat, signal: (to: Seat, kind: VoiceSignalKind, data: string) => boolean): Peer {
    const existing = this.peers.get(seat)
    if (existing) return existing
    const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] })
    const peer: Peer = { pc }
    pc.onicecandidate = event => { if (event.candidate) signal(seat, 'candidate', JSON.stringify(event.candidate)) }
    pc.ontrack = event => {
      const audio = peer.audio ?? document.createElement('audio')
      audio.autoplay = true; audio.srcObject = event.streams[0]; audio.style.display = 'none'
      if (!audio.isConnected) document.body.append(audio)
      peer.audio = audio
    }
    pc.onconnectionstatechange = () => { if (['failed', 'closed', 'disconnected'].includes(pc.connectionState)) { peer.audio?.remove(); this.peers.delete(seat) } }
    this.peers.set(seat, peer)
    return peer
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>'"]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character] ?? character)
}

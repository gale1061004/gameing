import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

export type StudioKind = 'map' | 'character' | 'vehicle'
type PreviewRecipe = {
  kind: StudioKind
  title: string
  summary: string
  seed: number
  scale: number
  density: number
  accent: string
}
type AiResponse = { ok: true; recipe?: Partial<PreviewRecipe>; message?: string } | { ok: false; error: string }

type CommandName = 'fly' | 'grant' | 'spawn' | 'nameplate' | 'voice'

const KIND_LABEL: Record<StudioKind, string> = { map: '대형 맵', character: '캐릭터', vehicle: '차량' }
const DEFAULT_PROMPTS: Record<StudioKind, string> = {
  map: '넓은 항구 산업단지, 컨테이너와 굴곡진 지형, 차량이 달릴 긴 도로, 전술 엄폐물과 높은 타워',
  character: '방탄 장비를 착용한 정찰병, 실제 비율의 사람 체형, 손을 비운 T 포즈, 짙은 회색과 주황 포인트',
  vehicle: '거친 사막을 달리는 6륜 장갑 수송차, 둥근 차체와 실제로 굴러가는 바퀴, 강화 유리와 주황 경고등',
}

/**
 * The first RiftForge editor is intentionally client-safe: prompts are sent to a Render-side
 * endpoint when configured, while a deterministic recipe keeps the 3D preview useful offline.
 * The endpoint can later be swapped for a text-to-GLB provider without exposing a key in Vite.
 */
export class Studio {
  private readonly root: HTMLElement
  private readonly layer: HTMLDivElement
  private readonly canvas: HTMLCanvasElement
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(42, 1, 0.1, 500)
  private readonly renderer: THREE.WebGLRenderer
  private readonly loader = new GLTFLoader()
  private activeGroup?: THREE.Group
  private activeKind: StudioKind = 'map'
  private visible = false
  private last = 0
  private yaw = 0.55
  private pitch = 0.28
  private distance = 20
  private dragging = false
  private pointerX = 0
  private pointerY = 0
  private token = ''
  private statusTimer?: number

  constructor() {
    this.root = document.getElementById('ui')!
    this.layer = document.createElement('div')
    this.layer.className = 'studio-layer'
    this.layer.innerHTML = this.template()
    this.root.append(this.layer)
    this.canvas = this.q<HTMLCanvasElement>('.studio-canvas')
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true, powerPreference: 'high-performance' })
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.05
    this.token = sessionStorage.getItem('riftforge-admin-token') ?? ''
    this.bind()
    this.setupScene()
    this.renderRecipe(this.localRecipe('map', DEFAULT_PROMPTS.map))
    this.resize()
    window.addEventListener('resize', () => this.resize())
    requestAnimationFrame(t => this.animate(t))
    if (window.location.pathname === '/admin' || window.location.pathname.startsWith('/admin/')) this.open('admin')
  }

  open(mode: 'studio' | 'admin' = 'studio'): void {
    this.visible = true
    this.layer.classList.add('is-open')
    this.layer.dataset.mode = mode
    this.q<HTMLElement>('.studio-admin').hidden = mode !== 'admin'
    this.q<HTMLElement>('.studio-launch').hidden = true
    this.q<HTMLElement>('.studio-panel').scrollTop = 0
    this.setStatus(mode === 'admin' ? '관리자 전용 워크벤치입니다. 서버 권한 검사를 통과해야 명령이 실행됩니다.' : 'AI 3D 워크벤치를 열었습니다. 프롬프트를 입력해 미리보기를 생성하세요.', 'info')
  }

  close(): void {
    this.visible = false
    this.layer.classList.remove('is-open')
    this.q<HTMLElement>('.studio-launch').hidden = false
  }

  private bind(): void {
    this.layer.addEventListener('click', event => {
      const target = (event.target as HTMLElement).closest<HTMLElement>('[data-studio-action], [data-kind], [data-command]')
      if (!target) return
      const action = target.dataset.studioAction
      if (action === 'open') this.open('studio')
      if (action === 'admin') this.open('admin')
      if (action === 'close') this.close()
      if (action === 'generate') void this.generate()
      if (action === 'save-token') this.saveToken()
      const kind = target.dataset.kind as StudioKind | undefined
      if (kind) this.selectKind(kind)
      const command = target.dataset.command as CommandName | undefined
      if (command) void this.runCommand(command)
    })
    this.layer.addEventListener('input', event => {
      const input = event.target as HTMLInputElement | HTMLTextAreaElement
      if (input.matches('.studio-token')) this.token = input.value
    })
    this.canvas.addEventListener('pointerdown', event => {
      this.dragging = true
      this.pointerX = event.clientX
      this.pointerY = event.clientY
      this.canvas.setPointerCapture(event.pointerId)
    })
    this.canvas.addEventListener('pointermove', event => {
      if (!this.dragging) return
      this.yaw += (event.clientX - this.pointerX) * 0.008
      this.pitch = THREE.MathUtils.clamp(this.pitch + (event.clientY - this.pointerY) * 0.006, -0.9, 1.15)
      this.pointerX = event.clientX
      this.pointerY = event.clientY
    })
    const release = () => { this.dragging = false }
    this.canvas.addEventListener('pointerup', release)
    this.canvas.addEventListener('pointercancel', release)
    this.canvas.addEventListener('wheel', event => {
      event.preventDefault()
      this.distance = THREE.MathUtils.clamp(this.distance + event.deltaY * 0.02, 5, 52)
    }, { passive: false })
    this.q<HTMLTextAreaElement>('.studio-prompt').value = DEFAULT_PROMPTS.map
    this.q<HTMLInputElement>('.studio-token').value = this.token
  }

  private selectKind(kind: StudioKind): void {
    this.activeKind = kind
    this.layer.querySelectorAll('[data-kind]').forEach(el => el.classList.toggle('is-selected', (el as HTMLElement).dataset.kind === kind))
    const prompt = this.q<HTMLTextAreaElement>('.studio-prompt')
    prompt.value = DEFAULT_PROMPTS[kind]
    this.setStatus(`${KIND_LABEL[kind]} 생성 모드`, 'info')
    this.renderRecipe(this.localRecipe(kind, prompt.value))
  }

  private async generate(): Promise<void> {
    const prompt = this.q<HTMLTextAreaElement>('.studio-prompt').value.trim()
    if (!prompt) {
      this.setStatus('프롬프트를 입력하세요.', 'error')
      return
    }
    const button = this.q<HTMLButtonElement>('[data-studio-action="generate"]')
    button.disabled = true
    this.setStatus('AI 설계안 생성 중… Render 서버 연결을 확인하고 있습니다.', 'loading')
    const fallback = this.localRecipe(this.activeKind, prompt)
    try {
      const response = await fetch('/api/ai/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...this.authHeader() },
        body: JSON.stringify({ kind: this.activeKind, prompt, quality: 'preview' }),
      })
      const payload = await response.json() as AiResponse
      if (!response.ok || !payload.ok) throw new Error(payload.ok ? 'AI 요청이 거부되었습니다.' : payload.error)
      const recipe = { ...fallback, ...(payload.recipe ?? {}) }
      this.renderRecipe(recipe)
      this.setStatus(payload.message ?? 'AI 설계안을 적용했습니다. 현재 미리보기는 레시피 기반 3D 렌더입니다.', 'success')
    } catch (error) {
      this.renderRecipe(fallback)
      this.setStatus(`Render AI 연결 없이 로컬 미리보기를 적용했습니다: ${String(error instanceof Error ? error.message : error)}`, 'info')
    } finally {
      button.disabled = false
    }
  }

  private saveToken(): void {
    const value = this.q<HTMLInputElement>('.studio-token').value.trim()
    this.token = value
    if (value) sessionStorage.setItem('riftforge-admin-token', value)
    else sessionStorage.removeItem('riftforge-admin-token')
    this.q<HTMLElement>('.admin-auth-state').textContent = value ? '토큰이 이 탭에만 저장되었습니다.' : '토큰을 입력하지 않았습니다.'
    this.setStatus(value ? '관리자 토큰을 저장했습니다. 서버 권한 확인 후 명령을 사용할 수 있습니다.' : '관리자 토큰이 비워졌습니다.', value ? 'success' : 'info')
  }

  private async runCommand(command: CommandName): Promise<void> {
    if (!this.token) {
      this.setStatus('관리자 토큰을 먼저 입력하고 저장하세요.', 'error')
      return
    }
    try {
      const response = await fetch('/api/admin/command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...this.authHeader() },
        body: JSON.stringify({ command, payload: { nickname: this.q<HTMLInputElement>('.admin-nickname').value.trim() } }),
      })
      const body = await response.json() as { ok?: boolean; message?: string; error?: string }
      if (!response.ok || !body.ok) throw new Error(body.error ?? '권한이 없습니다.')
      this.setStatus(body.message ?? `${command} 명령을 승인했습니다.`, 'success')
    } catch (error) {
      this.setStatus(`관리자 명령 거부: ${String(error instanceof Error ? error.message : error)}`, 'error')
    }
  }

  private authHeader(): Record<string, string> {
    return this.token ? { 'x-admin-token': this.token } : {}
  }

  private setupScene(): void {
    this.scene.background = new THREE.Color('#11182b')
    this.scene.add(new THREE.HemisphereLight('#b8d8ff', '#11101d', 1.8))
    const key = new THREE.DirectionalLight('#ffe2b3', 3.2)
    key.position.set(8, 14, 10)
    key.castShadow = true
    this.scene.add(key)
    const fill = new THREE.PointLight('#71dfff', 14, 38, 2)
    fill.position.set(-8, 6, -4)
    this.scene.add(fill)
  }

  private renderRecipe(recipe: PreviewRecipe): void {
    this.activeKind = recipe.kind
    if (this.activeGroup) this.scene.remove(this.activeGroup)
    const group = new THREE.Group()
    group.name = `preview-${recipe.kind}`
    if (recipe.kind === 'map') this.buildMap(group, recipe)
    if (recipe.kind === 'character') this.buildCharacter(group, recipe)
    if (recipe.kind === 'vehicle') this.buildVehicle(group, recipe)
    this.activeGroup = group
    this.scene.add(group)
    this.q<HTMLElement>('.studio-preview-title').textContent = recipe.title
    this.q<HTMLElement>('.studio-preview-summary').textContent = recipe.summary
    this.q<HTMLElement>('.studio-seed').textContent = `seed ${recipe.seed} · density ${recipe.density}`
    this.yaw = recipe.kind === 'map' ? 0.55 : 0.8
    this.distance = recipe.kind === 'map' ? 22 : recipe.kind === 'vehicle' ? 12 : 8
    this.layer.querySelectorAll('[data-kind]').forEach(el => el.classList.toggle('is-selected', (el as HTMLElement).dataset.kind === recipe.kind))
    if (recipe.kind === 'character') this.loadSourceModel('/assets/riftforge/operator.glb', group, 2.8, 0.15)
    if (recipe.kind === 'vehicle') this.loadSourceModel('/assets/riftforge/reach_stacker.glb', group, 0.08, 0)
  }

  private buildMap(group: THREE.Group, recipe: PreviewRecipe): void {
    const size = 34 + recipe.scale * 18
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(size, size * 0.72), new THREE.MeshStandardMaterial({ color: '#30435a', roughness: 0.94, metalness: 0.05 }))
    ground.rotation.x = -Math.PI / 2
    ground.receiveShadow = true
    group.add(ground)
    const road = new THREE.Mesh(new THREE.PlaneGeometry(size * 0.22, size * 0.72), new THREE.MeshStandardMaterial({ color: '#1a202d', roughness: 0.92 }))
    road.rotation.x = -Math.PI / 2
    road.position.y = 0.02
    group.add(road)
    const rng = this.rng(recipe.seed)
    const count = Math.max(8, Math.min(28, Math.round(recipe.density * 14)))
    for (let i = 0; i < count; i += 1) {
      const x = (rng() - 0.5) * size * 0.82
      const z = (rng() - 0.5) * size * 0.54
      if (Math.abs(x) < size * 0.13) continue
      const w = 1.5 + rng() * 3.2
      const h = 0.9 + rng() * 3.8
      const d = 1.4 + rng() * 3.5
      const material = new THREE.MeshStandardMaterial({ color: i % 3 === 0 ? '#b96c43' : '#68798a', roughness: 0.76, metalness: 0.18 })
      const building = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material)
      building.position.set(x, h / 2, z)
      building.castShadow = true
      building.receiveShadow = true
      group.add(building)
    }
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.6, 7, 8), new THREE.MeshStandardMaterial({ color: '#8797a8', roughness: 0.7, metalness: 0.28 }))
    tower.position.set(size * 0.26, 3.5, -size * 0.16)
    tower.castShadow = true
    group.add(tower)
    const grid = new THREE.GridHelper(size, Math.min(24, Math.round(size / 2)), '#4a7b98', '#25344c')
    grid.position.y = 0.04
    group.add(grid)
  }

  private buildCharacter(group: THREE.Group, recipe: PreviewRecipe): void {
    const bodyMat = new THREE.MeshStandardMaterial({ color: recipe.accent, roughness: 0.72, metalness: 0.18 })
    const dark = new THREE.MeshStandardMaterial({ color: '#202838', roughness: 0.82, metalness: 0.12 })
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.58, 1.35, 6, 12), bodyMat)
    body.position.y = 1.55
    body.scale.set(0.9, 1, 0.58)
    body.castShadow = true
    group.add(body)
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.43, 20, 14), dark)
    head.position.y = 2.85
    head.castShadow = true
    group.add(head)
    const visor = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 10, 0, Math.PI * 2, 0.15, Math.PI * 0.5), new THREE.MeshStandardMaterial({ color: '#75e6ef', roughness: 0.25, metalness: 0.75, emissive: '#164650', emissiveIntensity: 0.45 }))
    visor.scale.set(1.15, 0.6, 0.5)
    visor.position.set(0, 2.9, -0.31)
    group.add(visor)
    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 1.1, 5, 8), dark)
      arm.rotation.z = side * Math.PI / 2
      arm.position.set(side * 0.86, 2.05, 0)
      arm.castShadow = true
      group.add(arm)
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 1.25, 5, 8), dark)
      leg.position.set(side * 0.3, 0.62, 0)
      leg.castShadow = true
      group.add(leg)
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.025, 8, 48), new THREE.MeshBasicMaterial({ color: '#7ef9ff', transparent: true, opacity: 0.62 }))
    ring.rotation.x = Math.PI / 2
    ring.position.y = 0.05
    group.add(ring)
  }

  private buildVehicle(group: THREE.Group, recipe: PreviewRecipe): void {
    const bodyMat = new THREE.MeshStandardMaterial({ color: recipe.accent, roughness: 0.52, metalness: 0.4 })
    const glassMat = new THREE.MeshStandardMaterial({ color: '#163447', roughness: 0.16, metalness: 0.8, emissive: '#0b1f2b', emissiveIntensity: 0.5 })
    const shape = new THREE.Shape()
    shape.moveTo(-1.9, 0.15)
    shape.quadraticCurveTo(-1.72, -0.28, -1.2, -0.42)
    shape.lineTo(1.15, -0.42)
    shape.quadraticCurveTo(1.75, -0.25, 1.92, 0.2)
    shape.lineTo(1.62, 0.8)
    shape.quadraticCurveTo(1.25, 1.22, 0.78, 1.3)
    shape.lineTo(-0.85, 1.3)
    shape.quadraticCurveTo(-1.45, 1.12, -1.72, 0.7)
    shape.closePath()
    const body = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 3.7, bevelEnabled: true, bevelSegments: 4, bevelSize: 0.16, bevelThickness: 0.14 }), bodyMat)
    body.geometry.center()
    body.rotation.y = Math.PI / 2
    body.position.y = 1.12
    body.castShadow = true
    group.add(body)
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.72, 2.1), glassMat)
    cabin.position.set(0, 2.05, 0.08)
    cabin.rotation.x = -0.06
    cabin.castShadow = true
    group.add(cabin)
    for (const x of [-1.46, 1.46]) for (const z of [-1.22, 1.22]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.52, 0.3, 20), new THREE.MeshStandardMaterial({ color: '#131822', roughness: 0.85, metalness: 0.2 }))
      wheel.rotation.z = Math.PI / 2
      wheel.position.set(x, 0.58, z)
      wheel.castShadow = true
      group.add(wheel)
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.32, 16), new THREE.MeshStandardMaterial({ color: '#d4a14d', roughness: 0.32, metalness: 0.7 }))
      hub.rotation.z = Math.PI / 2
      hub.position.set(x + (x > 0 ? 0.02 : -0.02), 0.58, z)
      group.add(hub)
    }
    const light = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.12, 0.08), new THREE.MeshBasicMaterial({ color: '#ffb34d' }))
    light.position.set(0, 1.1, -1.93)
    group.add(light)
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.025, 8, 48), new THREE.MeshBasicMaterial({ color: '#ffb34d', transparent: true, opacity: 0.5 }))
    ring.rotation.x = Math.PI / 2
    ring.position.y = 0.04
    group.add(ring)
  }

  private loadSourceModel(url: string, group: THREE.Group, scale: number, y: number): void {
    this.loader.load(url, gltf => {
      if (group !== this.activeGroup) return
      const model = gltf.scene
      model.scale.setScalar(scale)
      model.position.y = y
      model.traverse(object => {
        const mesh = object as THREE.Mesh
        if (mesh.isMesh) {
          mesh.castShadow = true
          mesh.receiveShadow = true
        }
      })
      group.add(model)
    }, undefined, () => {
      // The procedural preview remains visible when a source GLB is unavailable.
    })
  }

  private localRecipe(kind: StudioKind, prompt: string): PreviewRecipe {
    let seed = 17
    for (const char of prompt) seed = (seed * 31 + char.charCodeAt(0)) | 0
    const lower = prompt.toLowerCase()
    const scale = lower.includes('대형') || lower.includes('넓') || lower.includes('large') ? 1.35 : 1
    const density = lower.includes('도시') || lower.includes('항구') || lower.includes('산업') ? 1.3 : 0.9
    const accent = kind === 'vehicle' ? '#d8893f' : kind === 'character' ? '#c85c48' : '#6685a3'
    return { kind, title: `${KIND_LABEL[kind]} AI 설계안`, summary: `${prompt.slice(0, 110)}${prompt.length > 110 ? '…' : ''}`, seed: Math.abs(seed), scale, density, accent }
  }

  private rng(seed: number): () => number {
    let value = seed >>> 0
    return () => {
      value = (value + 0x6d2b79f5) >>> 0
      let t = value
      t = Math.imul(t ^ (t >>> 15), t | 1)
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }

  private setStatus(message: string, tone: 'info' | 'loading' | 'success' | 'error'): void {
    const status = this.q<HTMLElement>('.studio-status')
    status.textContent = message
    status.dataset.tone = tone
    if (this.statusTimer) window.clearTimeout(this.statusTimer)
    if (tone === 'success') this.statusTimer = window.setTimeout(() => { status.dataset.tone = 'info' }, 5200)
  }

  private resize(): void {
    const rect = this.canvas.getBoundingClientRect()
    const width = Math.max(1, rect.width)
    const height = Math.max(1, rect.height)
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6))
    this.renderer.setSize(width, height, false)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
  }

  private animate(now: number): void {
    const delta = Math.min(0.05, (now - this.last) / 1000 || 0)
    this.last = now
    if (this.visible && this.activeGroup && !this.dragging) this.yaw += delta * 0.08
    const target = this.activeKind === 'map' ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 1.45, 0)
    const horizontal = Math.cos(this.pitch) * this.distance
    this.camera.position.set(Math.sin(this.yaw) * horizontal, target.y + Math.sin(this.pitch) * this.distance, Math.cos(this.yaw) * horizontal)
    this.camera.lookAt(target)
    this.renderer.render(this.scene, this.camera)
    requestAnimationFrame(t => this.animate(t))
  }

  private q<T extends HTMLElement>(selector: string): T {
    const result = this.layer.querySelector<T>(selector)
    if (!result) throw new Error(`Missing studio element: ${selector}`)
    return result
  }

  private template(): string {
    return `<button class="studio-launch" data-studio-action="open" type="button"><span>AI 3D LAB</span><small>맵 · 캐릭터 · 차량</small></button>
      <section class="studio-shell" aria-label="RiftForge AI 3D 워크벤치">
        <div class="studio-panel">
          <header class="studio-header"><div><p class="studio-eyebrow">RIFTFORGE // CREATOR LAB</p><h2>AI 3D 워크벤치</h2><p>텍스트 프롬프트로 전술 자산 설계안을 만들고 3D 미리보기에서 확인하세요.</p></div><button class="studio-close" data-studio-action="close" type="button" aria-label="닫기">×</button></header>
          <div class="studio-tabs"><button data-kind="map" class="is-selected" type="button">대형 맵</button><button data-kind="character" type="button">캐릭터</button><button data-kind="vehicle" type="button">차량</button></div>
          <label class="studio-field"><span>AI 텍스트 프롬프트</span><textarea class="studio-prompt" rows="4" spellcheck="false"></textarea></label>
          <div class="studio-actions"><button class="studio-primary" data-studio-action="generate" type="button">AI 설계안 생성</button><button class="studio-admin-link" data-studio-action="admin" type="button">관리자 /admin</button></div>
          <p class="studio-status" data-tone="info" role="status">준비됨</p>
          <div class="studio-preview-meta"><div><b class="studio-preview-title">대형 맵 AI 설계안</b><span class="studio-preview-summary">—</span></div><span class="studio-seed">seed 0</span></div>
          <canvas class="studio-canvas" aria-label="3D 생성 결과 미리보기"></canvas>
          <div class="studio-admin" hidden>
            <div class="admin-divider"><span>관리자 전용 제어</span><i></i></div>
            <label class="studio-field"><span>ADMIN_ACCESS_TOKEN</span><input class="studio-token" type="password" autocomplete="off" placeholder="Render 환경변수와 동일한 토큰" /></label>
            <div class="studio-actions"><button class="studio-secondary" data-studio-action="save-token" type="button">토큰 저장</button><span class="admin-auth-state">이 탭에 토큰을 저장하지 않았습니다.</span></div>
            <label class="studio-field"><span>닉네임 표시 대상</span><input class="admin-nickname" type="text" maxlength="24" placeholder="예: KOO_STREAM" /></label>
            <div class="admin-command-grid"><button data-command="fly" type="button">비행 모드</button><button data-command="grant" type="button">게임 내 지급</button><button data-command="spawn" type="button">오브젝트 생성</button><button data-command="nameplate" type="button">닉네임 표시</button><button data-command="voice" type="button">음성 토글</button></div>
            <p class="admin-security-note">/admin 주소만으로 권한이 생기지 않습니다. 모든 명령은 Render 서버에서 토큰과 권한 목록을 다시 확인합니다.</p>
          </div>
          <footer class="studio-footer"><span>드래그: 회전 · 휠/핀치: 확대</span><span>저사양 프리뷰는 자동 단순화</span></footer>
        </div>
      </section>`
  }
}

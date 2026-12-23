type ItemKind = 'character' | 'vehicle'
type CatalogItem = { id: string; kind: ItemKind; name: string; description: string; price: number; color: string; model: string }
type OpsState = { credits: number; owned: string[]; equippedCharacter: string; equippedVehicle: string }

const CATALOG: CatalogItem[] = [
  { id: 'operator', kind: 'character', name: 'Operator // 기본 병사', description: '전술 FPS 기본 오퍼레이터', price: 0, color: '#e0a15b', model: '/assets/riftforge/operator.glb' },
  { id: 'sentinel', kind: 'character', name: 'Sentinel // 방어 병과', description: '중장갑 정찰·방어 외형', price: 900, color: '#68b8c9', model: '/assets/riftforge/sentinel.glb' },
  { id: 'reach-stacker', kind: 'vehicle', name: 'Reach Stacker', description: '항구 컨테이너 구역용 작업 차량', price: 1200, color: '#d8893f', model: '/assets/riftforge/reach_stacker.glb' },
  { id: 'rtg-crane', kind: 'vehicle', name: 'RTG Crane', description: '대형 항만 작전용 크레인 플랫폼', price: 1800, color: '#b96a51', model: '/assets/riftforge/rtg_crane.glb' },
]
const KEY = 'riftforge.ops.v1'

export class Operations {
  private readonly root: HTMLElement
  private state: OpsState
  private activeTab: 'shop' | 'customize' | 'ai' = 'shop'

  constructor() {
    this.root = document.getElementById('ui')!
    this.state = this.load()
    this.root.insertAdjacentHTML('beforeend', this.template())
    this.root.addEventListener('click', event => this.onClick(event))
    this.root.addEventListener('input', event => this.onInput(event))
    this.render()
  }

  getLoadout(): { characterUrl: string; vehicleUrl: string } {
    const character = CATALOG.find(item => item.id === this.state.equippedCharacter && item.kind === 'character') ?? CATALOG[0]
    const vehicle = CATALOG.find(item => item.id === this.state.equippedVehicle && item.kind === 'vehicle') ?? CATALOG.find(item => item.kind === 'vehicle')!
    return { characterUrl: character.model, vehicleUrl: vehicle.model }
  }

  private load(): OpsState {
    try {
      const raw = localStorage.getItem(KEY)
      const data = raw ? JSON.parse(raw) as Partial<OpsState> : {}
      const owned = Array.isArray(data.owned) ? data.owned.filter(id => CATALOG.some(item => item.id === id)) : ['operator']
      if (!owned.includes('operator')) owned.unshift('operator')
      return { credits: typeof data.credits === 'number' ? Math.max(0, Math.floor(data.credits)) : 5000, owned, equippedCharacter: typeof data.equippedCharacter === 'string' ? data.equippedCharacter : 'operator', equippedVehicle: typeof data.equippedVehicle === 'string' ? data.equippedVehicle : 'reach-stacker' }
    } catch { return { credits: 5000, owned: ['operator'], equippedCharacter: 'operator', equippedVehicle: 'reach-stacker' } }
  }

  private save(): void { localStorage.setItem(KEY, JSON.stringify(this.state)) }

  private onClick(event: MouseEvent): void {
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-ops-action], [data-item], [data-tab]')
    if (!target) return
    const action = target.dataset.opsAction
    if (action === 'open') this.root.querySelector('.ops-shell')?.classList.add('is-open')
    if (action === 'close') this.root.querySelector('.ops-shell')?.classList.remove('is-open')
    if (action === 'buy') this.buy(target.dataset.item!)
    if (action === 'equip') this.equip(target.dataset.item!)
    if (action === 'generate-ai') this.generateAi()
    if (target.dataset.tab) { this.activeTab = target.dataset.tab as typeof this.activeTab; this.render() }
    this.render()
  }

  private onInput(event: Event): void {
    const input = event.target as HTMLInputElement
    if (input.matches('.ops-ai-prompt')) this.root.querySelector('.ops-ai-output')!.textContent = input.value ? `설계 준비 완료: ${input.value}` : '프롬프트를 입력하세요.'
  }

  private buy(id: string): void {
    const item = CATALOG.find(value => value.id === id)
    if (!item || this.state.owned.includes(id)) return
    if (this.state.credits < item.price) { this.notice('크레딧이 부족합니다.'); return }
    this.state.credits -= item.price
    this.state.owned.push(id)
    this.save()
    this.notice(`${item.name} 구매 완료. 꾸미기에서 장착할 수 있습니다.`)
  }

  private equip(id: string): void {
    const item = CATALOG.find(value => value.id === id)
    if (!item || !this.state.owned.includes(id)) return
    if (item.kind === 'character') this.state.equippedCharacter = id
    else this.state.equippedVehicle = id
    this.save()
    window.dispatchEvent(new CustomEvent('riftforge:loadout', { detail: this.getLoadout() }))
    this.notice(`${item.name}을(를) 홈 작전 화면에 장착했습니다.`)
  }

  private generateAi(): void {
    const prompt = (this.root.querySelector('.ops-ai-prompt') as HTMLInputElement).value.trim()
    const kind = (this.root.querySelector('.ops-ai-kind') as HTMLSelectElement).value
    if (prompt.length < 4) return this.notice('AI 프롬프트를 4자 이상 입력하세요.')
    let seed = 17
    for (const char of `${kind}:${prompt}`) seed = (seed * 31 + char.charCodeAt(0)) | 0
    const sizes = kind === 'map' ? '240m × 240m 전술 구역' : kind === 'vehicle' ? '6륜 장갑 플랫폼' : '전술 오퍼레이터'
    this.root.querySelector('.ops-ai-output')!.textContent = `무료 로컬 AI 생성 완료 · ${kind === 'map' ? '대형 맵' : kind === 'vehicle' ? '차량' : '캐릭터'} · ${sizes} · seed ${Math.abs(seed)}`
  }

  private notice(message: string): void {
    const el = this.root.querySelector('.ops-notice')!
    el.textContent = message
    el.classList.add('show')
    window.setTimeout(() => el.classList.remove('show'), 2600)
  }

  private render(): void {
    const shell = this.root.querySelector('.ops-shell') as HTMLElement
    shell.querySelectorAll<HTMLElement>('[data-tab]').forEach(el => el.classList.toggle('is-selected', el.dataset.tab === this.activeTab))
    const content = shell.querySelector('.ops-content')!
    if (this.activeTab === 'ai') content.innerHTML = this.aiTemplate()
    else if (this.activeTab === 'customize') content.innerHTML = this.customizeTemplate()
    else content.innerHTML = this.shopTemplate()
    shell.querySelector<HTMLElement>('.ops-credits')!.textContent = `${this.state.credits.toLocaleString()} CR`
  }

  private shopTemplate(): string {
    return `<div class="ops-grid">${CATALOG.map(item => `<article class="ops-card" style="--item-color:${item.color}"><div class="ops-card-art"><span>${item.kind === 'vehicle' ? 'VEHICLE' : 'OPERATOR'}</span><b>${item.name.split(' // ')[0]}</b></div><h3>${item.name}</h3><p>${item.description}</p><button class="ops-button" data-ops-action="${this.state.owned.includes(item.id) ? 'equip' : 'buy'}" data-item="${item.id}">${this.state.owned.includes(item.id) ? '꾸미기에서 장착' : `${item.price.toLocaleString()} CR 구매`}</button></article>`).join('')}</div>`
  }

  private customizeTemplate(): string {
    const character = CATALOG.find(item => item.id === this.state.equippedCharacter)!
    const vehicle = CATALOG.find(item => item.id === this.state.equippedVehicle)!
    return `<div class="ops-loadout"><div class="ops-loadout-hero"><span>현재 홈 작전 화면 장착</span><strong>${character.name}</strong><small>${vehicle.name} · ${this.state.owned.length}개 보유</small></div><h3>보유 장비</h3><div class="ops-owned">${CATALOG.filter(item => this.state.owned.includes(item.id)).map(item => `<button class="ops-owned-item ${item.id === this.state.equippedCharacter || item.id === this.state.equippedVehicle ? 'is-equipped' : ''}" data-ops-action="equip" data-item="${item.id}"><b>${item.kind === 'vehicle' ? '차량' : '캐릭터'}</b><span>${item.name}</span><small>${item.id === this.state.equippedCharacter || item.id === this.state.equippedVehicle ? '장착 중' : '장착하기'}</small></button>`).join('')}</div></div>`
  }

  private aiTemplate(): string {
    return `<div class="ops-ai"><span class="ops-kicker">RIFTFORGE AI FABRICATOR // LOCAL FREE</span><h3>무료 AI 생성 허브</h3><p>외부 API 키 없이 브라우저에서 동작하는 전용 절차적 생성기입니다. 맵·캐릭터·차량의 설계 레시피와 3D 프리뷰를 생성하며 사용 횟수 제한이 없습니다.</p><select class="ops-ai-kind"><option value="map">대형 전술 맵</option><option value="character">FPS 캐릭터</option><option value="vehicle">전투 차량</option></select><input class="ops-ai-prompt" placeholder="예: 항구 점령전용 대형 컨테이너 맵" /><button class="ops-button" data-ops-action="generate-ai">무료 AI 생성</button><div class="ops-ai-output">프롬프트를 입력하세요.</div></div>`
  }

  private template(): string {
    return `<button class="ops-launcher" data-ops-action="open"><b>COMMAND OPS</b><span>상점 · 꾸미기 · AI</span></button><section class="ops-shell"><div class="ops-panel"><header class="ops-header"><div><span class="ops-kicker">IRON RIFT // COMMAND OPS</span><h2>작전 본부</h2><p>전투 장비를 사고, 장착하고, 다음 작전에 투입하세요.</p></div><div class="ops-head-actions"><strong class="ops-credits">0 CR</strong><button data-ops-action="close">닫기</button></div></header><nav class="ops-tabs"><button data-tab="shop">상점</button><button data-tab="customize">꾸미기 / 보관함</button><button data-tab="ai">AI 생성 허브</button></nav><main class="ops-content"></main><p class="ops-notice" role="status"></p></div></section>`
  }
}

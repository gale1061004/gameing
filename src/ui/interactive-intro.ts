import * as THREE from 'three'

export function startInteractiveIntro(host: HTMLElement, onFinished: () => void): () => void {
  const overlay = document.createElement('div')
  overlay.className = 'intro-trailer intro-interactive'
  overlay.innerHTML = '<canvas class="intro-canvas"></canvas><div class="intro-scanlines"></div><div class="intro-trailer-copy"><b>RIFTFORGE: COMMAND OPS</b><span data-intro-status>작전지역 진입 · 피아 식별 오류</span></div><div class="intro-trailer-actions"><button type="button" data-intro-skip>작전 시작</button></div><div class="intro-hint">마우스로 시야를 움직이세요 · Enter로 건너뛰기</div>'
  host.append(overlay)

  const canvas = overlay.querySelector<HTMLCanvasElement>('.intro-canvas')!
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false })
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio))
  renderer.setSize(window.innerWidth, window.innerHeight, false)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.25

  const scene = new THREE.Scene()
  scene.background = new THREE.Color('#02060d')
  scene.fog = new THREE.FogExp2('#081525', .012)
  const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, .1, 500)
  camera.position.set(3, 5, 18)

  scene.add(new THREE.HemisphereLight('#9bb8d8', '#070b13', 1.4))
  const moon = new THREE.DirectionalLight('#b7d8ff', 3.2)
  moon.position.set(-8, 16, 10)
  scene.add(moon)
  const red = new THREE.PointLight('#ff3c28', 9, 38, 2)
  red.position.set(2, 1, -18)
  scene.add(red)

  const world = new THREE.Group()
  scene.add(world)
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(180, 180), new THREE.MeshStandardMaterial({ color: '#0b1720', roughness: 1, metalness: .05 }))
  ground.rotation.x = -Math.PI / 2
  ground.position.y = -3
  world.add(ground)

  for (let i = 0; i < 18; i++) {
    const mountain = new THREE.Mesh(new THREE.ConeGeometry(7 + (i % 4) * 2, 18 + (i % 3) * 7, 5), new THREE.MeshStandardMaterial({ color: i % 2 ? '#122331' : '#1b2e3a', roughness: 1 }))
    mountain.position.set((i - 9) * 12, 3, -35 - (i % 4) * 12)
    mountain.scale.x = 1.4 + (i % 3) * .3
    world.add(mountain)
  }

  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(.12, .22, 3.5, 8), new THREE.MeshStandardMaterial({ color: '#ff643b', emissive: '#ff2417', emissiveIntensity: 7 }))
  beacon.position.set(2, -1, -24)
  beacon.visible = false
  world.add(beacon)

  const jet = makeJet()
  jet.position.set(-15, 5, 1)
  jet.rotation.y = -.15
  scene.add(jet)
  const enemy = makeJet('#9b3b4e')
  enemy.scale.setScalar(.72)
  enemy.position.set(9, 7, -9)
  enemy.rotation.y = Math.PI + .3
  scene.add(enemy)

  const sparks = makeParticles('#ffb347', 140, .1, 2.2)
  const smoke = makeParticles('#47596b', 90, .16, 1.3)
  sparks.visible = false
  smoke.visible = false
  scene.add(sparks, smoke)

  const status = overlay.querySelector<HTMLElement>('[data-intro-status]')!
  let pointerX = 0
  let pointerY = 0
  let started = performance.now()
  let raf = 0
  let closed = false
  const onPointer = (event: PointerEvent) => {
    pointerX = (event.clientX / window.innerWidth - .5) * 2
    pointerY = (event.clientY / window.innerHeight - .5) * 2
  }
  const finish = () => {
    if (closed) return
    closed = true
    cancelAnimationFrame(raf)
    window.removeEventListener('pointermove', onPointer)
    window.removeEventListener('keydown', onKey)
    window.removeEventListener('resize', resize)
    renderer.dispose()
    overlay.remove()
    localStorage.setItem('riftforge_intro_seen', '1')
    onFinished()
  }
  const onKey = (event: KeyboardEvent) => { if (event.code === 'Enter' || event.code === 'Escape') finish() }
  const resize = () => { renderer.setSize(window.innerWidth, window.innerHeight, false); camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix() }
  overlay.querySelector('[data-intro-skip]')!.addEventListener('click', finish)
  window.addEventListener('pointermove', onPointer)
  window.addEventListener('keydown', onKey)
  window.addEventListener('resize', resize)

  const animate = (now: number) => {
    if (closed) return
    const t = (now - started) / 1000
    const phase = Math.min(1, t / 8)
    const impact = Math.max(0, Math.min(1, (t - 2.25) / 1.1))
    const fall = Math.max(0, Math.min(1, (t - 3.05) / 4.2))
    jet.position.set(-15 + t * 5.5 - fall * 3, 5 - fall * 8, 1 - t * 3.1)
    jet.rotation.z = -.12 - fall * 1.35
    jet.rotation.x = Math.sin(t * 2.7) * .035 + fall * .2
    enemy.position.x = 9 - impact * 6
    enemy.position.y = 7 + impact * 3
    enemy.rotation.z = impact * .7
    sparks.visible = impact > 0
    smoke.visible = fall > .05
    sparks.position.copy(jet.position).add(new THREE.Vector3(-.5, .2, .8))
    smoke.position.copy(jet.position).add(new THREE.Vector3(.7, -.1, 1.2))
    sparks.rotation.y += .04
    smoke.rotation.y -= .008
    beacon.visible = fall > .78
    beacon.material.emissiveIntensity = beacon.visible ? 5 + Math.sin(t * 8) * 2 : 0
    red.intensity = impact > .5 ? 9 + impact * 8 : 5
    camera.position.lerp(new THREE.Vector3(2.5 + pointerX * 2.5, 4.8 + pointerY * 1.4, 17.5), .035)
    camera.lookAt(jet.position.x + 1, jet.position.y - 1, jet.position.z - 8)
    status.textContent = t < 2.2 ? '작전지역 진입 · 신호 수집 중' : t < 3.2 ? '경고 · 피아 식별 오류 · 공중 교전' : t < 6.6 ? '기체 손상 · 추락 절차 전환' : '지상 신호 확인 · 생존 작전 개시'
    if (phase >= 1) { status.textContent = '생존 작전 개시'; }
    renderer.render(scene, camera)
    raf = requestAnimationFrame(animate)
  }
  raf = requestAnimationFrame(animate)
  return finish
}

function makeJet(color = '#a9c5d8'): THREE.Group {
  const jet = new THREE.Group()
  const metal = new THREE.MeshStandardMaterial({ color, metalness: .86, roughness: .22 })
  const dark = new THREE.MeshStandardMaterial({ color: '#101923', metalness: .7, roughness: .28 })
  const glow = new THREE.MeshBasicMaterial({ color: '#5df5ff' })
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(.55, 4.4, 6, 14), metal)
  body.rotation.x = Math.PI / 2
  jet.add(body)
  const wing = new THREE.Mesh(new THREE.ConeGeometry(1.8, 3.2, 3), metal)
  wing.rotation.x = Math.PI / 2
  wing.scale.set(1, 1, .5)
  wing.position.z = .2
  jet.add(wing)
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(.48, 16, 8), new THREE.MeshPhysicalMaterial({ color: '#102e42', metalness: .35, roughness: .08, transmission: .2, emissive: '#062a3e', emissiveIntensity: 1.5 }))
  canopy.scale.set(.8, .45, 1.35)
  canopy.position.y = .42
  canopy.position.z = -.75
  jet.add(canopy)
  for (const x of [-.34, .34]) {
    const engine = new THREE.Mesh(new THREE.CylinderGeometry(.13, .19, .65, 12), dark)
    engine.rotation.x = Math.PI / 2
    engine.position.set(x, -.15, 2.1)
    jet.add(engine)
    const flame = new THREE.Mesh(new THREE.ConeGeometry(.12, .9, 10), glow)
    flame.rotation.x = -Math.PI / 2
    flame.position.set(x, -.15, 2.72)
    jet.add(flame)
  }
  return jet
}

function makeParticles(color: string, count: number, size: number, spread: number): THREE.Points {
  const positions = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - .5) * spread
    positions[i * 3 + 1] = (Math.random() - .5) * spread
    positions[i * 3 + 2] = Math.random() * spread * 2
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  return new THREE.Points(geometry, new THREE.PointsMaterial({ color, size, transparent: true, opacity: .8, depthWrite: false }))
}

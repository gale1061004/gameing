import * as THREE from 'three'
import type { VehicleSkin, VehicleType } from '../net/protocol'

export class VehiclePreview {
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50)
  private readonly vehicle = new THREE.Group()
  private skin: VehicleSkin = 'ember'
  private type: VehicleType = 'ranger'

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.scene.add(new THREE.HemisphereLight('#bfeeff', '#071019', 2.2))
    const key = new THREE.DirectionalLight('#ffd3a0', 3)
    key.position.set(3, 5, 4)
    this.scene.add(key)
    this.camera.position.set(5.2, 2.8, 6.2)
    this.camera.lookAt(0, 0.8, 0)
    this.scene.add(this.vehicle)
    this.rebuild()
    this.resize()
    window.addEventListener('resize', () => this.resize())
    const frame = () => { requestAnimationFrame(frame); this.vehicle.rotation.y += 0.008; this.renderer.render(this.scene, this.camera) }
    frame()
  }

  setLoadout(type: VehicleType, skin: VehicleSkin): void {
    if (type === this.type && skin === this.skin) return
    this.type = type; this.skin = skin; this.rebuild()
  }

  private rebuild(): void {
    this.vehicle.clear()
    const colors: Record<VehicleSkin, string> = { ember: '#d65321', ice: '#55c9ed', hazard: '#e9b62f' }
    const scale = this.type === 'buggy' ? 0.88 : this.type === 'hauler' ? 1.18 : 1
    const body = new THREE.Mesh(new THREE.BoxGeometry(3.2 * scale, 0.7 * scale, 1.65 * scale), new THREE.MeshStandardMaterial({ color: colors[this.skin], metalness: .65, roughness: .28, emissive: colors[this.skin], emissiveIntensity: .08 }))
    body.position.y = .85 * scale
    this.vehicle.add(body)
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.45 * scale, .62 * scale, 1.35 * scale), new THREE.MeshStandardMaterial({ color: '#15232b', metalness: .35, roughness: .18, transparent: true, opacity: .92 }))
    cabin.position.set(-.25 * scale, 1.45 * scale, 0)
    this.vehicle.add(cabin)
    const wheelMat = new THREE.MeshStandardMaterial({ color: '#101318', roughness: .72 })
    for (const x of [-1.12, 1.12]) for (const z of [-.84, .84]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(.38 * scale, .38 * scale, .24 * scale, 16), wheelMat)
      wheel.rotation.x = Math.PI / 2; wheel.position.set(x * scale, .45 * scale, z * scale); this.vehicle.add(wheel)
    }
    this.vehicle.position.y = -.3
    this.vehicle.scale.setScalar(1)
  }

  private resize(): void {
    const w = Math.max(1, this.canvas.clientWidth || 280), h = Math.max(1, this.canvas.clientHeight || 150)
    this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix()
  }
}

import * as THREE from 'three'
import { loadVehiclePaint, type VehiclePaintData } from './vehicle-paint'

export type GroundAt = (x: number, z: number, fromY: number) => number

/**
 * Lightweight single-player drivable vehicle used by the Outlands prototype.
 * The supplied reach_stacker GLB is kept as the visual source; movement is intentionally
 * deterministic and independent of Rapier so this can later be replaced by server-owned
 * vehicle physics without changing the scene contract.
 */
export class Vehicle {
  readonly root = new THREE.Group()
  readonly position = new THREE.Vector3()
  yaw = Math.PI
  speed = 0
  occupied = false
  private readonly model: THREE.Object3D
  private readonly paintCanvas: HTMLCanvasElement
  private readonly paintTexture: THREE.CanvasTexture
  private readonly paintDecals = new THREE.Group()
  private readonly beacon: THREE.Mesh
  private readonly headlights: THREE.PointLight[] = []
  private readonly wheels: THREE.Object3D[] = []
  private readonly forward = new THREE.Vector3()

  constructor(scene: THREE.Scene, source: THREE.Object3D) {
    this.model = source.clone(true)
    const bounds = new THREE.Box3().setFromObject(this.model)
    const size = bounds.getSize(new THREE.Vector3())
    const targetLength = 5.6
    const scale = targetLength / Math.max(size.x, size.z, 0.001)
    this.model.scale.setScalar(scale)
    this.model.position.y = -bounds.min.y * scale + 0.05
    this.model.traverse(obj => {
      obj.castShadow = true
      obj.receiveShadow = true
      if (/wheel|tire|tyre/i.test(obj.name)) this.wheels.push(obj)
    })
    this.root.add(this.model)

    this.paintCanvas = document.createElement('canvas')
    this.paintCanvas.width = 512
    this.paintCanvas.height = 256
    this.paintTexture = new THREE.CanvasTexture(this.paintCanvas)
    this.paintTexture.colorSpace = THREE.SRGBColorSpace
    this.paintTexture.anisotropy = 4
    const scaledSize = size.multiplyScalar(scale)
    const panelWidth = Math.max(1.2, Math.min(2.6, scaledSize.z * 0.5))
    const panelHeight = Math.max(0.52, Math.min(0.92, scaledSize.y * 0.32))
    const panelX = Math.max(0.86, scaledSize.x * 0.5 + 0.025)
    const panelY = Math.max(0.72, Math.min(1.35, scaledSize.y * 0.57))
    for (const x of [-panelX, panelX]) {
      const material = new THREE.MeshBasicMaterial({ map: this.paintTexture, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(panelWidth, panelHeight), material)
      panel.position.set(x, panelY, 0)
      panel.rotation.y = x < 0 ? -Math.PI / 2 : Math.PI / 2
      this.paintDecals.add(panel)
    }
    const roofMaterial = new THREE.MeshBasicMaterial({ map: this.paintTexture, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })
    const roof = new THREE.Mesh(new THREE.PlaneGeometry(Math.max(1, scaledSize.x * 0.72), Math.max(0.9, scaledSize.z * 0.36)), roofMaterial)
    roof.position.y = Math.max(1.35, scaledSize.y + 0.03)
    roof.rotation.x = -Math.PI / 2
    this.paintDecals.add(roof)
    this.root.add(this.paintDecals)
    this.setPaint(loadVehiclePaint())

    const trim = new THREE.MeshStandardMaterial({ color: '#d68b2a', metalness: 0.7, roughness: 0.34, emissive: '#3a1704', emissiveIntensity: 0.25 })
    const bar = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.08, 0.08), trim)
    bar.position.set(0, 1.8, -1.2)
    this.root.add(bar)

    this.beacon = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 8), new THREE.MeshBasicMaterial({ color: '#ffb52e', toneMapped: false }))
    this.beacon.position.set(0, 2.3, 0.25)
    this.root.add(this.beacon)

    for (const x of [-0.85, 0.85]) {
      const light = new THREE.PointLight('#ffd27a', 0, 7, 2)
      light.position.set(x, 1.05, -2.5)
      this.root.add(light)
      this.headlights.push(light)
    }
    scene.add(this.root)
    this.root.visible = true
  }

  reset(at: THREE.Vector3, yaw = Math.PI, groundAt?: GroundAt): void {
    this.position.copy(at)
    this.yaw = yaw
    this.speed = 0
    this.occupied = false
    this.sync(groundAt)
  }

  near(at: THREE.Vector3, radius = 4.2): boolean {
    return this.position.distanceToSquared(at) <= radius * radius
  }

  enter(): void {
    this.occupied = true
    this.speed = 0
  }

  exit(): THREE.Vector3 {
    this.occupied = false
    this.speed = 0
    this.forward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw))
    return this.position.clone().addScaledVector(this.forward, -3.1)
  }

  update(dt: number, moveX: number, moveY: number, groundAt: GroundAt): void {
    if (!this.occupied) return
    const throttle = THREE.MathUtils.clamp(moveY, -1, 1)
    const target = throttle * 13
    this.speed += (target - this.speed) * Math.min(1, dt * 3.5)
    const steering = THREE.MathUtils.clamp(moveX, -1, 1)
    this.yaw += steering * dt * (0.42 + Math.min(1, Math.abs(this.speed) / 8) * 1.4) * (this.speed >= 0 ? 1 : -1)
    this.forward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw))
    this.position.addScaledVector(this.forward, this.speed * dt)
    this.position.x = THREE.MathUtils.clamp(this.position.x, -36, 36)
    this.position.z = THREE.MathUtils.clamp(this.position.z, -36, 36)
    this.sync(groundAt)

    for (const wheel of this.wheels) wheel.rotation.x += this.speed * dt * 0.7
    const active = Math.abs(this.speed) > 0.25
    this.beacon.material instanceof THREE.MeshBasicMaterial && (this.beacon.material.color.set(active ? '#ffce47' : '#8b5b1b'))
    this.headlights.forEach(light => { light.intensity = active ? 3.5 : 0.6 })
  }

  sync(groundAt?: GroundAt): void {
    if (groundAt) this.position.y = groundAt(this.position.x, this.position.z, this.position.y + 8)
    this.root.position.copy(this.position)
    this.root.rotation.y = this.yaw
  }

  cameraPosition(out: THREE.Vector3): THREE.Vector3 {
    this.forward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw))
    return out.copy(this.position).addScaledVector(this.forward, 1.35).setY(this.position.y + 2.05)
  }

  setPaint(data: VehiclePaintData): void {
    const ctx = this.paintCanvas.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, this.paintCanvas.width, this.paintCanvas.height)
    for (const stroke of data.strokes) {
      ctx.fillStyle = stroke.color
      ctx.beginPath()
      ctx.arc(stroke.x * this.paintCanvas.width, stroke.y * this.paintCanvas.height, stroke.size * 0.5, 0, Math.PI * 2)
      ctx.fill()
    }
    this.paintTexture.needsUpdate = true
  }
}
